from datetime import datetime, timedelta, timezone
from typing import Any
import uuid

import boto3
from botocore.stub import Stubber
from fastapi.testclient import TestClient
from moto import mock_aws
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.api.routes.scans import get_scan_orchestrator
from app.aws.client import (
    AssumedSessionContext,
    AwsAssumptionError,
    AwsPermissionError,
    ReadOnlyAwsSessionFactory,
)
from app.aws.collector import AwsResourceCollector
from app.core.config import Settings
from app.core.seed import DEFAULT_DEV_USER_EMAIL, seed_development_user_and_rules
from app.core.security import hash_password
from app.models.tables import Finding, Scan
from app.repositories.user_repository import UserRepository
from app.rules import evaluate_all_rules
from app.rules.base import RuleRuleConfig
from app.services.scan_service import ScanOrchestrator


def _settings_with_role() -> Settings:
    return Settings(
        APP_ENV="test",
        DATABASE_URL="sqlite://",
        AWS_REGION="us-east-1",
        AWS_ROLE_ARN="arn:aws:iam::123456789012:role/FinSightReadOnlyRole",
        AWS_EXTERNAL_ID="finsight-test-external-id",
    )


def _login_cookie_client(client: TestClient, email: str, password: str) -> None:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text


def test_sts_assume_role_and_invalid_role_handling() -> None:
    bad_settings = Settings(APP_ENV="test", DATABASE_URL="sqlite://", AWS_ROLE_ARN="")
    with pytest.raises(AwsAssumptionError, match="AWS_ROLE_ARN"):
        ReadOnlyAwsSessionFactory(bad_settings).assume_readonly_session()

    base_session = boto3.Session(
        aws_access_key_id="testing",
        aws_secret_access_key="testing",
        region_name="us-east-1",
    )
    sts = base_session.client("sts", region_name="us-east-1")
    with Stubber(sts) as stub:
        stub.add_client_error(
            "assume_role",
            service_error_code="AccessDenied",
            service_message="Not authorized to perform sts:AssumeRole",
        )

        class _FixedSession(boto3.Session):
            def client(self, service_name: str, **kwargs: Any):  # type: ignore[override]
                if service_name == "sts":
                    return sts
                return super().client(service_name, **kwargs)

        with pytest.raises(AwsAssumptionError, match="STS AssumeRole failed"):
            ReadOnlyAwsSessionFactory(
                _settings_with_role(),
                base_session=_FixedSession(
                    aws_access_key_id="testing",
                    aws_secret_access_key="testing",
                    region_name="us-east-1",
                ),
            ).assume_readonly_session()

    with mock_aws():
        ctx = ReadOnlyAwsSessionFactory(_settings_with_role()).assume_readonly_session()
        assert ctx.account_id == "123456789012"
        creds = ctx.session.get_credentials()
        assert creds is not None and creds.token is not None


