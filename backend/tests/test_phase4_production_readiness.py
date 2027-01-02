from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import MagicMock

import boto3
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.ai.sanitizer import extract_allowed_dollar_numbers, verify_ai_output_safety
from app.aws.client import AssumedSessionContext, AwsAssumptionError, AwsClientError, ReadOnlyAwsSessionFactory
from app.aws.collector import AwsResourceCollector
from app.core.config import Settings
from app.core.security import hash_password
from app.models.tables import Finding, Scan
from app.pricing.calculator import calculate_ebs_unattached_savings
from app.pricing.sync import PricingService
from app.repositories.user_repository import UserRepository
from app.rules.base import EbsVolumeResource, Ec2InstanceResource, RdsInstanceResource, ScanInventory
from app.services.scan_service import ScanOrchestrator


def test_assumed_session_expiry_and_account_mismatch_rejected() -> None:
    now = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
    ctx_fresh = AssumedSessionContext(
        session=boto3.Session(),
        account_id="123456789012",
        default_region="us-east-1",
        expires_at=now + timedelta(minutes=15),
    )
    assert ctx_fresh.is_expired(now=now) is False

    ctx_expiring = AssumedSessionContext(
        session=boto3.Session(),
        account_id="123456789012",
        default_region="us-east-1",
        expires_at=now + timedelta(seconds=30),
    )
    assert ctx_expiring.is_expired(now=now, skew_seconds=60) is True

    # Account mismatch between configured AWS_ROLE_ARN and STS response MUST raise AWS_ACCOUNT_MISMATCH
    mock_sts = MagicMock()
    mock_sts.assume_role.return_value = {
        "Credentials": {
            "AccessKeyId": "ASIAEXAMPLEKEY",
            "SecretAccessKey": "example-secret",
            "SessionToken": "example-token",
            "Expiration": now + timedelta(minutes=15),
        },
        "AssumedRoleUser": {
            "Arn": "arn:aws:sts::999999999999:assumed-role/FinSightReadOnly/finsight-readonly-scan"
        },
    }
    mock_base = MagicMock()
    mock_base.client.return_value = mock_sts

    settings = Settings(
        APP_ENV="test",
        AWS_ROLE_ARN="arn:aws:iam::123456789012:role/FinSightReadOnly",
        AWS_EXTERNAL_ID="ext-id-123456",
        AWS_REGION="us-east-1",
    )
    factory = ReadOnlyAwsSessionFactory(settings, base_session=mock_base)
    with pytest.raises(AwsAssumptionError) as exc_info:
        factory.assume_readonly_session()
    assert exc_info.value.code == "AWS_ACCOUNT_MISMATCH"


def test_collector_rejects_invalid_region_identifier() -> None:
    ctx = AssumedSessionContext(
        session=boto3.Session(),
        account_id="123456789012",
        default_region="us-east-1",
    )
    collector = AwsResourceCollector(ctx)
    with pytest.raises(AwsClientError) as exc_info:
        collector.discover_regions(["us-east-1", "bad region; drop"])
    assert exc_info.value.code == "AWS_INVALID_REGION"


