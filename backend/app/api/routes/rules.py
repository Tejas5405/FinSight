from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.tables import AnalysisHistory, User
from app.repositories.scan_repository import ScanRepository, rule_to_schema
from app.repositories.user_repository import UserRepository
from app.schemas.finsight import DetectionRuleConfig, UpdateRuleRequest

router = APIRouter(prefix="/api/rules", tags=["rules"])


@router.get("", response_model=list[DetectionRuleConfig])
def list_rules(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DetectionRuleConfig]:
    UserRepository(db).ensure_default_rules(current_user)
    db.commit()
    rows = ScanRepository(db).list_rules(current_user.id)
    return [rule_to_schema(row) for row in rows]


@router.patch("/{rule_id}", response_model=DetectionRuleConfig)
def update_rule(
    rule_id: str,
    payload: UpdateRuleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DetectionRuleConfig:
    UserRepository(db).ensure_default_rules(current_user)
    rule = ScanRepository(db).get_rule(current_user.id, rule_id)
    if rule is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Detection rule '{rule_id}' not found.",
        )

    rule.enabled = payload.enabled
    if payload.lookbackDays is not None:
        rule.lookback_days = payload.lookbackDays

    db.add(
        AnalysisHistory(
            user_id=current_user.id,
            actor=current_user.full_name,
            category="rule",
            action=f"{'Enabled' if payload.enabled else 'Disabled'} rule {rule.name}",
            target=rule.rule_id,
            metadata_json={"enabled": payload.enabled, "lookbackDays": rule.lookback_days},
        )
    )
    db.commit()
    db.refresh(rule)
    return rule_to_schema(rule)
