from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import json
from typing import Any
from unittest.mock import MagicMock

import boto3
from botocore.exceptions import ClientError
from botocore.stub import Stubber
from fastapi.testclient import TestClient
from moto import mock_aws
import pytest
from sqlalchemy.orm import Session

from app.ai.assistant_service import AiService
from app.api.routes.ai import get_ai_service
from app.api.routes.overview import get_aws_verifier
from app.api.routes.scans import get_scan_orchestrator
from app.aws.client import AssumedSessionContext, AwsClientError, AwsPermissionError, ReadOnlyAwsSessionFactory
from app.aws.collector import AwsResourceCollector
from app.aws.verifier import AwsConnectionVerifier
from app.core.config import Settings
from app.core.seed import DEFAULT_DEV_USER_EMAIL, seed_development_user_and_rules
from app.pricing.calculator import apply_deterministic_pricing
from app.pricing.catalog import AwsPricingCatalogClient
from app.pricing.sync import PricingService
from app.rules.base import CandidateFinding, SavingsData
from app.services.cost_service import CostExplorerClient, CostIntelligenceService
from app.services.scan_service import ScanOrchestrator


def _sandbox_settings(**overrides: Any) -> Settings:
    base: dict[str, Any] = {
        "APP_ENV": "test",
        "DATABASE_URL": "sqlite://",
        "AWS_REGION": "us-east-1",
        "AWS_SCAN_REGIONS": "us-east-1,eu-west-1",
        "AWS_ROLE_ARN": "arn:aws:iam::123456789012:role/FinSightReadOnlyRole",
        "AWS_EXTERNAL_ID": "super-secret-external-id-value",
        "AI_PROVIDER": "none",
    }
    base.update(overrides)
    return Settings(**base)


def _login(client: TestClient) -> None:
    res = client.post(
        "/api/auth/login",
        json={"email": DEFAULT_DEV_USER_EMAIL, "password": "FinSightDev!2026"},
    )
    assert res.status_code == 200, res.text


def test_verify_endpoint_requires_auth_and_returns_zero_credentials(
    client: TestClient,
    db_session: Session,
) -> None:
    assert client.post("/api/aws/verify", json={}).status_code == 401

    seed_development_user_and_rules(db_session)
    _login(client)

    with mock_aws():
        settings = _sandbox_settings()
        verifier = AwsConnectionVerifier(settings=settings)
        client.app.dependency_overrides[get_aws_verifier] = lambda: verifier  # type: ignore[union-attr]
        try:
            resp = client.post(
                "/api/aws/verify",
                json={"regions": ["us-east-1", "us-west-2"], "probeServices": False},
            )
            assert resp.status_code == 200, resp.text
            data = resp.json()
            assert data["status"] == "verified"
            assert data["roleArnConfigured"] is True
            assert data["roleArnValid"] is True
            assert data["externalIdConfigured"] is True
            assert data["accountIdMasked"] == "****9012"
            assert data["accountIdentityMatched"] is True
            assert data["temporaryCredentialsAvailable"] is True
            assert data["credentialsExpireAt"] is not None
            assert data["availableRegions"] == ["us-east-1", "us-west-2"]
            assert data["unavailableRegions"] == []

            serialized = json.dumps(data)
            assert "super-secret-external-id-value" not in serialized
            assert "AccessKeyId" not in serialized
            assert "SecretAccessKey" not in serialized
            assert "SessionToken" not in serialized
            assert "ASIA" not in serialized
            assert "123456789012" not in serialized
        finally:
            client.app.dependency_overrides.clear()  # type: ignore[union-attr]