def test_collector_isolates_partial_region_failure_and_deduplicates(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = AssumedSessionContext(
        session=boto3.Session(),
        account_id="123456789012",
        default_region="us-east-1",
    )
    collector = AwsResourceCollector(ctx)

    def fake_collect_region_resources(region: str, inventory: ScanInventory) -> None:
        if region == "eu-west-1":
            raise AwsClientError("Access denied in eu-west-1", code="AWS_PERMISSION_DENIED")
        vol = EbsVolumeResource(
            volume_id="vol-dup-1",
            region=region,
            volume_type="gp3",
            size_gb=100,
            iops=3000,
            state="available",
            create_time=datetime(2026, 11, 1, tzinfo=timezone.utc),
            attachments=(),
            tags={},
        )
        # Intentionally append duplicate to verify deduplication
        inventory.ebs_volumes.extend([vol, vol])

    monkeypatch.setattr(collector, "_collect_region_resources", fake_collect_region_resources)
    monkeypatch.setattr(collector, "_collect_region_metrics", lambda *_args, **_kwargs: None)

    inventory = collector.collect_inventory(regions=["us-east-1", "eu-west-1"])
    assert len(inventory.ebs_volumes) == 1
    assert "eu-west-1" in inventory.region_errors
    assert inventory.successful_regions == ["us-east-1"]


def test_collector_isolates_per_instance_cloudwatch_metric_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = AssumedSessionContext(
        session=MagicMock(),
        account_id="123456789012",
        default_region="us-east-1",
    )
    collector = AwsResourceCollector(ctx)
    now = datetime(2026, 12, 27, tzinfo=timezone.utc)
    inventory = ScanInventory(
        account_id="123456789012",
        regions=["us-east-1"],
        scan_now=now,
        ec2_instances=[
            Ec2InstanceResource(
                instance_id="i-fail",
                region="us-east-1",
                instance_type="m6i.large",
                state="running",
                launch_time=now - timedelta(days=30),
                platform_details="Linux/UNIX",
                instance_lifecycle=None,
                state_transition_reason=None,
                attached_volume_ids=(),
                tags={},
            ),
            Ec2InstanceResource(
                instance_id="i-ok",
                region="us-east-1",
                instance_type="m6i.large",
                state="running",
                launch_time=now - timedelta(days=30),
                platform_details="Linux/UNIX",
                instance_lifecycle=None,
                state_transition_reason=None,
                attached_volume_ids=(),
                tags={},
            ),
        ],
        rds_instances=[
            RdsInstanceResource(
                db_instance_identifier="db-fail",
                region="us-east-1",
                db_instance_class="db.r6g.large",
                engine="postgres",
                engine_version="16.1",
                db_instance_status="available",
                multi_az=False,
                allocated_storage_gb=100,
                read_replica_source_db_identifier=None,
                tags={},
            )
        ],
    )

    def fake_ec2_metrics(**kwargs: object) -> object:
        if kwargs["instance_id"] == "i-fail":
            raise AwsClientError("Throttling on i-fail", code="AWS_THROTTLING")
        return MagicMock(instance_id="i-ok")

    def fake_rds_metrics(**kwargs: object) -> object:
        raise AwsClientError("AccessDenied on db-fail", code="AWS_PERMISSION_DENIED")

    monkeypatch.setattr(collector, "_collect_ec2_metrics", fake_ec2_metrics)
    monkeypatch.setattr(collector, "_collect_rds_metrics", fake_rds_metrics)

    collector._collect_region_metrics("us-east-1", inventory, lookback_days=14)
    assert ("us-east-1", "i-ok") in inventory.ec2_metrics
    assert ("us-east-1", "i-fail") not in inventory.ec2_metrics
    assert len(inventory.metric_errors) == 2
    assert any("i-fail" in err for err in inventory.metric_errors)
    assert any("db-fail" in err for err in inventory.metric_errors)


def test_partial_region_scan_does_not_falsely_resolve_failed_region_findings(
    db_session: Session,
) -> None:
    user = UserRepository(db_session).create_user(
        email="partial@finsight.dev",
        hashed_password=hash_password("PartialScan!2026"),
        full_name="Partial Tester",
    )
    prev_scan = Scan(
        user_id=user.id,
        account_id="123456789012",
        status="completed",
        triggered_by="seed",
        regions=["us-east-1", "eu-west-1"],
    )
    db_session.add(prev_scan)
    db_session.flush()

    eu_finding = Finding(
        user_id=user.id,
        scan_id=prev_scan.id,
        account_id="123456789012",
        rule_id="ebs_unattached",
        rule_name="Unattached EBS Volume",
        title="EU unattached volume",
        severity="medium",
        status="open",
        aws_service="EBS",
        region="eu-west-1",
        resource_id="vol-eu-99",
        resource_type="gp3 · 100 GiB",
        savings_monthly_usd=Decimal("8.00"),
        savings_formula="100 * 0.08 = 8.00",
        price_source="AWS Pricing API",
        confidence="high",
    )
    us_finding = Finding(
        user_id=user.id,
        scan_id=prev_scan.id,
        account_id="123456789012",
        rule_id="ebs_unattached",
        rule_name="Unattached EBS Volume",
        title="US unattached volume",
        severity="medium",
        status="open",
        aws_service="EBS",
        region="us-east-1",
        resource_id="vol-us-11",
        resource_type="gp3 · 100 GiB",
        savings_monthly_usd=Decimal("8.00"),
        savings_formula="100 * 0.08 = 8.00",
        price_source="AWS Pricing API",
        confidence="high",
    )
    db_session.add_all([eu_finding, us_finding])
    db_session.commit()

    new_scan = Scan(
        user_id=user.id,
        account_id="123456789012",
        status="running",
        triggered_by="test",
        regions=["us-east-1", "eu-west-1"],
    )
    db_session.add(new_scan)
    db_session.commit()

    service = ScanOrchestrator(settings=Settings(APP_ENV="test"))
    # Only us-east-1 succeeded; eu-west-1 failed and must NOT be resolved.
    service._persist_scan_results(
        db=db_session,
        scan=new_scan,
        user_id=user.id,
        candidates=[],
        scanned_regions=["us-east-1"],
        scan_now=datetime(2026, 12, 27, tzinfo=timezone.utc),
    )
    db_session.commit()
    db_session.refresh(eu_finding)
    db_session.refresh(us_finding)

    assert eu_finding.status == "open"
    assert us_finding.status == "resolved"


def test_ai_sanitizer_rejects_usd_variants_and_passive_execution_claims() -> None:
    allowed = extract_allowed_dollar_numbers({"savingsMonthlyUsd": 42.5, "note": "Estimated USD 42.50"})
    assert 42.5 in allowed

    ok, err = verify_ai_output_safety(
        ai_texts=["Potential savings are USD 42.50 per month."],
        allowed_dollar_numbers=allowed,
    )
    assert ok is True and err is None

    bad_usd_prefix, err1 = verify_ai_output_safety(
        ai_texts=["You could save USD 999.00 per month."],
        allowed_dollar_numbers=allowed,
    )
    assert bad_usd_prefix is False and err1 is not None

    bad_dollars_word, err2 = verify_ai_output_safety(
        ai_texts=["Estimated impact is 750 dollars monthly."],
        allowed_dollar_numbers=allowed,
    )
    assert bad_dollars_word is False and err2 is not None

    bad_passive, err3 = verify_ai_output_safety(
        ai_texts=["The unattached volume has been deleted from your account."],
        allowed_dollar_numbers=allowed,
    )
    assert bad_passive is False and err3 is not None


def test_gp3_savings_discloses_throughput_limitation(db_session: Session) -> None:
    pricing = PricingService(db_session)
    now = datetime(2026, 12, 27, tzinfo=timezone.utc)
    fake_rec = MagicMock(price_usd=Decimal("0.08"), price_source="AWS Pricing API", retrieved_at=now)
    pricing.resolve_ebs_storage_rate = MagicMock(return_value=fake_rec)  # type: ignore[method-assign]

    savings, monthly = calculate_ebs_unattached_savings(
        pricing=pricing,
        inputs={"region": "us-east-1", "volumeType": "gp3", "sizeGb": 100, "iops": 3000},
        now=now,
    )
    assert monthly == 8.0
    assert any("125 MB/s" in note and "excluded" in note for note in savings.limitations)


def test_request_id_sanitization_referer_csrf_hsts_and_readiness(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Unsafe X-Request-ID is replaced with a safe generated ID
    resp = client.get("/health", headers={"X-Request-ID": "bad id with spaces!<script>"})
    assert resp.status_code == 200
    returned_id = resp.headers.get("x-request-id", "")
    assert returned_id and "<" not in returned_id and " " not in returned_id

    # Valid X-Request-ID is echoed back
    ok_id = client.get("/health", headers={"X-Request-ID": "req_abc-123.45"})
    assert ok_id.headers.get("x-request-id") == "req_abc-123.45"

    # Readiness returns non-secret booleans only
    ready = client.get("/health/ready")
    assert ready.status_code == 200
    body = ready.json()
    assert body["status"] == "ready"
    assert body["database"] == "connected"
    assert isinstance(body["awsRoleConfigured"], bool)
    assert isinstance(body["aiKeyConfigured"], bool)
    assert "aws_role_arn" not in body and "external_id" not in body and "ai_api_key" not in body

    # Cookie-authenticated mutation with untrusted Referer and no Origin MUST be blocked
    user = UserRepository(db_session).create_user(
        email="csrfref@finsight.dev",
        hashed_password=hash_password("CsrfRefPass!2026"),
        full_name="CSRF Tester",
    )
    login_resp = client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "CsrfRefPass!2026"},
    )
    assert login_resp.status_code == 200

    blocked = client.patch(
        "/api/rules/snapshot_old",
        json={"enabled": False},
        headers={"Origin": "", "Referer": "https://evil.example.com/attack.html"},
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "FORBIDDEN"

    # HSTS header enabled when APP_ENV=production
    monkeypatch.setenv("APP_ENV", "production")
    from app.core.config import get_settings

    get_settings.cache_clear()
    prod_resp = client.get("/health")
    assert "max-age=31536000" in prod_resp.headers.get("strict-transport-security", "")
    get_settings.cache_clear()


def test_collector_wraps_client_error_without_exposing_raw_exception() -> None:
    mock_ec2 = MagicMock()
    mock_ec2.get_paginator.return_value.paginate.side_effect = ClientError(
        {"Error": {"Code": "AccessDenied", "Message": "Secret internal detail"}},
        "DescribeInstances",
    )
    ctx = AssumedSessionContext(
        session=boto3.Session(),
        account_id="123456789012",
        default_region="us-east-1",
    )
    collector = AwsResourceCollector(ctx)
    with pytest.raises(AwsClientError) as exc_info:
        collector._collect_ec2_instances(mock_ec2, "us-east-1")
    assert exc_info.value.code == "AWS_PERMISSION_DENIED"
    assert "Secret internal detail" not in str(exc_info.value)
