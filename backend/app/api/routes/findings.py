from typing import Annotated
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


@router.get("")
def list_findings(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    account_id: Annotated[str | None, Query(alias="accountId")] = None,
    search: str | None = Query(default=None, max_length=200),
    severity: Severity | None = Query(default=None),
    finding_status: FindingStatus | None = Query(default=None, alias="status"),
    service: AwsService | None = Query(default=None),
    region: str | None = Query(default=None),
    rule_id: Annotated[RuleId | None, Query(alias="ruleId")] = None,
    sort_field: Annotated[FindingSortField, Query(alias="sortField")] = "savings",
    sort_dir: Annotated[SortDirection, Query(alias="sortDir")] = "desc",
    page: int = Query(default=1, ge=1),
    page_size: Annotated[int, Query(alias="pageSize", ge=1, le=200)] = 25,
) -> Paged[Finding]:
    return ScanRepository(db).list_findings(
        user_id=current_user.id,
        account_id=account_id,
        search=search,
        severity=severity,
        status=finding_status,
        service=service,
        region=region,
        rule_id=rule_id,
        sort_field=sort_field,
        sort_dir=sort_dir,
        page=page,
        page_size=page_size,
    )


@router.get("/summary")
def summarize_findings(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    account_id: Annotated[str | None, Query(alias="accountId")] = None,
    search: str | None = Query(default=None, max_length=200),
    severity: Severity | None = Query(default=None),
    finding_status: FindingStatus | None = Query(default=None, alias="status"),
    service: AwsService | None = Query(default=None),
    region: str | None = Query(default=None),
    rule_id: Annotated[RuleId | None, Query(alias="ruleId")] = None,
) -> FindingsSummary:
    return ScanRepository(db).summarize_findings(
        user_id=current_user.id,
        account_id=account_id,
        search=search,
        severity=severity,
        status=finding_status,
        service=service,
        region=region,
        rule_id=rule_id,
    )


@router.get("/{finding_id}")
def get_finding(
    finding_id: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> Finding:
    finding_uuid = _parse_uuid(finding_id, "findingId")
    finding = ScanRepository(db).get_finding(user_id=current_user.id, finding_id=finding_uuid)
    if finding is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Finding not found.",
        )
    return finding_to_schema(finding)


@router.patch("/{finding_id}/status")
def update_finding_status(
    finding_id: str,
    payload: UpdateFindingStatusRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> Finding:
    finding_uuid = _parse_uuid(finding_id, "findingId")
    return _orchestrator.update_finding_status(
        db=db,
        user=current_user,
        finding_id=finding_uuid,
        new_status=payload.status,
    )
