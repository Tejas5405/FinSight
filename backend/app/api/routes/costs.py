from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.aws.client import AwsClientError
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.tables import User
from app.schemas.finsight import CostChange, CostSummary
from app.services.cost_service import CostIntelligenceService

router = APIRouter(prefix="/api/costs", tags=["costs"])

_cost_service = CostIntelligenceService()


def get_cost_service() -> CostIntelligenceService:
    return _cost_service


@router.get("", response_model=CostSummary)
def get_costs(
    cost_range: Literal["7d", "30d", "90d"] = Query(default="30d", alias="range"),
    accountId: str | None = Query(default=None),
    refresh: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: CostIntelligenceService = Depends(get_cost_service),
) -> CostSummary:
    try:
        return service.get_cost_summary(
            db=db,
            user=current_user,
            range_key=cost_range,
            account_id=accountId,
            refresh=refresh,
        )
    except AwsClientError as exc:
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
    try:
        return service.get_cost_changes(
            db=db,
            user=current_user,
            range_key=cost_range,
            account_id=accountId,
            refresh=refresh,
        )
    except AwsClientError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
