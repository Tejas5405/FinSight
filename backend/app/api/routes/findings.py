import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.tables import User
from app.repositories.scan_repository import ScanRepository, finding_to_schema
from app.schemas.common import Paged
from app.schemas.finsight import (
    AwsService,
    Finding,
    FindingSortField,
    FindingStatus,
    FindingsSummary,
    RuleId,
    Severity,
    SortDirection,
    UpdateFindingStatusRequest,
)
from app.services.scan_service import ScanOrchestrator

router = APIRouter(prefix="/api/findings", tags=["findings"])
_orchestrator = ScanOrchestrator()


def _parse_uuid(value: str, label: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {label} UUID format.",
        ) from exc


@router.get("", response_model=Paged[Finding])
def list_findings(
    accountId: str | None = Query(default=None),
    search: str | None = Query(default=None),
    severity: Severity | None = Query(default=None),
    finding_status: FindingStatus | None = Query(default=None, alias="status"),
    service: AwsService | None = Query(default=None),
    region: str | None = Query(default=None),
    ruleId: RuleId | None = Query(default=None),
    sortField: FindingSortField = Query(default="savings"),
    sortDir: SortDirection = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=25, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Paged[Finding]:
    return ScanRepository(db).list_findings(
        user_id=current_user.id,
        account_id=accountId,
        search=search,
        severity=severity,
        status=finding_status,
        service=service,
        region=region,
        rule_id=ruleId,
        sort_field=sortField,
        sort_dir=sortDir,
        page=page,
        page_size=pageSize,
    )


@router.get("/summary", response_model=FindingsSummary)
def summarize_findings(
    accountId: str | None = Query(default=None),
    search: str | None = Query(default=None),
    severity: Severity | None = Query(default=None),
    finding_status: FindingStatus | None = Query(default=None, alias="status"),
    service: AwsService | None = Query(default=None),
    region: str | None = Query(default=None),
    ruleId: RuleId | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FindingsSummary:
    return ScanRepository(db).summarize_findings(
        user_id=current_user.id,
        account_id=accountId,
        search=search,
        severity=severity,
        status=finding_status,
        service=service,
        region=region,
        rule_id=ruleId,
    )


@router.get("/{finding_id}", response_model=Finding)
def get_finding(
    finding_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Finding:
    finding_uuid = _parse_uuid(finding_id, "findingId")
    finding = ScanRepository(db).get_finding(user_id=current_user.id, finding_id=finding_uuid)
    if finding is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Finding not found.",
        )
    return finding_to_schema(finding)


@router.patch("/{finding_id}/status", response_model=Finding)
def update_finding_status(
    finding_id: str,
    payload: UpdateFindingStatusRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Finding:
    finding_uuid = _parse_uuid(finding_id, "findingId")
    return _orchestrator.update_finding_status(
        db=db,
        user=current_user,
        finding_id=finding_uuid,
        new_status=payload.status,
    )