def test_stubber_pagination_access_denied_and_cw_p95_metrics() -> None:
    session = boto3.Session(
        aws_access_key_id="test",
        aws_secret_access_key="test",
        aws_session_token="test-token",
        region_name="us-east-1",
    )
    ec2 = session.client("ec2", region_name="us-east-1")
    cw = session.client("cloudwatch", region_name="us-east-1")
    ctx = AssumedSessionContext(session=session, account_id="123456789012", default_region="us-east-1")
    collector = AwsResourceCollector(ctx)

    # 1. Paginated EC2 DescribeInstances across 2 pages
    now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)
    with Stubber(ec2) as stub:
        stub.add_response(
            "describe_instances",
            {
                "Reservations": [
                    {
                        "Instances": [
                            {
                                "InstanceId": "i-page1",
                                "InstanceType": "t3.micro",
                                "State": {"Name": "running"},
                                "LaunchTime": now - timedelta(days=20),
                            }
                        ]
                    }
                ],
                "NextToken": "page-2-token",
            },
        )
        stub.add_response(
            "describe_instances",
            {
                "Reservations": [
                    {
                        "Instances": [
                            {
                                "InstanceId": "i-page2",
                                "InstanceType": "t3.small",
                                "State": {"Name": "running"},
                                "LaunchTime": now - timedelta(days=20),
                            }
                        ]
                    }
                ]
            },
            {"NextToken": "page-2-token"},
        )
        instances = collector._collect_ec2_instances(ec2, "us-east-1")
        assert [i.instance_id for i in instances] == ["i-page1", "i-page2"]

    # 2. Missing IAM permission raises AwsPermissionError cleanly
    with Stubber(ec2) as stub:
        stub.add_client_error(
            "describe_volumes",
            service_error_code="UnauthorizedOperation",
            service_message="Denied",
        )
        with pytest.raises(AwsPermissionError, match="ec2:DescribeVolumes"):
            collector._collect_ebs_volumes(ec2, "us-east-1")

    # 3. DescribeImages AccessDenied degrades gracefully for snapshots
    with Stubber(ec2) as stub:
        stub.add_client_error(
            "describe_images",
            service_error_code="AccessDenied",
            service_message="Cannot describe AMIs",
        )
        assert collector._collect_ami_snapshot_ids(ec2, "us-east-1") == set()

    # 4. CloudWatch ExtendedStatistics p95 via Stubber (Moto omits p95 ExtendedStatistics)
    cpu_datapoints = [
        {
            "Timestamp": now - timedelta(days=d),
            "Average": 2.1,
            "ExtendedStatistics": {"p95": 4.8},
            "Unit": "Percent",
        }
        for d in range(12)
    ]
    net_in_dps = [{"Timestamp": now - timedelta(days=d), "Sum": 500_000.0} for d in range(12)]
    net_out_dps = [{"Timestamp": now - timedelta(days=d), "Sum": 400_000.0} for d in range(12)]

    with Stubber(cw) as stub:
        stub.add_response("get_metric_statistics", {"Label": "CPUUtilization", "Datapoints": cpu_datapoints})
        stub.add_response("get_metric_statistics", {"Label": "NetworkIn", "Datapoints": net_in_dps})
        stub.add_response("get_metric_statistics", {"Label": "NetworkOut", "Datapoints": net_out_dps})

        summary = collector._collect_ec2_metrics(
            cw=cw,
            region="us-east-1",
            instance_id="i-page1",
            start_time=now - timedelta(days=14),
            end_time=now,
            lookback_days=14,
        )
        assert summary.observed_cpu_buckets == 12
        assert summary.avg_cpu_percent == 2.1
        assert summary.p95_cpu_percent == 4.8
        assert summary.avg_network_mbps is not None and summary.avg_network_mbps < 0.01


