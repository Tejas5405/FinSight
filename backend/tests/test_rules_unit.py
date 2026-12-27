from datetime import datetime, timedelta, timezone

from app.rules import evaluate_all_rules
from app.rules.base import (
    EbsSnapshotResource,
    EbsVolumeResource,
    Ec2InstanceResource,
    Ec2MetricSummary,
    ElasticIpResource,
    RdsInstanceResource,
    RdsMetricSummary,
    RuleRuleConfig,
    ScanInventory,
    UtilizationPointData,
)

NOW = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)


def _default_configs() -> dict[str, RuleRuleConfig]:
    return {
        "ebs_unattached": RuleRuleConfig(
            rule_id="ebs_unattached",
            name="Unattached EBS Volume",
            enabled=True,
            default_severity="medium",
            lookback_days=14,
            thresholds={"min_unattached_days": 7},
        ),
        "eip_unassociated": RuleRuleConfig(
            rule_id="eip_unassociated",
            name="Unassociated Elastic IP",
            enabled=True,
            default_severity="medium",
            lookback_days=7,
            thresholds={"hours_per_month": 730},
        ),
        "ec2_idle": RuleRuleConfig(
            rule_id="ec2_idle",
            name="Idle EC2 Instance",
            enabled=True,
            default_severity="high",
            lookback_days=14,
            thresholds={
                "max_avg_cpu_percent": 5.0,
                "max_p95_cpu_percent": 20.0,
                "max_network_mbps": 2.0,
                "min_coverage_ratio": 0.70,
                "min_uptime_days": 7,
            },
        ),
        "ec2_stopped_with_volumes": RuleRuleConfig(
            rule_id="ec2_stopped_with_volumes",
            name="Stopped EC2 With Attached Volumes",
            enabled=True,
            default_severity="medium",
            lookback_days=30,
            thresholds={"min_stopped_days": 7},
        ),
        "snapshot_old": RuleRuleConfig(
            rule_id="snapshot_old",
            name="Aged EBS Snapshot (>90d)",
            enabled=True,
            default_severity="low",
            lookback_days=90,
            thresholds={"retention_days": 90},
        ),
        "rds_idle": RuleRuleConfig(
            rule_id="rds_idle",
            name="Idle RDS Database",
            enabled=True,
            default_severity="high",
            lookback_days=14,
            thresholds={
                "max_avg_cpu_percent": 10.0,
                "max_connections": 5,
                "min_coverage_ratio": 0.70,
            },
        ),
    }


def test_ebs_unattached_detection_and_exclusions() -> None:
    inv = ScanInventory(account_id="123456789012", regions=["us-east-1"], scan_now=NOW)
    inv.ebs_volumes = [
        EbsVolumeResource(
            volume_id="vol-old-orphan",
            region="us-east-1",
            volume_type="io2",
            size_gb=500,
            iops=4000,
            state="available",
            create_time=NOW - timedelta(days=15),
            tags={"Name": "orphan-vol"},
        ),
        EbsVolumeResource(
            volume_id="vol-too-young",
            region="us-east-1",
            volume_type="gp3",
            size_gb=100,
            iops=3000,
            state="available",
            create_time=NOW - timedelta(days=3),
        ),
        EbsVolumeResource(
            volume_id="vol-in-use",
            region="us-east-1",
            volume_type="gp3",
            size_gb=200,
            iops=3000,
            state="in-use",
            create_time=NOW - timedelta(days=30),
            attachments=({"InstanceId": "i-123"},),
        ),
        EbsVolumeResource(
            volume_id="vol-ignored",
            region="us-east-1",
            volume_type="gp2",
            size_gb=100,
            iops=None,
            state="available",
            create_time=NOW - timedelta(days=20),
            tags={"finsight:ignore": "true"},
        ),
        EbsVolumeResource(
            volume_id="vol-no-createtime",
            region="us-east-1",
            volume_type="gp2",
            size_gb=100,
            iops=None,
            state="available",
            create_time=None,
        ),
    ]

    findings = evaluate_all_rules(inv, _default_configs())
    assert [f.resource_id for f in findings] == ["vol-old-orphan"]
    assert findings[0].aws_service == "EBS"
    assert findings[0].savings.price_source == "unavailable"
    assert findings[0].savings.monthly_usd == 0.0
    assert any(s.resource_id == "vol-no-createtime" for s in inv.skips)


def test_eip_unassociated_detection_and_exclusions() -> None:
    inv = ScanInventory(account_id="123456789012", regions=["us-east-1"], scan_now=NOW)
    inv.elastic_ips = [
        ElasticIpResource(
            allocation_id="eipalloc-idle",
            public_ip="54.1.2.3",
            region="us-east-1",
            domain="vpc",
        ),
        ElasticIpResource(
            allocation_id="eipalloc-nat",
            public_ip="54.1.2.4",
            region="us-east-1",
            domain="vpc",
            network_interface_id="eni-999",
        ),
        ElasticIpResource(
            allocation_id="eipalloc-ignored",
            public_ip="54.1.2.5",
            region="us-east-1",
            domain="vpc",
            tags={"FinSightIgnore": "TRUE"},
        ),
    ]
    findings = evaluate_all_rules(inv, _default_configs())
    assert [f.resource_id for f in findings] == ["eipalloc-idle"]
    assert findings[0].aws_service == "VPC"
    assert findings[0].savings.price_source == "unavailable"


