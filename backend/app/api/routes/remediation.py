from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.tables import User
from app.schemas.finsight import RemediationPlan, ReviewRemediationRequest
from app.services.remediation_service import RemediationService

router = APIRouter(prefix="/api/remediation", tags=["remediation"])

_remediation_service = RemediationService()


def get_remediation_service() -> RemediationService:
    return _remediation_service


@router.get("", response_model=list[RemediationPlan])
def list_remediations(
    accountId: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: RemediationService = Depends(get_remediation_service),
) -> list[RemediationPlan]:
    return service.list_plans(db=db, user=current_user, account_id=accountId)


@router.get("/{finding_id}", response_model=RemediationPlan)
def get_remediation(
    finding_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: RemediationService = Depends(get_remediation_service),
) -> RemediationPlan:
    return service.get_plan(db=db, user=current_user, finding_id=finding_id)


@router.patch("/{finding_id}/review", response_model=RemediationPlan)
def review_remediation(
    finding_id: str,
    payload: ReviewRemediationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    service: RemediationService = Depends(get_remediation_service),
) -> RemediationPlan:
    return service.review_plan(
        db=db,
        user=current_user,
        finding_id=finding_id,
        decision=payload.decision,
    )
