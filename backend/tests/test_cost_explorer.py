from datetime import datetime, timedelta, timezone
from typing import Any

import boto3
from botocore.stub import Stubber
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.routes.costs import get_cost_service
from app.aws.client import AssumedSessionContext, ReadOnlyAwsSessionFactory
from app.core.config import Settings
from app.core.seed import DEFAULT_DEV_USER_EMAIL, seed_development_user_and_rules
from app.core.security import hash_password
from app.models.tables import CostSnapshot
from app.repositories.user_repository import UserRepository
from app.services.cost_service import CostIntelligenceService

FIXED_NOW = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)


def _login(client: TestClient, email: str, password: str) -> None:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text


def test_cost_explorer_null_preservation_pagination_cache_and_changes(
    client: TestClient,
    db_session: Session,
) -> None:
    seed_development_user_and_rules(db_session)
    user2 = UserRepository(db_session).create_user(
        email="cost-tenant2@finsight.dev",
        hashed_password=hash_password("Tenant2Pass!2026"),
        full_name="Tenant Two",
    )

    session = boto3.Session(
        aws_access_key_id="test",
        aws_secret_access_key="test",
        region_name="us-east-1",
    )
    ce_client = session.client("ce", region_name="us-east-1")

    class _FixedSession(boto3.Session):
        def client(self, service_name: str, **kwargs: Any):  # type: ignore[override]
            if service_name == "ce":
                return ce_client
            return super().client(service_name, **kwargs)

    class _FakeFactory(ReadOnlyAwsSessionFactory):
        def assume_readonly_session(self, *, region_name: str | None = None) -> AssumedSessionContext:
            return AssumedSessionContext(
                session=_FixedSession(aws_access_key_id="test", aws_secret_access_key="test"),
                account_id="123456789012",
                default_region="us-east-1",
            )

    service = CostIntelligenceService(
        settings=Settings(APP_ENV="test", DATABASE_URL="sqlite://", AWS_ROLE_ARN="arn:aws:iam::123456789012:role/FinSightRO"),
        session_factory_provider=lambda cfg: _FakeFactory(cfg),
    )
    client.app.dependency_overrides[get_cost_service] = lambda: service  # type: ignore[union-attr]

    try:
        _login(client, DEFAULT_DEV_USER_EMAIL, "FinSightDev!2026")

        with Stubber(ce_client) as stub:
            # Current 7d period (paginated across 2 pages; note 2026-12-26 omitted -> must become null, 2026-12-25 is explicit $0.00 -> stays 0.0!)
            stub.add_response(
                "get_cost_and_usage",
                {
                    "ResultsByTime": [
                        {
                            "TimePeriod": {"Start": "2026-12-20", "End": "2026-12-21"},
                            "Groups": [
                                {"Keys": ["Amazon Elastic Compute Cloud - Compute"], "Metrics": {"UnblendedCost": {"Amount": "120.50", "Unit": "USD"}}},
                                {"Keys": ["Amazon Simple Storage Service"], "Metrics": {"UnblendedCost": {"Amount": "15.00", "Unit": "USD"}}},
                            ],
                        },
                        {
                            "TimePeriod": {"Start": "2026-12-25", "End": "2026-12-26"},
                            "Groups": [
                                {"Keys": ["Amazon Elastic Compute Cloud - Compute"], "Metrics": {"UnblendedCost": {"Amount": "0.00", "Unit": "USD"}}},
                            ],
                        },
                    ],
                    "NextPageToken": "ce-page-2",
                },
            )
            stub.add_response(
                "get_cost_and_usage",
                {
                    "ResultsByTime": [
                        {
                            "TimePeriod": {"Start": "2026-12-21", "End": "2026-12-22"},
                            "Groups": [
                                {"Keys": ["Amazon Relational Database Service"], "Metrics": {"UnblendedCost": {"Amount": "80.00", "Unit": "USD"}}},
                            ],
                        }
                    ]
                },
            )
            # Previous 7d period
            stub.add_response(
                "get_cost_and_usage",
                {
                    "ResultsByTime": [
                        {
                            "TimePeriod": {"Start": "2026-12-13", "End": "2026-12-14"},
                            "Groups": [
                                {"Keys": ["Amazon Elastic Compute Cloud - Compute"], "Metrics": {"UnblendedCost": {"Amount": "100.00", "Unit": "USD"}}},
                                {"Keys": ["Amazon Relational Database Service"], "Metrics": {"UnblendedCost": {"Amount": "90.00", "Unit": "USD"}}},
                            ],
                        }
                    ]
                },
            )
            # Monthly trend call
            stub.add_response(
                "get_cost_and_usage",
                {
                    "ResultsByTime": [
                        {"TimePeriod": {"Start": "2026-12-01", "End": "2026-12-27"}, "Total": {"UnblendedCost": {"Amount": "215.50", "Unit": "USD"}}},
                    ]
                },
            )

            # Call via service directly first with fixed date so exact calendar assertions hold
            from app.repositories.user_repository import UserRepository as UR

            u1 = UR(db_session).get_by_email(DEFAULT_DEV_USER_EMAIL)
            assert u1 is not None
            summary = service.get_cost_summary(
                db=db_session,
                user=u1,
                range_key="7d",
                now=FIXED_NOW,
            )

            assert summary.isMockData is False
            assert summary.totalUsd == 215.50
            assert summary.previous is not None
            assert summary.previous.totalUsd == 190.00

            # Strict no-attribution rule: topResources must remain []
            for svc in summary.byService:
                assert svc.topResources == []

            # Missing calendar dates preserved as None (never coerced to 0), explicit 0.00 kept as 0.0
            by_date = {d.date: d.usd for d in summary.daily if d.service in {"Unavailable", "EC2"}}
            assert by_date["2026-12-26"] is None
            assert by_date["2026-12-25"] == 0.0

            # Cache hit within 24h TTL does NOT touch CE Stubber
            cached_summary = service.get_cost_summary(
                db=db_session,
                user=u1,
                range_key="7d",
                now=datetime(2026, 12, 26, 14, 0, 0, tzinfo=timezone.utc),
            )
            assert cached_summary.totalUsd == 215.50

        # Refresh snapshot freshness to current clock so HTTP GET hits DB cache within 24h TTL
        snap = db_session.query(CostSnapshot).one()
        snap.data_fresh_at = datetime.now(timezone.utc)
        db_session.commit()

        # Subsequent HTTP GET /api/costs?range=7d & /api/costs/changes hit DB cache cleanly (no CE call)
        res_costs = client.get("/api/costs?range=7d")
        assert res_costs.status_code == 200, res_costs.text
        assert res_costs.json()["totalUsd"] == 215.50

        res_changes = client.get("/api/costs/changes?range=7d")
        assert res_changes.status_code == 200
        changes = res_changes.json()
        deltas = {c["service"]: c["deltaUsd"] for c in changes}
        assert deltas["EC2"] == 20.50
        assert deltas["S3"] == 15.00
        assert deltas["RDS"] == -10.00

        # Cache row exists for user 1 only
        assert db_session.query(CostSnapshot).count() == 1

        # ?refresh=true after cooldown hits CE; simulate AccessDenied error -> 502 cleanly
        from app.services.cost_service import COST_REFRESH_COOLDOWN

        snap = db_session.query(CostSnapshot).one()
        snap.data_fresh_at = datetime.now(timezone.utc) - COST_REFRESH_COOLDOWN - timedelta(minutes=1)
        db_session.commit()
        with Stubber(ce_client) as stub:
            stub.add_client_error(
                "get_cost_and_usage",
                service_error_code="AccessDeniedException",
                service_message="Not authorized for ce:GetCostAndUsage",
            )
            err_res = client.get("/api/costs?range=7d&refresh=true")
            assert err_res.status_code == 502
            assert err_res.json()["code"] == "UPSTREAM_ERROR"

        # Tenant isolation: User 2 cannot read User 1's cached CostSnapshot -> hits CE (empty stub fails)
        client.post("/api/auth/logout")
        _login(client, user2.email, "Tenant2Pass!2026")
        with Stubber(ce_client) as stub:
            # Empty period test for user 2
            stub.add_response("get_cost_and_usage", {"ResultsByTime": []})
            stub.add_response("get_cost_and_usage", {"ResultsByTime": []})
            stub.add_response("get_cost_and_usage", {"ResultsByTime": []})
            res_u2 = client.get("/api/costs?range=7d")
            assert res_u2.status_code == 200
            u2_body = res_u2.json()
            assert u2_body["totalUsd"] == 0.0
            assert all(item["usd"] is None for item in u2_body["daily"])

        # Arbitrary accountId parameter does not miss canonical sandbox cache
        res_u2_cached = client.get("/api/costs?range=7d&accountId=arbitrary-other")
        assert res_u2_cached.status_code == 200

        # Exact calendar month stepping across year boundary (March 2026 -> Oct 2025 for 6 months)
        from datetime import date
        from app.services.cost_service import CostExplorerClient

        ce_client_direct = CostExplorerClient(
            AssumedSessionContext(
                session=_FixedSession(aws_access_key_id="test", aws_secret_access_key="test"),
                account_id="123456789012",
                default_region="us-east-1",
            )
        )
        with Stubber(ce_client) as stub:
            stub.add_response(
                "get_cost_and_usage",
                {
                    "ResultsByTime": [
                        {
                            "TimePeriod": {"Start": "2025-10-01", "End": "2025-11-01"},
                            "Total": {"UnblendedCost": {"Amount": "500.00", "Unit": "USD"}},
                        }
                    ]
                },
                expected_params={
                    "TimePeriod": {"Start": "2025-10-01", "End": "2026-03-15"},
                    "Granularity": "MONTHLY",
                    "Metrics": ["UnblendedCost"],
                },
            )
            pts = ce_client_direct.fetch_monthly_trend(end_exclusive=date(2026, 3, 15), months=6)
            assert len(pts) == 1 and pts[0].month == "2025-10"
    finally:
        client.app.dependency_overrides.clear()  # type: ignore[union-attr]