def test_verify_failure_modes_role_external_id_mismatch_expiry_regions_and_permissions() -> None:
    # 1. Missing role ARN
    res_unconf = AwsConnectionVerifier(settings=_sandbox_settings(AWS_ROLE_ARN="")).verify()
    assert res_unconf.status == "unconfigured"
    assert res_unconf.errorCode == "AWS_ROLE_NOT_CONFIGURED"

    # 2. Invalid role ARN format
    res_bad_arn = AwsConnectionVerifier(settings=_sandbox_settings(AWS_ROLE_ARN="not-an-arn")).verify()
    assert res_bad_arn.status == "failed"
    assert res_bad_arn.errorCode == "AWS_ROLE_ARN_INVALID"

    # 3. Invalid region identifier
    res_bad_reg = AwsConnectionVerifier(settings=_sandbox_settings()).verify(regions=["us-east-1", "invalid!"])
    assert res_bad_reg.status == "failed"
    assert res_bad_reg.errorCode == "AWS_INVALID_REGION"

    # 4. Invalid ExternalId / STS AssumeRole AccessDenied
    base_session = boto3.Session(
        aws_access_key_id="testing", aws_secret_access_key="testing", region_name="us-east-1"
    )
    sts_bad = base_session.client("sts", region_name="us-east-1")
    with Stubber(sts_bad) as stub:
        stub.add_client_error(
            "assume_role",
            service_error_code="AccessDenied",
            service_message="ExternalId mismatch",
        )

        class _DenyStsSession(boto3.Session):
            def client(self, service_name: str, **kwargs: Any):  # type: ignore[override]
                return sts_bad if service_name == "sts" else super().client(service_name, **kwargs)

        res_ext = AwsConnectionVerifier(
            settings=_sandbox_settings(),
            session_factory_provider=lambda cfg: ReadOnlyAwsSessionFactory(
                cfg, base_session=_DenyStsSession(region_name="us-east-1")
            ),
        ).verify()
        assert res_ext.status == "failed"
        assert res_ext.errorCode == "AWS_ASSUME_ROLE_FAILED"
        assert "super-secret-external-id-value" not in json.dumps(res_ext.model_dump(mode="json"))

    # 5. Expired temporary STS credentials
    now = datetime(2026, 12, 27, 16, 0, tzinfo=timezone.utc)
    expired_session = boto3.Session(
        aws_access_key_id="ASIAEXAMPLE",
        aws_secret_access_key="SECRETEXAMPLE",
        aws_session_token="TOKENEXAMPLE",
        region_name="us-east-1",
    )
    fake_factory_exp = MagicMock()
    fake_factory_exp.assume_readonly_session.return_value = AssumedSessionContext(
        session=expired_session,
        account_id="123456789012",
        default_region="us-east-1",
        expires_at=now - timedelta(minutes=2),
    )
    res_exp = AwsConnectionVerifier(
        settings=_sandbox_settings(),
        session_factory_provider=lambda _cfg: fake_factory_exp,
    ).verify(now=now)
    assert res_exp.status == "failed"
    assert res_exp.errorCode == "AWS_CREDENTIALS_EXPIRED"

    # 6. Caller identity account ID mismatch
    sts_mismatch = MagicMock()
    sts_mismatch.get_caller_identity.return_value = {
        "Account": "999999999999",
        "Arn": "arn:aws:sts::999999999999:assumed-role/OtherRole/session",
    }
    mock_sess_mismatch = MagicMock()
    mock_sess_mismatch.get_credentials.return_value = MagicMock(
        access_key="ASIA1", secret_key="SEC1", token="TOK1"
    )
    mock_sess_mismatch.client.return_value = sts_mismatch
    fake_factory_mismatch = MagicMock()
    fake_factory_mismatch.assume_readonly_session.return_value = AssumedSessionContext(
        session=mock_sess_mismatch,
        account_id="123456789012",
        default_region="us-east-1",
        expires_at=now + timedelta(minutes=15),
    )
    res_mismatch = AwsConnectionVerifier(
        settings=_sandbox_settings(),
        session_factory_provider=lambda _cfg: fake_factory_mismatch,
    ).verify(now=now)
    assert res_mismatch.status == "failed"
    assert res_mismatch.errorCode == "AWS_ACCOUNT_MISMATCH"
    assert res_mismatch.accountIdentityMatched is False

    # 7. Unavailable opted-out region & missing IAM permissions during probes
    sts_ok = MagicMock()
    sts_ok.get_caller_identity.return_value = {
        "Account": "123456789012",
        "Arn": "arn:aws:sts::123456789012:assumed-role/FinSightReadOnlyRole/finsight-readonly-scan",
    }
    ec2_ok = MagicMock()
    ec2_ok.describe_regions.return_value = {"Regions": [{"RegionName": "us-east-1"}]}
    ec2_ok.describe_instances.side_effect = ClientError(
        {"Error": {"Code": "UnauthorizedOperation", "Message": "denied"}},
        "DescribeInstances",
    )
    ec2_ok.describe_volumes.return_value = {"Volumes": []}
    rds_ok = MagicMock()
    rds_ok.describe_db_instances.return_value = {"DBInstances": []}
    pricing_denied = MagicMock()
    pricing_denied.get_products.side_effect = ClientError(
        {"Error": {"Code": "AccessDeniedException", "Message": "no pricing"}},
        "GetProducts",
    )
    ce_denied = MagicMock()
    ce_denied.get_cost_and_usage.side_effect = ClientError(
        {"Error": {"Code": "AccessDeniedException", "Message": "no ce"}},
        "GetCostAndUsage",
    )

    def _client_dispatch(svc: str, **_kwargs: Any) -> Any:
        return {
            "sts": sts_ok,
            "ec2": ec2_ok,
            "rds": rds_ok,
            "pricing": pricing_denied,
            "ce": ce_denied,
        }[svc]

    mock_sess_probe = MagicMock()
    mock_sess_probe.get_credentials.return_value = MagicMock(
        access_key="ASIA1", secret_key="SEC1", token="TOK1"
    )
    mock_sess_probe.client.side_effect = _client_dispatch
    fake_factory_probe = MagicMock()
    fake_factory_probe.assume_readonly_session.return_value = AssumedSessionContext(
        session=mock_sess_probe,
        account_id="123456789012",
        default_region="us-east-1",
        expires_at=now + timedelta(minutes=15),
    )
    res_degraded = AwsConnectionVerifier(
        settings=_sandbox_settings(),
        session_factory_provider=lambda _cfg: fake_factory_probe,
    ).verify(
        regions=["us-east-1", "af-south-1"],
        probe_services=True,
        include_cost_explorer=True,
        now=now,
    )
    assert res_degraded.status == "degraded"
    assert res_degraded.availableRegions == ["us-east-1"]
    assert res_degraded.unavailableRegions == ["af-south-1"]
    statuses = {c.name: c.status for c in res_degraded.checks}
    assert statuses["ec2_describe_instances"] == "failed"
    assert statuses["ec2_describe_volumes"] == "passed"
    assert statuses["rds_describe_instances"] == "passed"
    assert statuses["pricing_get_products"] == "failed"
    assert statuses["ce_get_cost_and_usage"] == "failed"


