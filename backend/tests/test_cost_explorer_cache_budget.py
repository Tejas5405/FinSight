"""Prove Cost Explorer is not called on repeated cost page loads (AWS $0.01/request)."""

from datetime import datetime, timedelta, timezone
from typing import Any

import boto3
from botocore.stub import Stubber
from sqlalchemy.orm import Session

from app.aws.client import AssumedSessionContext, ReadOnlyAwsSessionFactory
from app.core.config import Settings
from app.core.seed import DEFAULT_DEV_USER_EMAIL, seed_development_user_and_rules
from app.repositories.user_repository import UserRepository
from app.services.cost_service import (
    COST_CACHE_TTL,
    COST_REFRESH_COOLDOWN,
    CostIntelligenceService,
)

FIXED_NOW = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)


def _empty_daily_response() -> dict[str, Any]:
    return {"ResultsByTime": []}


def test_repeated_cost_page_loads_do_not_call_cost_explorer(db_session: Session) -> None:
    seed_development_user_and_rules(db_session)
    user = UserRepository(db_session).get_by_email(DEFAULT_DEV_USER_EMAIL)
    assert user is not None

    session = boto3.Session(
        aws_access_key_id="test",
        aws_secret_access_key="test",
        region_name="us-east-1",
    )
    ce_client = session.client("ce", region_name="us-east-1")
    ce_calls = {"count": 0}
    real_get = ce_client.get_cost_and_usage

    def counting_get_cost_and_usage(**kwargs: Any) -> Any:
        ce_calls["count"] += 1
        return real_get(**kwargs)

    ce_client.get_cost_and_usage = counting_get_cost_and_usage  # type: ignore[method-assign]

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
        settings=Settings(
            APP_ENV="test",
            DATABASE_URL="sqlite://",
            AWS_ROLE_ARN="arn:aws:iam::123456789012:role/FinSightRO",
        ),
        session_factory_provider=lambda cfg: _FakeFactory(cfg),
    )

    with Stubber(ce_client) as stub:
        # One cache fill: current period + previous period + monthly trend.
        stub.add_response("get_cost_and_usage", _empty_daily_response())
        stub.add_response("get_cost_and_usage", _empty_daily_response())
        stub.add_response("get_cost_and_usage", _empty_daily_response())

        first = service.get_cost_summary(
            db=db_session,
            user=user,
            range_key="30d",
            now=FIXED_NOW,
        )
        assert first.totalUsd == 0.0
        assert ce_calls["count"] == 3

        # Simulate five Costs page loads within the 24h cache window (no refresh).
        for hours in (1, 3, 6, 12, 23):
            cached = service.get_cost_summary(
                db=db_session,
                user=user,
                range_key="30d",
                refresh=False,
                now=FIXED_NOW + timedelta(hours=hours),
            )
            assert cached.totalUsd == 0.0

        assert ce_calls["count"] == 3, "repeated page loads must not call Cost Explorer again"
        assert COST_CACHE_TTL >= timedelta(hours=24)

        # Manual refresh inside cooldown also must not call CE.
        cooled = service.get_cost_summary(
            db=db_session,
            user=user,
            range_key="30d",
            refresh=True,
            now=FIXED_NOW + timedelta(hours=1),
        )
        assert cooled.totalUsd == 0.0
        assert ce_calls["count"] == 3
        assert COST_REFRESH_COOLDOWN >= timedelta(hours=1)

        # After cooldown, refresh is allowed (stub one more CE round).
        stub.add_response("get_cost_and_usage", _empty_daily_response())
        stub.add_response("get_cost_and_usage", _empty_daily_response())
        stub.add_response("get_cost_and_usage", _empty_daily_response())
        refreshed = service.get_cost_summary(
            db=db_session,
            user=user,
            range_key="30d",
            refresh=True,
            now=FIXED_NOW + COST_REFRESH_COOLDOWN + timedelta(minutes=1),
        )
        assert refreshed.totalUsd == 0.0
        assert ce_calls["count"] == 6


def test_normalize_neon_url_adds_sslmode() -> None:
    from app.core.database import normalize_database_url

    out = normalize_database_url(
        "postgresql://user:pass@ep-cool-pooler.us-east-1.aws.neon.tech/neondb"
    )
    assert out.startswith("postgresql+psycopg://")
    assert "sslmode=require" in out
    assert "neon.tech" in out
