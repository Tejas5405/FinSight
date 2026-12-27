from datetime import datetime, timezone
import uuid

from fastapi import HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models.tables import AnalysisHistory, Finding, RemediationPlan, User
from app.remediation.templates import build_deterministic_remediation
from app.schemas.finsight import (
    RemediationApproval,
    RemediationPlan as RemediationPlanSchema,
    RemediationStep,
)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _parse_uuid(value: str, label: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {label} UUID format.",
        ) from exc


def plan_to_schema(plan: RemediationPlan) -> RemediationPlanSchema:
    return RemediationPlanSchema(
        findingId=str(plan.finding_id),
        accountId=plan.account_id,
        title=plan.title,
        awsService=plan.aws_service,  # type: ignore[arg-type]
        resourceId=plan.resource_id,
        region=plan.region,
        severity=plan.severity,  # type: ignore[arg-type]
        monthlySavingsUsd=float(plan.monthly_savings_usd),
        problemDescription=plan.problem_description,
        proposedAction=plan.proposed_action,
        steps=[RemediationStep.model_validate(step) for step in (plan.steps or [])],
        risks=list(plan.risks or []),
        rollbackNotes=plan.rollback_notes,
        approval=plan.approval,  # type: ignore[arg-type]
        reviewedAt=_as_utc(plan.reviewed_at),
        reviewedBy=plan.reviewed_by,
    )


class RemediationService:
    """Manages deterministic remediation plans and human review sign-off state."""

    def ensure_plan_for_finding(self, db: Session, user: User, finding: Finding) -> RemediationPlan:
        existing = db.execute(
            select(RemediationPlan).where(
                RemediationPlan.finding_id == finding.id,
                RemediationPlan.user_id == user.id,
            )
        ).scalar_one_or_none()
        template = build_deterministic_remediation(finding)
        steps_json = [step.model_dump(mode="json") for step in template.steps]

        if existing is None:
            plan = RemediationPlan(
                user_id=user.id,
                finding_id=finding.id,
                account_id=finding.account_id,
                title=finding.title,
                aws_service=finding.aws_service,
                resource_id=finding.resource_id,
                region=finding.region,
                severity=finding.severity,
                monthly_savings_usd=finding.savings_monthly_usd,
                problem_description=template.problem_description,
                proposed_action=template.proposed_action,
                steps=steps_json,
                risks=template.risks,
                rollback_notes=template.rollback_notes,
                approval="not_reviewed",
            )
            db.add(plan)
            db.flush()
            return plan

        # Keep metadata synchronized with latest finding evaluation while preserving human approval
        existing.title = finding.title
        existing.severity = finding.severity
        existing.monthly_savings_usd = finding.savings_monthly_usd
        existing.problem_description = template.problem_description
        existing.proposed_action = template.proposed_action
        existing.steps = steps_json
        existing.risks = template.risks
        existing.rollback_notes = template.rollback_notes
        db.flush()
        return existing

    def list_plans(
        self,
        *,
        db: Session,
        user: User,
        account_id: str | None = None,
    ) -> list[RemediationPlanSchema]:
        stmt = select(Finding).where(Finding.user_id == user.id).order_by(desc(Finding.savings_monthly_usd))
        if account_id:
            stmt = stmt.where(Finding.account_id == account_id)
        findings = list(db.execute(stmt).scalars())
        plans = [self.ensure_plan_for_finding(db, user, f) for f in findings]
        db.commit()
        return [plan_to_schema(p) for p in plans]

    def get_plan(
        self,
        *,
        db: Session,
        user: User,
        finding_id: str,
    ) -> RemediationPlanSchema:
        finding_uuid = _parse_uuid(finding_id, "findingId")
        finding = db.execute(
            select(Finding).where(Finding.id == finding_uuid, Finding.user_id == user.id)
        ).scalar_one_or_none()
        if finding is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Finding not found.",
            )
        plan = self.ensure_plan_for_finding(db, user, finding)
        db.commit()
        db.refresh(plan)
        return plan_to_schema(plan)

    def review_plan(
        self,
        *,
        db: Session,
        user: User,
        finding_id: str,
        decision: RemediationApproval,
    ) -> RemediationPlanSchema:
        finding_uuid = _parse_uuid(finding_id, "findingId")
        finding = db.execute(
            select(Finding).where(Finding.id == finding_uuid, Finding.user_id == user.id)
        ).scalar_one_or_none()
        if finding is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Finding not found.",
            )

        plan = self.ensure_plan_for_finding(db, user, finding)
        now = datetime.now(timezone.utc)
        plan.approval = decision
        if decision == "not_reviewed":
            plan.reviewed_at = None
            plan.reviewed_by = None
        else:
            plan.reviewed_at = now
            plan.reviewed_by = user.full_name
            if decision == "approved" and finding.status == "open":
                finding.status = "accepted"
            elif decision == "rejected" and finding.status == "accepted":
                finding.status = "open"

        db.add(
            AnalysisHistory(
                user_id=user.id,
                account_id=finding.account_id,
                actor=user.full_name,
                category="remediation",
                action=f"Marked remediation plan as {decision}",
                target=finding.resource_id,
                metadata_json={"findingId": str(finding.id), "decision": decision},
            )
        )
        db.commit()
        db.refresh(plan)
        return plan_to_schema(plan)