def test_ec2_idle_strict_thresholds_and_missing_telemetry_guard() -> None:
    inv = ScanInventory(account_id="123456789012", regions=["us-east-1"], scan_now=NOW)
    inv.ec2_instances = [
        Ec2InstanceResource(
            instance_id="i-idle-ok",
            region="us-east-1",
            instance_type="m6i.large",
            state="running",
            launch_time=NOW - timedelta(days=30),
        ),
        Ec2InstanceResource(
            instance_id="i-spike-p95",
            region="us-east-1",
            instance_type="m6i.large",
            state="running",
            launch_time=NOW - timedelta(days=30),
        ),
        Ec2InstanceResource(
            instance_id="i-sparse-cw",
            region="us-east-1",
            instance_type="m6i.large",
            state="running",
            launch_time=NOW - timedelta(days=30),
        ),
        Ec2InstanceResource(
            instance_id="i-missing-p95",
            region="us-east-1",
            instance_type="m6i.large",
            state="running",
            launch_time=NOW - timedelta(days=30),
        ),
        Ec2InstanceResource(
            instance_id="i-spot",
            region="us-east-1",
            instance_type="m6i.large",
            state="running",
            launch_time=NOW - timedelta(days=30),
            instance_lifecycle="spot",
        ),
        Ec2InstanceResource(
            instance_id="i-young",
            region="us-east-1",
            instance_type="m6i.large",
            state="running",
            launch_time=NOW - timedelta(days=2),
        ),
    ]
    inv.ec2_metrics = {
        ("us-east-1", "i-idle-ok"): Ec2MetricSummary(
            instance_id="i-idle-ok",
            region="us-east-1",
            lookback_days=14,
            expected_buckets=14,
            observed_cpu_buckets=12,
            avg_cpu_percent=1.8,
            p95_cpu_percent=6.4,
            avg_network_mbps=0.35,
            observed_at=NOW,
            series=(UtilizationPointData(date="12-25", cpu_percent=1.8, network_mbps=0.35),),
        ),
        ("us-east-1", "i-spike-p95"): Ec2MetricSummary(
            instance_id="i-spike-p95",
            region="us-east-1",
            lookback_days=14,
            expected_buckets=14,
            observed_cpu_buckets=14,
            avg_cpu_percent=3.0,
            p95_cpu_percent=42.0,
            avg_network_mbps=0.5,
            observed_at=NOW,
        ),
        ("us-east-1", "i-sparse-cw"): Ec2MetricSummary(
            instance_id="i-sparse-cw",
            region="us-east-1",
            lookback_days=14,
            expected_buckets=14,
            observed_cpu_buckets=5,
            avg_cpu_percent=0.5,
            p95_cpu_percent=1.0,
            avg_network_mbps=0.1,
            observed_at=NOW,
        ),
        ("us-east-1", "i-missing-p95"): Ec2MetricSummary(
            instance_id="i-missing-p95",
            region="us-east-1",
            lookback_days=14,
            expected_buckets=14,
            observed_cpu_buckets=14,
            avg_cpu_percent=0.8,
            p95_cpu_percent=None,
            avg_network_mbps=0.1,
            observed_at=NOW,
        ),
        ("us-east-1", "i-spot"): Ec2MetricSummary(
            instance_id="i-spot",
            region="us-east-1",
            lookback_days=14,
            expected_buckets=14,
            observed_cpu_buckets=14,
            avg_cpu_percent=0.4,
            p95_cpu_percent=1.0,
            avg_network_mbps=0.1,
            observed_at=NOW,
        ),
    }

    findings = evaluate_all_rules(inv, _default_configs())
    assert [f.resource_id for f in findings] == ["i-idle-ok"]
    assert len(findings[0].evidence) == 4


