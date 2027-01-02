from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.logging import log_security_event
from app.core.security import get_current_user, verify_password
from app.models.tables import (
    AnalysisHistory,
    CostSnapshot,
    DetectionRule,
    Finding,
    RemediationPlan,
    Scan,
    User,
)
from app.schemas.auth import AccountDeleteRequest, MessageResponse

router = APIRouter(prefix="/api/account", tags=["account"])


def _finding_export(row: Finding) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "scanId": str(row.scan_id),
        "accountId": row.account_id,
        "ruleId": row.rule_id,
        "title": row.title,
        "severity": row.severity,
        "status": row.status,
        "awsService": row.aws_service,
        "region": row.region,
        "resourceId": row.resource_id,
        "savingsMonthlyUsd": float(row.savings_monthly_usd),
        "detectedAt": row.detected_at.isoformat(),
    }


@router.get("/export")
def export_account(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> dict[str, Any]:
    findings = list(
        db.execute(select(Finding).where(Finding.user_id == current_user.id)).scalars()
    )
    scans = list(db.execute(select(Scan).where(Scan.user_id == current_user.id)).scalars())
    rules = list(
        db.execute(select(DetectionRule).where(DetectionRule.user_id == current_user.id)).scalars()
    )
    plans = list(
        db.execute(
            select(RemediationPlan).where(RemediationPlan.user_id == current_user.id)
        ).scalars()
    )
    costs = list(
        db.execute(select(CostSnapshot).where(CostSnapshot.user_id == current_user.id)).scalars()
    )
    history = list(
        db.execute(
            select(AnalysisHistory).where(AnalysisHistory.user_id == current_user.id)
        ).scalars()
    )
    return {
        "exportedAt": current_user.updated_at.isoformat(),
        "user": {
            "id": str(current_user.id),
            "email": current_user.email,
            "fullName": current_user.full_name,
            "role": current_user.role,
            "timezone": current_user.timezone,
            "mfaEnabled": bool(current_user.mfa_enabled),
            "uiSettings": dict(current_user.ui_settings or {}),
        },
        "awsConnection": {
            "note": "AWS access uses a server-side read-only IAM role. No customer access keys are stored on the user record.",
            "roleConfigured": bool(get_settings().aws_role_arn.strip()),
        },
        "findings": [_finding_export(row) for row in findings],
        "scans": [
            {
                "id": str(row.id),
                "accountId": row.account_id,
                "status": row.status,
                "startedAt": row.started_at.isoformat(),
                "findingsCount": row.findings_count,
            }
            for row in scans
        ],
        "rules": [{"ruleId": row.rule_id, "enabled": row.enabled} for row in rules],
        "remediationPlans": [
            {
                "findingId": str(row.finding_id),
                "approval": row.approval,
                "resourceId": row.resource_id,
            }
            for row in plans
        ],
        "costSnapshots": [
            {"range": row.range_key, "totalUsd": float(row.total_usd), "accountId": row.account_id}
            for row in costs
        ],
        "analysisHistory": [
            {
                "category": row.category,
                "action": row.action,
                "createdAt": row.created_at.isoformat(),
            }
            for row in history
        ],
    }


@router.post("/delete")
def delete_account(
    payload: AccountDeleteRequest,
    response: Response,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> MessageResponse:
    if current_user.hashed_password:
        if not verify_password(payload.password, current_user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Password is incorrect",
            )
    else:
        confirm = (payload.confirmEmail or "").strip().lower()
        if confirm != current_user.email.lower():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Confirm the account email to delete this Google-only account",
            )
    deleted_user_id = str(current_user.id)
    db.delete(current_user)
    db.commit()
    log_security_event("account.deleted", user_id=deleted_user_id)
    settings = get_settings()
    response.delete_cookie(
        key=settings.cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )
    return MessageResponse(detail="Account deleted.")