def test_pricing_failure_cost_explorer_failure_and_missing_dates(
    db_session: Session,
) -> None:
    now = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
    fake_pricing_session = MagicMock()
    fake_pricing_client = MagicMock()
    fake_pricing_client.get_paginator.return_value.paginate.side_effect = ClientError(
        {"Error": {"Code": "AccessDeniedException", "Message": "Blocked"}},
        "GetProducts",
    )
    fake_pricing_session.client.return_value = fake_pricing_client
    ctx = AssumedSessionContext(
        session=fake_pricing_session,
        account_id="123456789012",
        default_region="us-east-1",
    )
    pricing_svc = PricingService(db_session, catalog=AwsPricingCatalogClient(ctx))
    assert pricing_svc.resolve_ebs_storage_rate(region="us-east-1", volume_type="gp3", now=now) is None
    # Unmapped opt-in region returns None cleanly without fabricating prices
    assert AwsPricingCatalogClient(ctx).fetch_ebs_storage_rate(region="af-south-1", volume_type="gp3") is None

    # Cost Explorer AccessDenied raises AwsPermissionError cleanly
    ce_client = MagicMock()
    ce_client.get_cost_and_usage.side_effect = ClientError(
        {"Error": {"Code": "AccessDeniedException", "Message": "CE denied"}},
        "GetCostAndUsage",
    )
    ce_session = MagicMock()
    ce_session.client.return_value = ce_client
    ce_ctx = AssumedSessionContext(session=ce_session, account_id="123456789012", default_region="us-east-1")
    with pytest.raises(AwsPermissionError):
        CostExplorerClient(ce_ctx).fetch_daily_service_costs(
            start_inclusive=date(2026, 12, 20),
            end_exclusive=date(2026, 12, 27),
        )

    # Missing calendar dates preserved as None (never coerced to $0.00)
    svc = CostIntelligenceService(settings=_sandbox_settings())
    _, daily, total = svc._aggregate_results(
        [
            {
                "TimePeriod": {"Start": "2026-12-20", "End": "2026-12-21"},
                "Groups": [
                    {
                        "Keys": ["Amazon Elastic Compute Cloud - Compute"],
                        "Metrics": {"UnblendedCost": {"Amount": "12.50", "Unit": "USD"}},
                    }
                ],
            }
        ],
        start_inclusive=date(2026, 12, 20),
        days=3,
        preserve_missing_dates=True,
    )
    assert total == Decimal("12.50")
    usd_by_date = {pt.date: pt.usd for pt in daily if pt.service == "EC2"}
    assert usd_by_date["2026-12-20"] == 12.50
    missing_entries = [pt for pt in daily if pt.date in {"2026-12-21", "2026-12-22"}]
    assert all(pt.usd is None for pt in missing_entries)