def test_ec2_stopped_with_volumes_separates_zero_compute() -> None:
    stopped_20d = (NOW - timedelta(days=20)).strftime("%Y-%m-%d %H:%M:%S")
    stopped_2d = (NOW - timedelta(days=2)).strftime("%Y-%m-%d %H:%M:%S")

    inv = ScanInventory(account_id="123456789012", regions=["us-east-1"], scan_now=NOW)
    inv.ec2_instances = [
        Ec2InstanceResource(
            instance_id="i-stopped-20d",
            region="us-east-1",
            instance_type="m6i.large",
            state="stopped",
            state_transition_reason=f"User initiated ({stopped_20d} GMT)",
            attached_volume_ids=("vol-a", "vol-b"),
        ),
        Ec2InstanceResource(
            instance_id="i-stopped-2d",
            region="us-east-1",
            instance_type="m6i.large",
            state="stopped",
            state_transition_reason=f"User initiated ({stopped_2d} GMT)",
            attached_volume_ids=("vol-c",),
        ),
        Ec2InstanceResource(
            instance_id="i-stopped-no-date",
            region="us-east-1",
            instance_type="m6i.large",
            state="stopped",
            state_transition_reason="",
            attached_volume_ids=("vol-d",),
        ),
    ]
    inv.ebs_volumes = [
        EbsVolumeResource("vol-a", "us-east-1", "gp3", 200, 3000, "in-use", NOW - timedelta(days=50)),
        EbsVolumeResource("vol-b", "us-east-1", "gp2", 300, None, "in-use", NOW - timedelta(days=50)),
        EbsVolumeResource("vol-c", "us-east-1", "gp3", 100, 3000, "in-use", NOW - timedelta(days=10)),
        EbsVolumeResource("vol-d", "us-east-1", "gp3", 100, 3000, "in-use", NOW - timedelta(days=10)),
    ]

    findings = evaluate_all_rules(inv, _default_configs())
    assert [f.resource_id for f in findings] == ["i-stopped-20d"]
    assert findings[0].savings.inputs["computeMonthlyUsd"] == 0
    assert findings[0].savings.inputs["attachedEbsGb"] == 500


def test_snapshot_old_never_estimates_from_volume_size() -> None:
    inv = ScanInventory(account_id="123456789012", regions=["us-east-1"], scan_now=NOW)
    inv.ebs_snapshots = [
        EbsSnapshotResource(
            snapshot_id="snap-old",
            region="us-east-1",
            volume_id="vol-1",
            volume_size_gb=2000,
            start_time=NOW - timedelta(days=120),
            state="completed",
        ),
        EbsSnapshotResource(
            snapshot_id="snap-recent",
            region="us-east-1",
            volume_id="vol-2",
            volume_size_gb=500,
            start_time=NOW - timedelta(days=45),
            state="completed",
        ),
        EbsSnapshotResource(
            snapshot_id="snap-ami",
            region="us-east-1",
            volume_id="vol-3",
            volume_size_gb=500,
            start_time=NOW - timedelta(days=200),
            state="completed",
            is_ami_backed=True,
        ),
        EbsSnapshotResource(
            snapshot_id="snap-backup",
            region="us-east-1",
            volume_id="vol-4",
            volume_size_gb=500,
            start_time=NOW - timedelta(days=200),
            state="completed",
            tags={"aws:backup:source-resource": "arn:aws:ec2:us-east-1:123456789012:volume/vol-4"},
        ),
    ]

    findings = evaluate_all_rules(inv, _default_configs())
    assert [f.resource_id for f in findings] == ["snap-old"]
    assert findings[0].savings.monthly_usd == 0.0
    assert findings[0].savings.price_source == "unavailable"
    assert findings[0].savings.confidence == "low"
    assert "VolumeSize" in findings[0].savings.formula or "changed blocks" in findings[0].savings.formula


def test_rds_idle_detection_and_missing_connections_guard() -> None:
    inv = ScanInventory(account_id="123456789012", regions=["us-east-1"], scan_now=NOW)
    inv.rds_instances = [
        RdsInstanceResource("db-idle", "us-east-1", "db.m6i.xlarge", "postgres", "16.1", "available", True, 100),
        RdsInstanceResource("db-busy-conns", "us-east-1", "db.m6i.xlarge", "postgres", "16.1", "available", False, 100),
        RdsInstanceResource("db-missing-conns", "us-east-1", "db.m6i.xlarge", "postgres", "16.1", "available", False, 100),
        RdsInstanceResource(
            "db-replica",
            "us-east-1",
            "db.m6i.xlarge",
            "postgres",
            "16.1",
            "available",
            False,
            100,
            read_replica_source_db_identifier="db-primary",
        ),
    ]
    inv.rds_metrics = {
        ("us-east-1", "db-idle"): RdsMetricSummary(
            db_instance_identifier="db-idle",
            region="us-east-1",
            lookback_days=14,
            expected_buckets=14,
            observed_cpu_buckets=14,
            observed_connections_buckets=14,
            avg_cpu_percent=2.4,
            max_connections=1,
            observed_at=NOW,
        ),
        ("us-east-1", "db-busy-conns"): RdsMetricSummary(
            db_instance_identifier="db-busy-conns",
            region="us-east-1",
            lookback_days=14,
            expected_buckets=14,
            observed_cpu_buckets=14,
            observed_connections_buckets=14,
            avg_cpu_percent=3.0,
            max_connections=18,
            observed_at=NOW,
        ),
        ("us-east-1", "db-missing-conns"): RdsMetricSummary(
            db_instance_identifier="db-missing-conns",
            region="us-east-1",
            lookback_days=14,
            expected_buckets=14,
            observed_cpu_buckets=14,
            observed_connections_buckets=0,
            avg_cpu_percent=2.0,
            max_connections=None,
            observed_at=NOW,
        ),
    }

    findings = evaluate_all_rules(inv, _default_configs())
    assert [f.resource_id for f in findings] == ["db-idle"]
