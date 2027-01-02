from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.aws.client import AwsClientError
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.core.usage_caps import consume_user_quota
from app.models.tables import User
from app.schemas.finsight import CostChange, CostSummary, PeriodTotals
from app.services.cost_service import CostIntelligenceService
from app.services.scan_service import ScanOrchestrator

router = APIRouter(prefix="/api/costs", tags=["costs"])

_cost_service = CostIntelligenceService()
_RANGE_DAYS = {"7d": 7, "30d": 30, "90d": 90}


def get_cost_service() -> CostIntelligenceService:
    return _cost_service


def _empty_cost_summary(range_key: Literal["7d", "30d", "90d"]) -> CostSummary:
    """Placeholder summary when the backend has no base AWS credentials yet."""
    days = _RANGE_DAYS[range_key]
    end = datetime.now(timezone.utc).date()
    start = end - timedelta(days=days - 1)
    account = ScanOrchestrator().resolve_sandbox_account_id()
    empty_period = PeriodTotals(
        periodStart=start.isoformat(),
        periodEnd=end.isoformat(),
        totalUsd=0.0,
        byService=[],
    )
    return CostSummary(
        periodStart=empty_period.periodStart,
        periodEnd=empty_period.periodEnd,
        totalUsd=0.0,
        byService=[],
        accountId=account,
        range=range_key,
        daily=[],
        previous=empty_period,
        dataFreshAt=datetime.now(timezone.utc),
        monthlyTrend=[],
        isMockData=False,
    )


@router.get("", response_model=CostSummary)
def get_costs(
    cost_range: Literal["7d", "30d", "90d"] = Query(default="30d", alias="range"),
    accountId: str | None = Query(default=None),
    refresh: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: CostIntelligenceService = Depends(get_cost_service),
) -> CostSummary:
    if refresh:
        settings = get_settings()
        consume_user_quota(
            user_id=str(current_user.id),
            bucket="cost_refresh",
            per_minute=settings.cost_refresh_per_minute_cap,
            daily=settings.cost_refresh_daily_cap,
            minute_message="AWS refresh rate limit exceeded. Retry in a minute.",
            daily_message="Daily AWS refresh cap reached. Try again tomorrow.",
        )
    try:
        return service.get_cost_summary(
            db=db,
            user=current_user,
            range_key=cost_range,
            account_id=accountId,
            refresh=refresh,
        )
    except AwsClientError as exc:
        if exc.code in {"AWS_NO_SOURCE_CREDENTIALS", "AWS_ROLE_NOT_CONFIGURED"}:
            return _empty_cost_summary(cost_range)
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/changes", response_model=list[CostChange])
def get_cost_changes(
    cost_range: Literal["7d", "30d", "90d"] = Query(default="30d", alias="range"),
    accountId: str | None = Query(default=None),
    refresh: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: CostIntelligenceService = Depends(get_cost_service),
) -> list[CostChange]:
    if refresh:
        settings = get_settings()
        consume_user_quota(
            user_id=str(current_user.id),
            bucket="cost_refresh",
            per_minute=settings.cost_refresh_per_minute_cap,
            daily=settings.cost_refresh_daily_cap,
            minute_message="AWS refresh rate limit exceeded. Retry in a minute.",
            daily_message="Daily AWS refresh cap reached. Try again tomorrow.",
        )
    try:
        return service.get_cost_changes(
            db=db,
            user=current_user,
            range_key=cost_range,
            account_id=accountId,
            refresh=refresh,
        )
    except AwsClientError as exc:
        if exc.code in {"AWS_NO_SOURCE_CREDENTIALS", "AWS_ROLE_NOT_CONFIGURED"}:
            return []
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