def test_moto_multiregion_discovery_and_missing_cw_preservation() -> None:
    with mock_aws():
        ctx = ReadOnlyAwsSessionFactory(_settings_with_role()).assume_readonly_session()

        # Provision EBS volumes, EIP, Snapshot across two regions
        ec2_east = ctx.session.client("ec2", region_name="us-east-1")
        ec2_west = ctx.session.client("ec2", region_name="us-west-2")
        rds_east = ctx.session.client("rds", region_name="us-east-1")
        cw_east = ctx.session.client("cloudwatch", region_name="us-east-1")

        ec2_east.create_volume(AvailabilityZone="us-east-1a", Size=120, VolumeType="gp3")
        ec2_west.allocate_address(Domain="vpc")

        ec2_east.run_instances(
            ImageId="ami-12345678",
            MinCount=1,
            MaxCount=1,
            InstanceType="t3.micro",
        )
        rds_east.create_db_instance(
            DBInstanceIdentifier="db-moto-idle",
            DBInstanceClass="db.t3.small",
            Engine="postgres",
            AllocatedStorage=20,
            MasterUsername="postgres",
            MasterUserPassword="SecretPassword123!",
        )

        # Populate partial CloudWatch RDS metrics: 12/14 days CPU + 12/14 days Connections
        now = datetime.now(timezone.utc)
        for day_offset in range(12):
            ts = now - timedelta(days=day_offset + 1)
            cw_east.put_metric_data(
                Namespace="AWS/RDS",
                MetricData=[
                    {
                        "MetricName": "CPUUtilization",
                        "Dimensions": [{"Name": "DBInstanceIdentifier", "Value": "db-moto-idle"}],
                        "Timestamp": ts,
                        "Value": 2.5,
                        "Unit": "Percent",
                    },
                    {
                        "MetricName": "DatabaseConnections",
                        "Dimensions": [{"Name": "DBInstanceIdentifier", "Value": "db-moto-idle"}],
                        "Timestamp": ts,
                        "Value": 1.0,
                        "Unit": "Count",
                    },
                ],
            )

        collector = AwsResourceCollector(ctx)
        inv = collector.collect_inventory(regions=["us-east-1", "us-west-2"], scan_now=now)
        # 1 standalone available gp3 volume + 1 EC2 instance root in-use volume
        assert len(inv.ebs_volumes) == 2
        assert sum(1 for v in inv.ebs_volumes if v.state == "available") == 1
        assert len(inv.elastic_ips) == 1
        assert len(inv.rds_instances) == 1
        # Running EC2 in Moto has no p95 ExtendedStatistics -> collector preserves None rather than fabricating!
        ec2_id = inv.ec2_instances[0].instance_id
        assert inv.ec2_metrics[("us-east-1", ec2_id)].p95_cpu_percent is None

        # RDS summary has real metrics and None on missing days in series
        rds_summary = inv.rds_metrics[("us-east-1", "db-moto-idle")]
        assert rds_summary.observed_cpu_buckets >= 11
        assert rds_summary.max_connections == 1
        assert any(pt.cpu_percent is None for pt in rds_summary.series)

        # Evaluate EIP + RDS rules directly (volume just created so < 7d age exclusion works too!)
        rules = {
            "ebs_unattached": RuleRuleConfig("ebs_unattached", "Unattached EBS Volume", True, "medium", 14, {"min_unattached_days": 7}),
            "eip_unassociated": RuleRuleConfig("eip_unassociated", "Unassociated Elastic IP", True, "medium", 7, {}),
            "ec2_idle": RuleRuleConfig("ec2_idle", "Idle EC2 Instance", True, "high", 14, {"min_uptime_days": 0}),
            "ec2_stopped_with_volumes": RuleRuleConfig("ec2_stopped_with_volumes", "Stopped EC2 With Attached Volumes", True, "medium", 30, {}),
            "snapshot_old": RuleRuleConfig("snapshot_old", "Aged EBS Snapshot (>90d)", True, "low", 90, {}),
            "rds_idle": RuleRuleConfig("rds_idle", "Idle RDS Database", True, "high", 14, {"min_coverage_ratio": 0.70}),
        }
        findings = evaluate_all_rules(inv, rules)
        found_rules = {f.rule_id for f in findings}
        assert "eip_unassociated" in found_rules
        assert "rds_idle" in found_rules
        # New EBS volume (<7d) and EC2 missing p95 were cleanly excluded!
        assert "ebs_unattached" not in found_rules
        assert "ec2_idle" not in found_rules


