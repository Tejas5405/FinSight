import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.tables import User
from app.repositories.scan_repository import ScanRepository, scan_to_schema
from app.schemas.finsight import Scan, ScanComparison, StartScanRequest
from app.services.scan_service import ScanOrchestrator

router = APIRouter(prefix="/api/scans", tags=["scans"])

_orchestrator = ScanOrchestrator()


def get_scan_orchestrator() -> ScanOrchestrator:
    return _orchestrator


def _parse_uuid(value: str, label: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {label} UUID format.",
        ) from exc


@router.get("", response_model=list[Scan])
def list_scans(
    accountId: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=100, ge=1, le=100, alias="pageSize"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Scan]:
    rows = ScanRepository(db).list_scans(
        user_id=current_user.id,
        account_id=accountId,
        page=page,
        page_size=page_size,
    )
    return [scan_to_schema(row) for row in rows]


@router.post("", response_model=Scan, status_code=status.HTTP_202_ACCEPTED)
def start_scan(
    background_tasks: BackgroundTasks,
    payload: StartScanRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    orchestrator: ScanOrchestrator = Depends(get_scan_orchestrator),
) -> Scan:
    req = payload or StartScanRequest()
    return orchestrator.enqueue_scan(
        db=db,
        background_tasks=background_tasks,
        user=current_user,
        account_id=req.accountId,
        regions=req.regions,
    )


@router.get("/compare", response_model=ScanComparison)
def compare_scans(
    a: str = Query(..., description="Base scan ID"),
    b: str = Query(..., description="Target scan ID"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    orchestrator: ScanOrchestrator = Depends(get_scan_orchestrator),
) -> ScanComparison:
    base_id = _parse_uuid(a, "baseScanId")
    target_id = _parse_uuid(b, "targetScanId")
    return orchestrator.compare_scans(
        db=db,
        user_id=current_user.id,
        base_scan_id=base_id,
        target_scan_id=target_id,
    )


@router.get("/{scan_id}", response_model=Scan)
def get_scan(
    scan_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Scan:
    scan_uuid = _parse_uuid(scan_id, "scanId")
    scan = ScanRepository(db).get_scan(user_id=current_user.id, scan_id=scan_uuid)
    if scan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scan not found.",
        )
    return scan_to_schema(scan)