def test_cloudwatch_throttling_and_missing_telemetry_do_not_coerce_to_zero(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = AssumedSessionContext(
        session=MagicMock(),
        account_id="123456789012",
        default_region="us-east-1",
    )
    collector = AwsResourceCollector(ctx)
    now = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
    from app.rules.base import Ec2InstanceResource, ScanInventory

    inv = ScanInventory(
        account_id="123456789012",
        regions=["us-east-1"],
        scan_now=now,
        ec2_instances=[
            Ec2InstanceResource("i-throttled", "us-east-1", "m6i.large", "running", now - timedelta(days=30), "Linux/UNIX", None, None, (), {}),
            Ec2InstanceResource("i-empty-cw", "us-east-1", "m6i.large", "running", now - timedelta(days=30), "Linux/UNIX", None, None, (), {}),
        ],
    )

    def _fake_cw(cw: Any, **kwargs: Any) -> list[dict[str, Any]]:
        dims = kwargs["dimensions"]
        inst_id = dims[0]["Value"]
        if inst_id == "i-throttled":
            raise AwsClientError("CloudWatch Throttling", code="AWS_THROTTLING")
        return []

    monkeypatch.setattr(collector, "_get_cw_datapoints", _fake_cw)
    collector._collect_region_metrics("us-east-1", inv, lookback_days=14)

    assert len(inv.metric_errors) == 1
    assert "i-throttled" in inv.metric_errors[0]
    empty_metrics = inv.ec2_metrics[("us-east-1", "i-empty-cw")]
    assert empty_metrics.avg_cpu_percent is None
    assert empty_metrics.p95_cpu_percent is None
    assert empty_metrics.observed_cpu_buckets == 0


def test_end_to_end_pipeline_acceptance_and_gemini_unavailable_fallback(
    client: TestClient,
    db_session: Session,
) -> None:
    seed_development_user_and_rules(db_session)
    _login(client)

    def _deterministic_pricing_hook(
        db: Session, candidates: list[CandidateFinding], scan_now: datetime
    ) -> list[CandidateFinding]:
        pricing_svc = PricingService(db)
        fake_eip = MagicMock(
            price_usd=Decimal("0.005"),
            price_source="AWS Price List Query API (AmazonVPC Public IPv4, us-east-1)",
            retrieved_at=scan_now,
        )
        pricing_svc.resolve_eip_idle_rate = MagicMock(return_value=fake_eip)  # type: ignore[method-assign]
        return apply_deterministic_pricing(db, candidates, scan_now, pricing_service=pricing_svc)

    with mock_aws():
        base_ec2 = boto3.client("ec2", region_name="us-east-1")
        alloc = base_ec2.allocate_address(Domain="vpc")
        alloc_id = alloc["AllocationId"]

        orchestrator = ScanOrchestrator(
            settings=_sandbox_settings(),
            pricing_hook=_deterministic_pricing_hook,
        )
        ai_disabled = AiService(settings=_sandbox_settings(AI_PROVIDER="none", AI_API_KEY=""))
        client.app.dependency_overrides[get_scan_orchestrator] = lambda: orchestrator  # type: ignore[union-attr]
        client.app.dependency_overrides[get_ai_service] = lambda: ai_disabled  # type: ignore[union-attr]
        try:
            # Scan -> Discovery -> Rules -> Deterministic Pricing -> DB persistence
            scan_res = client.post("/api/scans", json={"regions": ["us-east-1"]})
            assert scan_res.status_code == 202, scan_res.text
            scan_id = scan_res.json()["id"]

            scan_status = client.get(f"/api/scans/{scan_id}").json()
            assert scan_status["status"] == "completed"
            assert scan_status["findingsCount"] == 1
            assert scan_status["totalMonthlySavingsUsd"] == 3.65

            # Findings API
            findings_body = client.get("/api/findings").json()
            assert findings_body["total"] == 1
            f_item = findings_body["items"][0]
            assert f_item["resourceId"] == alloc_id
            assert f_item["savings"]["monthlyUsd"] == 3.65
            assert "$0.0050/hr" in f_item["savings"]["formula"]
            assert isinstance(SavingsData, type)

            # Overview API
            ov = client.get("/api/overview").json()
            assert ov["potentialMonthlySavings"] == 3.65
            assert ov["openFindingsCount"] == 1

            # Evidence Assistant works cleanly even when Gemini is unavailable/disabled
            asst_res = client.post(
                "/api/ai/assistant",
                json={
                    "question": "Why is this Elastic IP flagged and what are the potential savings?",
                    "context": {"findingId": f_item["id"]},
                },
            )
            assert asst_res.status_code == 200, asst_res.text
            asst_body = asst_res.json()
            assert len(asst_body["evidence"]) >= 1
            assert "super-secret-external-id-value" not in json.dumps(asst_body)
        finally:
            client.app.dependency_overrides.clear()  # type: ignore[union-attr]


def test_phase5a1_verifier_hardening_and_redaction(
    client: TestClient,
    db_session: Session,
) -> None:
    from botocore.exceptions import EndpointConnectionError

    from app.core.logging import redact_value

    # 1. Production fails closed when AWS_EXTERNAL_ID is missing or too short
    res_missing = AwsConnectionVerifier(
        settings=_sandbox_settings(APP_ENV="production", AWS_EXTERNAL_ID="")
    ).verify()
    assert res_missing.status == "failed"
    assert res_missing.errorCode == "AWS_EXTERNAL_ID_MISSING"

    res_short = AwsConnectionVerifier(
        settings=_sandbox_settings(APP_ENV="production", AWS_EXTERNAL_ID="short")
    ).verify()
    assert res_short.status == "failed"
    assert res_short.errorCode == "AWS_EXTERNAL_ID_TOO_SHORT"

    # 2. Empty Account returned by sts:GetCallerIdentity fails closed
    now = datetime(2026, 12, 27, 16, 0, tzinfo=timezone.utc)
    sts_empty = MagicMock()
    sts_empty.get_caller_identity.return_value = {"Account": "", "Arn": ""}
    sess_empty = MagicMock()
    sess_empty.get_credentials.return_value.get_frozen_credentials.return_value = MagicMock(
        access_key="ASIA1", secret_key="SEC1", token="TOK1"
    )
    sess_empty.client.return_value = sts_empty
    fac_empty = MagicMock()
    fac_empty.assume_readonly_session.return_value = AssumedSessionContext(
        session=sess_empty,
        account_id="123456789012",
        default_region="us-east-1",
        expires_at=now + timedelta(minutes=15),
    )
    res_empty = AwsConnectionVerifier(
        settings=_sandbox_settings(),
        session_factory_provider=lambda _cfg: fac_empty,
    ).verify(now=now)
    assert res_empty.status == "failed"
    assert res_empty.errorCode == "AWS_INVALID_STS_RESPONSE"

    # 3. Network failure on sts:GetCallerIdentity returns clean AWS_STS_UNREACHABLE
    sts_net = MagicMock()
    sts_net.get_caller_identity.side_effect = EndpointConnectionError(
        endpoint_url="https://sts.us-east-1.amazonaws.com"
    )
    sess_net = MagicMock()
    sess_net.get_credentials.return_value.get_frozen_credentials.return_value = MagicMock(
        access_key="ASIA1", secret_key="SEC1", token="TOK1"
    )
    sess_net.client.return_value = sts_net
    fac_net = MagicMock()
    fac_net.assume_readonly_session.return_value = AssumedSessionContext(
        session=sess_net,
        account_id="123456789012",
        default_region="us-east-1",
        expires_at=now + timedelta(minutes=15),
    )
    res_net = AwsConnectionVerifier(
        settings=_sandbox_settings(),
        session_factory_provider=lambda _cfg: fac_net,
    ).verify(now=now)
    assert res_net.status == "failed"
    assert res_net.errorCode == "AWS_STS_UNREACHABLE"

    # 4. Empty DescribeRegions list degrades with warning instead of assuming all enabled
    sts_ok = MagicMock()
    sts_ok.get_caller_identity.return_value = {
        "Account": "123456789012",
        "Arn": "arn:aws:sts::123456789012:assumed-role/FinSightReadOnlyRole/finsight-readonly-scan",
    }
    ec2_empty = MagicMock()
    ec2_empty.describe_regions.return_value = {"Regions": []}
    sess_reg = MagicMock()
    sess_reg.get_credentials.return_value.get_frozen_credentials.return_value = MagicMock(
        access_key="ASIA1", secret_key="SEC1", token="TOK1"
    )
    sess_reg.client.side_effect = lambda svc, **_kw: sts_ok if svc == "sts" else ec2_empty
    fac_reg = MagicMock()
    fac_reg.assume_readonly_session.return_value = AssumedSessionContext(
        session=sess_reg,
        account_id="123456789012",
        default_region="us-east-1",
        expires_at=now + timedelta(minutes=15),
    )
    res_reg = AwsConnectionVerifier(
        settings=_sandbox_settings(),
        session_factory_provider=lambda _cfg: fac_reg,
    ).verify(regions=["us-east-1"], now=now)
    assert res_reg.status == "degraded"
    assert res_reg.availableRegions == []
    assert res_reg.unavailableRegions == ["us-east-1"]

    # 5. Request validation rejects >32 regions with 422
    seed_development_user_and_rules(db_session)
    _login(client)
    too_many = client.post("/api/aws/verify", json={"regions": [f"us-east-{i}" for i in range(33)]})
    assert too_many.status_code == 422
    assert too_many.json()["code"] == "VALIDATION_ERROR"

    # 6. Log redaction strips camelCase credential keys and inline AKIA/ASIA access keys
    redacted = redact_value(
        "context",
        {
            "externalId": "secret-ext-id",
            "accessKeyId": "AKIATEST1234567890AB",
            "secretAccessKey": "super-secret",
            "sessionToken": "tok-123",
            "note": "key ASIAIOSFODNN7EXAMPLE in arn:aws:iam::123456789012:role/Test",
        },
    )
    assert redacted["externalId"] == "[REDACTED]"
    assert redacted["accessKeyId"] == "[REDACTED]"
    assert redacted["secretAccessKey"] == "[REDACTED]"
    assert redacted["sessionToken"] == "[REDACTED]"
    assert "ASIAIOSFODNN7EXAMPLE" not in redacted["note"]
    assert "123456789012" not in redacted["note"]


def test_aws_accounts_does_not_claim_connected_from_historical_scans(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.models.tables import Scan

    user, _ = seed_development_user_and_rules(db_session)
    db_session.add(
        Scan(
            user_id=user.id,
            account_id="123456789012",
            status="completed",
            triggered_by="Test",
            regions=["us-east-1"],
            resources_scanned=1,
            findings_count=0,
            total_monthly_savings_usd=Decimal("0.00"),
        )
    )
    db_session.commit()

    monkeypatch.setenv("AWS_ROLE_ARN", "")
    from app.core.config import get_settings

    get_settings.cache_clear()
    try:
        _login(client)
        res = client.get("/api/aws/accounts")
        assert res.status_code == 200, res.text
        accounts = res.json()
        assert len(accounts) == 1
        assert accounts[0]["status"] == "sandbox-role"
        assert accounts[0]["name"] == "aws-sandbox-unconfigured"
    finally:
        get_settings.cache_clear()


