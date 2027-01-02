from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.api.routes.scans import get_scan_orchestrator
from app.aws.verifier import AwsConnectionVerifier
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.models.tables import User
from app.repositories.scan_repository import ScanRepository
from app.schemas.finsight import (
    AwsAccountSchema,
    AwsConnectionVerificationResponse,
    AwsVerifyRequest,
    OverviewSummary,
)
from app.services.scan_service import ScanOrchestrator

router = APIRouter(prefix="/api/overview", tags=["overview"])
aws_accounts_router = APIRouter(prefix="/api/aws", tags=["aws"])


def get_aws_verifier() -> AwsConnectionVerifier:
    return AwsConnectionVerifier(settings=get_settings())


@router.get("", response_model=OverviewSummary)
def get_overview(
    accountId: str | None = Query(default=None),
    region: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    orchestrator: ScanOrchestrator = Depends(get_scan_orchestrator),
) -> OverviewSummary:
    repo = ScanRepository(db)
    target_account = (accountId or "").strip()
    if not target_account:
        scans = repo.list_scans(user_id=current_user.id)
        target_account = (
            scans[0].account_id if scans else orchestrator.resolve_sandbox_account_id()
        )
    return repo.build_overview(
        user_id=current_user.id,
        account_id=target_account,
        region=region,
    )


@aws_accounts_router.get("/accounts", response_model=list[AwsAccountSchema])
def list_aws_accounts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    orchestrator: ScanOrchestrator = Depends(get_scan_orchestrator),
) -> list[AwsAccountSchema]:
    settings = get_settings()
    scans = ScanRepository(db).list_scans(user_id=current_user.id)
    account_id = scans[0].account_id if scans else orchestrator.resolve_sandbox_account_id()
    has_role = bool(settings.aws_role_arn.strip())
    return [
        AwsAccountSchema(
            id=account_id,
            accountId=account_id,
            name="aws-sandbox-role-configured" if has_role else "aws-sandbox-unconfigured",
            environment="Production",
            primaryRegion=settings.aws_region,
            status="sandbox-role",
        )
    ]


@aws_accounts_router.post("/verify", response_model=AwsConnectionVerificationResponse)
@limiter.limit("10/minute")
def verify_aws_connection(
    request: Request,
    response: Response,
    payload: AwsVerifyRequest | None = None,
    current_user: User = Depends(get_current_user),
    verifier: AwsConnectionVerifier = Depends(get_aws_verifier),
) -> AwsConnectionVerificationResponse:
    _ = (request, response, current_user)
    body = payload or AwsVerifyRequest()
    return verifier.verify(
        regions=body.regions,
        probe_services=body.probeServices,
        include_cost_explorer=body.includeCostExplorer,
    )

