from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy.orm import Session

from app.ai.assistant_service import AiService
from app.ai.provider import NullAiProvider
from app.core.seed import seed_development_user_and_rules
from app.models.tables import AnalysisHistory, CostSnapshot, Finding, Scan
from app.repositories.scan_repository import ScanRepository
from app.rules.base import CandidateFinding, SavingsData
from app.core.config import Settings
from app.schemas.finsight import AssistantContext, AssistantRange
from app.services.scan_service import ScanOrchestrator


def test_overview_activity_scopes_account_and_excludes_ai_events(db_session: Session) -> None:
    user, _ = seed_development_user_and_rules(db_session)
    now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)
    db_session.add_all(
        [
            AnalysisHistory(
                user_id=user.id,
                account_id="acc-a",
                actor="System",
                action="Completed scan",
                target="acc-a",
                category="scan",
                created_at=now,
            ),
            AnalysisHistory(
                user_id=user.id,
                account_id="acc-b",
                actor="System",
                action="Completed scan B",
                target="acc-b",
                category="scan",
                created_at=now,
            ),
            AnalysisHistory(
                user_id=user.id,
                account_id="acc-a",
                actor=user.full_name,
                action="Generated explanation",
                target="vol-123",
                category="ai",
                created_at=now,
            ),
            AnalysisHistory(
                user_id=user.id,
                account_id=None,
                actor=user.full_name,
                action="Toggled rule",
                target="rds_idle",
                category="rule",
                created_at=now,
            ),
        ]
    )
    db_session.commit()

    overview = ScanRepository(db_session).build_overview(user.id, "acc-a")
    actions = {ev.action for ev in overview.recentActivity}
    assert "Completed scan" in actions
    assert "Toggled rule" in actions
    assert "Completed scan B" not in actions
    assert "Generated explanation" not in actions
    assert all(ev.category in {"scan", "finding", "remediation", "rule"} for ev in overview.recentActivity)


def test_repeat_scan_clears_stale_ai_explanation_when_savings_change(db_session: Session) -> None:
    user, _ = seed_development_user_and_rules(db_session)
    now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)

    scan1 = Scan(
        user_id=user.id,
        account_id="123456789012",
        status="completed",
        triggered_by="Test",
        regions=["us-east-1"],
    )
    db_session.add(scan1)
    db_session.flush()

    existing = Finding(
        user_id=user.id,
        scan_id=scan1.id,
        account_id="123456789012",
        rule_id="ebs_unattached",
        rule_name="Unattached EBS Volume",
        title="Unattached gp3 volume",
        severity="medium",
        status="open",
        aws_service="EBS",
        region="us-east-1",
        resource_id="vol-stale-exp",
        resource_type="gp3 (500 GiB)",
        detected_at=now,
        current_monthly_cost=Decimal("40.00"),
        tags={},
        utilization_series=[],
        savings_monthly_usd=Decimal("40.00"),
        savings_formula="500 GiB * $0.08/GB-mo = $40.00/mo",
        savings_inputs={"sizeGb": 500},
        price_source="AWS Pricing",
        price_retrieved_at=now,
        savings_limitations=[],
        confidence="high",
        explanation_json={"text": "Old $40.00 explanation", "generatedAt": now.isoformat(), "model": "gemini-2.5-flash"},
    )
    db_session.add(existing)
    db_session.commit()

    scan2 = Scan(
        user_id=user.id,
        account_id="123456789012",
        status="running",
        triggered_by="Test",
        regions=["us-east-1"],
    )
    db_session.add(scan2)
    db_session.flush()

    updated_cand = CandidateFinding(
        rule_id="ebs_unattached",
        rule_name="Unattached EBS Volume",
        title="Unattached gp3 volume",
        severity="medium",
        aws_service="EBS",
        region="us-east-1",
        resource_id="vol-stale-exp",
        resource_name="vol",
        resource_type="gp3 (600 GiB)",
        tags={},
        evidence=[],
        utilization_series=[],
        savings=SavingsData(
            monthly_usd=48.0,
            formula="600 GiB * $0.08/GB-mo = $48.00/mo",
            inputs={"sizeGb": 600},
            price_source="AWS Pricing",
            price_retrieved_at=now,
            limitations=[],
            confidence="high",
        ),
        current_monthly_cost=48.0,
    )
    orchestrator = ScanOrchestrator(settings=Settings(APP_ENV="test", DATABASE_URL="sqlite://"))
    orchestrator._persist_scan_results(
        db=db_session,
        user_id=user.id,
        scan=scan2,
        scanned_regions=["us-east-1"],
        candidates=[updated_cand],
        scan_now=now,
    )
    db_session.commit()
    db_session.refresh(existing)
    assert existing.savings_monthly_usd == Decimal("48.00")
    assert existing.explanation_json is None


def test_assistant_scopes_cost_snapshot_by_context_range(db_session: Session) -> None:
    user, _ = seed_development_user_and_rules(db_session)
    now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)
    db_session.add_all(
        [
            CostSnapshot(
                user_id=user.id,
                account_id="123456789012",
                range_key="7d",
                period_start="2026-12-20",
                period_end="2026-12-26",
                total_usd=Decimal("700.00"),
                by_service_json=[{"service": "EC2", "usd": 700.0}],
                daily_json=[],
                data_fresh_at=now,
            ),
            CostSnapshot(
                user_id=user.id,
                account_id="123456789012",
                range_key="30d",
                period_start="2026-11-27",
                period_end="2026-12-26",
                total_usd=Decimal("3000.00"),
                by_service_json=[{"service": "EC2", "usd": 3000.0}],
                daily_json=[],
                data_fresh_at=now,
            ),
        ]
    )
    db_session.commit()

    svc = AiService(provider=NullAiProvider())
    _ev, bundle_7d = svc._gather_assistant_evidence(
        db=db_session,
        user=user,
        context=AssistantContext(range=AssistantRange(start="2026-12-20", end="2026-12-26")),
        now=now,
    )
    assert bundle_7d["costSummary"]["range"] == "7d"
    assert bundle_7d["costSummary"]["totalUsd"] == 700.0

    _ev30, bundle_30d = svc._gather_assistant_evidence(
        db=db_session,
        user=user,
        context=AssistantContext(range=AssistantRange(start="2026-11-27", end="2026-12-26")),
        now=now,
    )
    assert bundle_30d["costSummary"]["range"] == "30d"
    assert bundle_30d["costSummary"]["totalUsd"] == 3000.0
