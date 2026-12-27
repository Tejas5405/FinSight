from collections.abc import Iterable
from datetime import datetime, timedelta, timezone
import re
from statistics import mean
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from app.aws.client import (
    AssumedSessionContext,
    BOTO_RETRY_CONFIG,
    AwsClientError,
    classify_client_error,
    is_permission_error,
)
from app.core.logging import get_structured_logger
from app.rules.base import (
    EbsSnapshotResource,
    EbsVolumeResource,
    Ec2InstanceResource,
    Ec2MetricSummary,
    ElasticIpResource,
    RdsInstanceResource,
    RdsMetricSummary,
    ScanInventory,
    UtilizationPointData,
    ensure_utc,
    normalize_tags,
)

logger = get_structured_logger("finsight.aws.collector")


AWS_REGION_RE = re.compile(r"^[a-z]{2}(?:-gov)?-[a-z]+-\d{1,2}$")


class AwsResourceCollector:
    """Region-aware, read-only AWS inventory and CloudWatch metric collector."""

    def __init__(self, context: AssumedSessionContext) -> None:
        self._ctx = context

    def discover_regions(self, explicit_regions: list[str] | None = None) -> list[str]:
        if explicit_regions:
            cleaned = [r.strip() for r in explicit_regions if r.strip()]
            if cleaned:
                invalid = [r for r in cleaned if not AWS_REGION_RE.match(r)]
                if invalid:
                    raise AwsClientError(
                        f"Invalid AWS region identifier(s): {', '.join(invalid)}.",
                        code="AWS_INVALID_REGION",
                        status_code=400,
                    )
                return list(dict.fromkeys(cleaned))

        ec2 = self._ctx.session.client(
            "ec2",
            region_name=self._ctx.default_region,
            config=BOTO_RETRY_CONFIG,
        )
        try:
            resp = ec2.describe_regions(AllRegions=False)
        except ClientError as exc:
            raise classify_client_error(exc, "ec2:DescribeRegions") from exc
        except BotoCoreError as exc:
            raise AwsClientError("Failed connecting to EC2 DescribeRegions.") from exc

        regions = sorted(
            {
                str(r["RegionName"])
                for r in resp.get("Regions", [])
                if r.get("RegionName")
            }
        )
        return regions or [self._ctx.default_region]

    def collect_inventory(
        self,
        *,
        regions: list[str] | None = None,
        scan_now: datetime | None = None,
        lookback_days: int = 14,
        collect_metrics: bool = True,
    ) -> ScanInventory:
        now = ensure_utc(scan_now) or datetime.now(timezone.utc)
        target_regions = self.discover_regions(regions)
        inventory = ScanInventory(
            account_id=self._ctx.account_id,
            regions=target_regions,
            scan_now=now,
        )

        last_error: AwsClientError | None = None
        for region in target_regions:
            try:
                self._collect_region_resources(region, inventory)
            except AwsClientError as exc:
                last_error = exc
                inventory.region_errors.setdefault(region, []).append(str(exc))
                logger.warning(
                    "Region resource discovery partially failed; continuing remaining regions",
                    extra={"audit_data": {"region": region, "error": str(exc)}},
                )
                continue
            if collect_metrics:
                self._collect_region_metrics(region, inventory, lookback_days=lookback_days)

        if target_regions and len(inventory.region_errors) == len(target_regions):
            raise last_error or AwsClientError(
                "AWS discovery failed across all target regions.",
                code="AWS_ALL_REGIONS_FAILED",
                status_code=502,
            )

        self._deduplicate_inventory(inventory)
        return inventory

    def collect_resources_only(
        self,
        *,
        regions: list[str] | None = None,
        scan_now: datetime | None = None,
    ) -> ScanInventory:
        return self.collect_inventory(
            regions=regions,
            scan_now=scan_now,
            collect_metrics=False,
        )

    def collect_metrics_for_inventory(
        self,
        inventory: ScanInventory,
        *,
        lookback_days: int = 14,
    ) -> ScanInventory:
        for region in inventory.successful_regions:
            self._collect_region_metrics(region, inventory, lookback_days=lookback_days)
        return inventory

    def _deduplicate_inventory(self, inventory: ScanInventory) -> None:
        inventory.ec2_instances = list(
            {(i.region, i.instance_id): i for i in inventory.ec2_instances}.values()
        )
        inventory.ebs_volumes = list(
            {(v.region, v.volume_id): v for v in inventory.ebs_volumes}.values()
        )
        inventory.elastic_ips = list(
            {(e.region, e.allocation_id or e.public_ip): e for e in inventory.elastic_ips}.values()
        )
        inventory.ebs_snapshots = list(
            {(s.region, s.snapshot_id): s for s in inventory.ebs_snapshots}.values()
        )
        inventory.rds_instances = list(
            {(d.region, d.db_instance_identifier): d for d in inventory.rds_instances}.values()
        )

    def _collect_region_resources(self, region: str, inventory: ScanInventory) -> None:
        ec2 = self._ctx.session.client("ec2", region_name=region, config=BOTO_RETRY_CONFIG)
        rds = self._ctx.session.client("rds", region_name=region, config=BOTO_RETRY_CONFIG)

        region_issues: list[str] = []
        collectors: list[tuple[str, Any]] = [
            ("ec2:DescribeInstances", lambda: inventory.ec2_instances.extend(self._collect_ec2_instances(ec2, region))),
            ("ec2:DescribeVolumes", lambda: inventory.ebs_volumes.extend(self._collect_ebs_volumes(ec2, region))),
            ("ec2:DescribeAddresses", lambda: inventory.elastic_ips.extend(self._collect_elastic_ips(ec2, region))),
            (
                "ec2:DescribeSnapshots",
                lambda: inventory.ebs_snapshots.extend(
                    self._collect_ebs_snapshots(
                        ec2, region, ami_snapshot_ids=self._collect_ami_snapshot_ids(ec2, region)
                    )
                ),
            ),
            ("rds:DescribeDBInstances", lambda: inventory.rds_instances.extend(self._collect_rds_instances(rds, region))),
        ]
        succeeded = 0
        first_err: AwsClientError | None = None
        for op_name, runner in collectors:
            try:
                runner()
                succeeded += 1
            except AwsClientError as exc:
                if first_err is None:
                    first_err = exc
                region_issues.append(str(exc))
                logger.warning(
                    "Regional collector skipped after AWS error",
                    extra={"audit_data": {"region": region, "operation": op_name, "error": str(exc)}},
                )
        if succeeded == 0 and first_err is not None:
            raise first_err
        if region_issues:
            inventory.region_errors.setdefault(region, []).extend(region_issues)

    def _collect_ec2_instances(self, ec2: Any, region: str) -> list[Ec2InstanceResource]:
        instances: list[Ec2InstanceResource] = []
        try:
            paginator = ec2.get_paginator("describe_instances")
            for page in paginator.paginate():
                for reservation in page.get("Reservations", []):
                    for inst in reservation.get("Instances", []):
                        vol_ids = tuple(
                            str(bdm["Ebs"]["VolumeId"])
                            for bdm in inst.get("BlockDeviceMappings", [])
                            if isinstance(bdm.get("Ebs"), dict) and bdm["Ebs"].get("VolumeId")
                        )
                        instances.append(
                            Ec2InstanceResource(
                                instance_id=str(inst["InstanceId"]),
                                region=region,
                                instance_type=str(inst.get("InstanceType", "unknown")),
                                state=str((inst.get("State") or {}).get("Name", "unknown")),
                                launch_time=ensure_utc(inst.get("LaunchTime")),
                                platform_details=str(
                                    inst.get("PlatformDetails") or inst.get("Platform") or "Linux/UNIX"
                                ),
                                instance_lifecycle=inst.get("InstanceLifecycle"),
                                state_transition_reason=inst.get("StateTransitionReason"),
                                attached_volume_ids=vol_ids,
                                tags=normalize_tags(inst.get("Tags")),
                            )
                        )
        except ClientError as exc:
            raise classify_client_error(exc, f"ec2:DescribeInstances ({region})") from exc
        except BotoCoreError as exc:
            raise AwsClientError(f"EC2 DescribeInstances failed in {region}.") from exc
        return instances

    def _collect_ebs_volumes(self, ec2: Any, region: str) -> list[EbsVolumeResource]:
        volumes: list[EbsVolumeResource] = []
        try:
            paginator = ec2.get_paginator("describe_volumes")
            for page in paginator.paginate():
                for vol in page.get("Volumes", []):
                    volumes.append(
                        EbsVolumeResource(
                            volume_id=str(vol["VolumeId"]),
                            region=region,
                            volume_type=str(vol.get("VolumeType", "gp2")),
                            size_gb=int(vol.get("Size", 0)),
                            iops=int(vol["Iops"]) if vol.get("Iops") is not None else None,
                            state=str(vol.get("State", "unknown")),
                            create_time=ensure_utc(vol.get("CreateTime")),
                            attachments=tuple(vol.get("Attachments", [])),
                            tags=normalize_tags(vol.get("Tags")),
                        )
                    )
        except ClientError as exc:
            raise classify_client_error(exc, f"ec2:DescribeVolumes ({region})") from exc
        except BotoCoreError as exc:
            raise AwsClientError(f"EC2 DescribeVolumes failed in {region}.") from exc
        return volumes

    def _collect_elastic_ips(self, ec2: Any, region: str) -> list[ElasticIpResource]:
        addresses: list[ElasticIpResource] = []
        next_token: str | None = None
        try:
            while True:
                kwargs: dict[str, Any] = {}
                if next_token:
                    kwargs["NextToken"] = next_token
                resp = ec2.describe_addresses(**kwargs)
                for addr in resp.get("Addresses", []):
                    addresses.append(
                        ElasticIpResource(
                            allocation_id=str(addr.get("AllocationId") or ""),
                            public_ip=str(addr.get("PublicIp") or ""),
                            region=region,
                            domain=str(addr.get("Domain") or "vpc"),
                            association_id=addr.get("AssociationId"),
                            instance_id=addr.get("InstanceId"),
                            network_interface_id=addr.get("NetworkInterfaceId"),
                            tags=normalize_tags(addr.get("Tags")),
                        )
                    )
                next_token = resp.get("NextToken")
                if not next_token:
                    break
        except ClientError as exc:
            raise classify_client_error(exc, f"ec2:DescribeAddresses ({region})") from exc
        except BotoCoreError as exc:
            raise AwsClientError(f"EC2 DescribeAddresses failed in {region}.") from exc
        return addresses

    def _collect_ami_snapshot_ids(self, ec2: Any, region: str) -> set[str]:
        snapshot_ids: set[str] = set()
        try:
            paginator = ec2.get_paginator("describe_images")
            for page in paginator.paginate(Owners=["self"]):
                for image in page.get("Images", []):
                    for bdm in image.get("BlockDeviceMappings", []):
                        ebs = bdm.get("Ebs")
                        if isinstance(ebs, dict) and ebs.get("SnapshotId"):
                            snapshot_ids.add(str(ebs["SnapshotId"]))
        except ClientError as exc:
            if is_permission_error(exc):
                logger.warning(
                    "ec2:DescribeImages permission denied; AMI snapshot exclusion skipped",
                    extra={"audit_data": {"region": region}},
                )
                return set()
            raise classify_client_error(exc, f"ec2:DescribeImages ({region})") from exc
        except BotoCoreError:
            return set()
        return snapshot_ids

    def _collect_ebs_snapshots(
        self,
        ec2: Any,
        region: str,
        *,
        ami_snapshot_ids: set[str],
    ) -> list[EbsSnapshotResource]:
        snapshots: list[EbsSnapshotResource] = []
        try:
            paginator = ec2.get_paginator("describe_snapshots")
            for page in paginator.paginate(OwnerIds=["self"]):
                for snap in page.get("Snapshots", []):
                    snap_id = str(snap["SnapshotId"])
                    snapshots.append(
                        EbsSnapshotResource(
                            snapshot_id=snap_id,
                            region=region,
                            volume_id=str(snap.get("VolumeId") or ""),
                            volume_size_gb=int(snap.get("VolumeSize", 0)),
                            start_time=ensure_utc(snap.get("StartTime")),
                            state=str(snap.get("State", "unknown")),
                            owner_id=str(snap.get("OwnerId") or ""),
                            description=str(snap.get("Description") or ""),
                            storage_tier=str(snap.get("StorageTier") or "standard"),
                            is_ami_backed=snap_id in ami_snapshot_ids,
                            tags=normalize_tags(snap.get("Tags")),
                        )
                    )
        except ClientError as exc:
            raise classify_client_error(exc, f"ec2:DescribeSnapshots ({region})") from exc
        except BotoCoreError as exc:
            raise AwsClientError(f"EC2 DescribeSnapshots failed in {region}.") from exc
        return snapshots

    def _collect_rds_instances(self, rds: Any, region: str) -> list[RdsInstanceResource]:
        db_instances: list[RdsInstanceResource] = []
        try:
            paginator = rds.get_paginator("describe_db_instances")
            for page in paginator.paginate():
                for db in page.get("DBInstances", []):
                    db_instances.append(
                        RdsInstanceResource(
                            db_instance_identifier=str(db["DBInstanceIdentifier"]),
                            region=region,
                            db_instance_class=str(db.get("DBInstanceClass", "unknown")),
                            engine=str(db.get("Engine", "unknown")),
                            engine_version=str(db.get("EngineVersion", "")),
                            db_instance_status=str(db.get("DBInstanceStatus", "unknown")),
                            multi_az=bool(db.get("MultiAZ", False)),
                            allocated_storage_gb=int(db.get("AllocatedStorage", 0)),
                            read_replica_source_db_identifier=db.get(
                                "ReadReplicaSourceDBInstanceIdentifier"
                            ),
                            tags=normalize_tags(db.get("TagList")),
                        )
                    )
        except ClientError as exc:
            raise classify_client_error(exc, f"rds:DescribeDBInstances ({region})") from exc
        except BotoCoreError as exc:
            raise AwsClientError(f"RDS DescribeDBInstances failed in {region}.") from exc
        return db_instances

    def _collect_region_metrics(
        self,
        region: str,
        inventory: ScanInventory,
        *,
        lookback_days: int = 14,
    ) -> None:
        cw = self._ctx.session.client("cloudwatch", region_name=region, config=BOTO_RETRY_CONFIG)
        end_time = ensure_utc(inventory.scan_now) or datetime.now(timezone.utc)
        start_time = end_time - timedelta(days=lookback_days)

        for inst in inventory.ec2_instances:
            if inst.region != region or inst.state != "running":
                continue
            try:
                inventory.ec2_metrics[(region, inst.instance_id)] = self._collect_ec2_metrics(
                    cw=cw,
                    region=region,
                    instance_id=inst.instance_id,
                    start_time=start_time,
                    end_time=end_time,
                    lookback_days=lookback_days,
                )
            except AwsClientError as exc:
                inventory.metric_errors.append(
                    f"{region} EC2 {inst.instance_id}: {exc}"
                )
                logger.warning(
                    "EC2 CloudWatch metrics skipped after AWS error",
                    extra={
                        "audit_data": {
                            "region": region,
                            "resource_id": inst.instance_id,
                            "error": str(exc),
                        }
                    },
                )

        for db in inventory.rds_instances:
            if db.region != region or db.db_instance_status != "available":
                continue
            try:
                inventory.rds_metrics[(region, db.db_instance_identifier)] = self._collect_rds_metrics(
                    cw=cw,
                    region=region,
                    db_identifier=db.db_instance_identifier,
                    start_time=start_time,
                    end_time=end_time,
                    lookback_days=lookback_days,
                )
            except AwsClientError as exc:
                inventory.metric_errors.append(
                    f"{region} RDS {db.db_instance_identifier}: {exc}"
                )
                logger.warning(
                    "RDS CloudWatch metrics skipped after AWS error",
                    extra={
                        "audit_data": {
                            "region": region,
                            "resource_id": db.db_instance_identifier,
                            "error": str(exc),
                        }
                    },
                )

    def _get_cw_datapoints(
        self,
        cw: Any,
        *,
        namespace: str,
        metric_name: str,
        dimensions: list[dict[str, str]],
        start_time: datetime,
        end_time: datetime,
        period: int,
        statistics: list[str],
        extended_statistics: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        kwargs: dict[str, Any] = {
            "Namespace": namespace,
            "MetricName": metric_name,
            "Dimensions": dimensions,
            "StartTime": start_time,
            "EndTime": end_time,
            "Period": period,
            "Statistics": statistics,
        }
        if extended_statistics:
            kwargs["ExtendedStatistics"] = extended_statistics

        try:
            resp = cw.get_metric_statistics(**kwargs)
        except ClientError as exc:
            raise classify_client_error(exc, f"cloudwatch:GetMetricStatistics ({metric_name})") from exc
        except BotoCoreError as exc:
            raise AwsClientError(f"CloudWatch GetMetricStatistics failed for {metric_name}.") from exc

        datapoints = list(resp.get("Datapoints", []))
        datapoints.sort(key=lambda dp: ensure_utc(dp.get("Timestamp")) or start_time)
        return datapoints

    def _collect_ec2_metrics(
        self,
        *,
        cw: Any,
        region: str,
        instance_id: str,
        start_time: datetime,
        end_time: datetime,
        lookback_days: int,
    ) -> Ec2MetricSummary:
        dims = [{"Name": "InstanceId", "Value": instance_id}]
        cpu_points = self._get_cw_datapoints(
            cw,
            namespace="AWS/EC2",
            metric_name="CPUUtilization",
            dimensions=dims,
            start_time=start_time,
            end_time=end_time,
            period=86400,
            statistics=["Average"],
            extended_statistics=["p95"],
        )
        net_in_points = self._get_cw_datapoints(
            cw,
            namespace="AWS/EC2",
            metric_name="NetworkIn",
            dimensions=dims,
            start_time=start_time,
            end_time=end_time,
            period=86400,
            statistics=["Sum"],
        )
        net_out_points = self._get_cw_datapoints(
            cw,
            namespace="AWS/EC2",
            metric_name="NetworkOut",
            dimensions=dims,
            start_time=start_time,
            end_time=end_time,
            period=86400,
            statistics=["Sum"],
        )

        cpu_by_day: dict[str, float] = {}
        p95_values: list[float] = []
        for dp in cpu_points:
            ts = ensure_utc(dp.get("Timestamp"))
            if ts is None:
                continue
            day_key = ts.date().isoformat()
            if dp.get("Average") is not None:
                cpu_by_day[day_key] = round(float(dp["Average"]), 2)
            ext = dp.get("ExtendedStatistics") or {}
            if "p95" in ext and ext["p95"] is not None:
                p95_values.append(float(ext["p95"]))

        in_by_day: dict[str, float] = {}
        for dp in net_in_points:
            ts = ensure_utc(dp.get("Timestamp"))
            if ts is not None and dp.get("Sum") is not None:
                in_by_day[ts.date().isoformat()] = float(dp["Sum"])

        out_by_day: dict[str, float] = {}
        for dp in net_out_points:
            ts = ensure_utc(dp.get("Timestamp"))
            if ts is not None and dp.get("Sum") is not None:
                out_by_day[ts.date().isoformat()] = float(dp["Sum"])

        net_mbps_by_day: dict[str, float] = {}
        for day_key in sorted(set(in_by_day) | set(out_by_day)):
            total_bytes = in_by_day.get(day_key, 0.0) + out_by_day.get(day_key, 0.0)
            net_mbps_by_day[day_key] = round((total_bytes * 8.0) / (86400.0 * 1_000_000.0), 4)

        series = _build_daily_series(
            start_time=start_time,
            lookback_days=lookback_days,
            cpu_by_day=cpu_by_day,
            net_mbps_by_day=net_mbps_by_day,
        )

        avg_cpu = round(mean(cpu_by_day.values()), 2) if cpu_by_day else None
        p95_cpu = round(max(p95_values), 2) if p95_values else None
        avg_net = round(mean(net_mbps_by_day.values()), 4) if net_mbps_by_day else None

        return Ec2MetricSummary(
            instance_id=instance_id,
            region=region,
            lookback_days=lookback_days,
            expected_buckets=lookback_days,
            observed_cpu_buckets=len(cpu_by_day),
            avg_cpu_percent=avg_cpu,
            p95_cpu_percent=p95_cpu,
            avg_network_mbps=avg_net,
            observed_at=end_time,
            series=series,
        )

    def _collect_rds_metrics(
        self,
        *,
        cw: Any,
        region: str,
        db_identifier: str,
        start_time: datetime,
        end_time: datetime,
        lookback_days: int,
    ) -> RdsMetricSummary:
        dims = [{"Name": "DBInstanceIdentifier", "Value": db_identifier}]
        cpu_points = self._get_cw_datapoints(
            cw,
            namespace="AWS/RDS",
            metric_name="CPUUtilization",
            dimensions=dims,
            start_time=start_time,
            end_time=end_time,
            period=86400,
            statistics=["Average"],
        )
        conn_points = self._get_cw_datapoints(
            cw,
            namespace="AWS/RDS",
            metric_name="DatabaseConnections",
            dimensions=dims,
            start_time=start_time,
            end_time=end_time,
            period=86400,
            statistics=["Maximum"],
        )

        cpu_by_day: dict[str, float] = {}
        for dp in cpu_points:
            ts = ensure_utc(dp.get("Timestamp"))
            if ts is not None and dp.get("Average") is not None:
                cpu_by_day[ts.date().isoformat()] = round(float(dp["Average"]), 2)

        conn_by_day: dict[str, int] = {}
        for dp in conn_points:
            ts = ensure_utc(dp.get("Timestamp"))
            if ts is not None and dp.get("Maximum") is not None:
                conn_by_day[ts.date().isoformat()] = int(round(float(dp["Maximum"])))

        series = _build_daily_series(
            start_time=start_time,
            lookback_days=lookback_days,
            cpu_by_day=cpu_by_day,
            conn_by_day=conn_by_day,
        )

        avg_cpu = round(mean(cpu_by_day.values()), 2) if cpu_by_day else None
        max_conns = max(conn_by_day.values()) if conn_by_day else None

        return RdsMetricSummary(
            db_instance_identifier=db_identifier,
            region=region,
            lookback_days=lookback_days,
            expected_buckets=lookback_days,
            observed_cpu_buckets=len(cpu_by_day),
            observed_connections_buckets=len(conn_by_day),
            avg_cpu_percent=avg_cpu,
            max_connections=max_conns,
            observed_at=end_time,
            series=series,
        )


def _build_daily_series(
    *,
    start_time: datetime,
    lookback_days: int,
    cpu_by_day: dict[str, float],
    net_mbps_by_day: dict[str, float] | None = None,
    conn_by_day: dict[str, int] | None = None,
) -> tuple[UtilizationPointData, ...]:
    points: list[UtilizationPointData] = []
    # Align chronologically over lookback_days window ending on scan day
    days: Iterable[datetime] = (
        start_time + timedelta(days=offset + 1) for offset in range(lookback_days)
    )
    for dt in days:
        iso_day = dt.date().isoformat()
        points.append(
            UtilizationPointData(
                date=iso_day[5:],  # MM-DD to match UtilizationPoint chart labels
                cpu_percent=cpu_by_day.get(iso_day),
                network_mbps=net_mbps_by_day.get(iso_day) if net_mbps_by_day else None,
                connections=conn_by_day.get(iso_day) if conn_by_day else None,
            )
        )
    return tuple(points)