def test_scan_lifecycle_dedup_compare_failures_and_isolation(
    client: TestClient,
    db_session: Session,
) -> None:
    user1, _ = seed_development_user_and_rules(db_session)
    user2 = UserRepository(db_session).create_user(
        email="other@finsight.dev",
        hashed_password=hash_password("OtherUserPass!2026"),
        full_name="Marcus Vance",
    )

    with mock_aws():
        settings = _settings_with_role()
        orchestrator = ScanOrchestrator(settings=settings)
        client.app.dependency_overrides[get_scan_orchestrator] = lambda: orchestrator  # type: ignore[union-attr]

        try:
            _login_cookie_client(client, DEFAULT_DEV_USER_EMAIL, "FinSightDev!2026")

            # Seed an unassociated EIP in Moto
            base_ec2 = boto3.client("ec2", region_name="us-east-1")
            alloc = base_ec2.allocate_address(Domain="vpc")
            alloc_id = alloc["AllocationId"]

            # Scan 1 (BackgroundTasks executes synchronously before TestClient returns)
            res1 = client.post("/api/scans", json={"regions": ["us-east-1"]})
            assert res1.status_code == 202, res1.text
            scan1_id = res1.json()["id"]

            scan1_detail = client.get(f"/api/scans/{scan1_id}").json()
            assert scan1_detail["status"] == "completed"
            assert scan1_detail["findingsCount"] == 1
            assert scan1_detail["totalMonthlySavingsUsd"] == 0.0

            findings_page = client.get("/api/findings").json()
            assert findings_page["total"] == 1
            assert findings_page["items"][0]["resourceId"] == alloc_id
            assert findings_page["items"][0]["savings"]["priceSource"] == "unavailable"
            f1_id = findings_page["items"][0]["id"]

            # Repeat Scan 2 with SAME resource -> NO duplicate finding created!
            res2 = client.post("/api/scans", json={"regions": ["us-east-1"]})
            assert res2.status_code == 202
            scan2_id = res2.json()["id"]
            assert db_session.query(Finding).count() == 1

            cmp_same = client.get(f"/api/scans/compare?a={scan1_id}&b={scan2_id}").json()
            assert len(cmp_same["unchangedFindings"]) == 1
            assert len(cmp_same["newFindings"]) == 0
            assert len(cmp_same["resolvedFindings"]) == 0

            # Scan 3: release old EIP, allocate a new EIP -> old resolves, new appears in compare!
            base_ec2.release_address(AllocationId=alloc_id)
            alloc2 = base_ec2.allocate_address(Domain="vpc")
            res3 = client.post("/api/scans", json={"regions": ["us-east-1"]})
            assert res3.status_code == 202
            scan3_id = res3.json()["id"]

            cmp_diff = client.get(f"/api/scans/compare?a={scan1_id}&b={scan3_id}").json()
            assert [f["resourceId"] for f in cmp_diff["newFindings"]] == [alloc2["AllocationId"]]
            assert [f["resourceId"] for f in cmp_diff["resolvedFindings"]] == [alloc_id]

            old_row = db_session.execute(
                select(Finding).where(Finding.id == uuid.UUID(f1_id))
            ).scalar_one()
            assert old_row.status == "resolved"

            # Finding status update + Rule toggle + Overview
            patch_res = client.patch(
                f"/api/findings/{findings_page['items'][0]['id']}/status",
                json={"status": "ignored"},
            )
            assert patch_res.status_code == 200
            assert patch_res.json()["status"] == "ignored"

            rules_res = client.get("/api/rules")
            assert rules_res.status_code == 200 and len(rules_res.json()) == 6
            rule_patch = client.patch("/api/rules/snapshot_old", json={"enabled": False})
            assert rule_patch.status_code == 200
            assert rule_patch.json()["enabled"] is False

            ov_res = client.get("/api/overview")
            assert ov_res.status_code == 200
            assert ov_res.json()["resourcesScanned"] >= 1

            # Concurrent scan guard -> 409 Conflict
            running_scan = Scan(
                user_id=user1.id,
                account_id="123456789012",
                status="running",
                progress_stage="discovering",
                progress_percent=10,
                triggered_by="Test",
                regions=["us-east-1"],
            )
            db_session.add(running_scan)
            db_session.commit()
            conflict = client.post("/api/scans", json={"regions": ["us-east-1"]})
            assert conflict.status_code == 409
            bypass_attempt = client.post(
                "/api/scans",
                json={"accountId": "arbitrary-bypass-id", "regions": ["us-east-1"]},
            )
            assert bypass_attempt.status_code == 409
            db_session.delete(running_scan)
            db_session.commit()

            # Tenant isolation: User 2 sees 0 findings/scans and gets 404 on User 1 IDs
            client.post("/api/auth/logout")
            _login_cookie_client(client, user2.email, "OtherUserPass!2026")
            assert client.get("/api/scans").json() == []
            assert client.get(f"/api/scans/{scan1_id}").status_code == 404
            assert client.get(f"/api/findings/{f1_id}").status_code == 404
            assert client.get(f"/api/scans/compare?a={scan1_id}&b={scan3_id}").status_code == 404
        finally:
            client.app.dependency_overrides.clear()  # type: ignore[union-attr]


def test_scan_failure_marks_failed_without_leaking_secrets(
    db_session: Session,
) -> None:
    user, _ = seed_development_user_and_rules(db_session)
    bad_settings = Settings(
        APP_ENV="test",
        DATABASE_URL="sqlite://",
        AWS_ROLE_ARN="",
        AWS_EXTERNAL_ID="super-secret-external-id",
    )
    scan = Scan(
        user_id=user.id,
        account_id="123456789012",
        status="running",
        progress_stage="discovering",
        progress_percent=5,
        triggered_by="Test",
        regions=["us-east-1"],
    )
    db_session.add(scan)
    db_session.commit()

    orchestrator = ScanOrchestrator(settings=bad_settings)
    session_maker = sessionmaker(bind=db_session.get_bind(), autocommit=False, autoflush=False)
    orchestrator.execute_scan_background(
        scan_id=scan.id,
        user_id=user.id,
        requested_regions=["us-east-1"],
        session_maker=session_maker,
    )
    db_session.refresh(scan)
    assert scan.status == "failed"
    assert scan.error is not None
    assert "super-secret-external-id" not in scan.error
