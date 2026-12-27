from datetime import datetime, timezone
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.seed import DEFAULT_DEV_USER_EMAIL, seed_development_user_and_rules
from app.core.security import hash_password
from app.models.tables import AnalysisHistory, Finding, Scan
from app.remediation.templates import build_deterministic_remediation
from app.repositories.user_repository import UserRepository

NOW = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)


def _login(client: TestClient, email: str, password: str) -> None:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text


def test_remediation_templates_cover_all_six_rules_and_sanitize_inputs() -> None:
    expected_snippets = {
        "ebs_unattached": "aws ec2 delete-volume",
        "eip_unassociated": "aws ec2 release-address",
        "ec2_idle": "aws ec2 stop-instances",
        "ec2_stopped_with_volumes": "aws ec2 create-image",
        "snapshot_old": "aws ec2 delete-snapshot",
        "rds_idle": "aws rds modify-db-instance",
    }
    for rule_id, snippet in expected_snippets.items():
        finding = Finding(
            rule_id=rule_id,
            rule_name=rule_id,
            title=f"Finding for {rule_id}",
            severity="medium",
            status="open",
            aws_service="EC2",
            region="us-east-1",
            resource_id="res-12345",
            resource_type="test",
            savings_monthly_usd=Decimal("10.00"),
            savings_formula="test",
            savings_inputs={"targetType": "m6i.large", "targetClass": "db.t4g.small"},
            price_source="test",
            price_retrieved_at=NOW,
            savings_limitations=[],
            confidence="high",
        )
        plan = build_deterministic_remediation(finding)
        assert any(snippet in step.command for step in plan.steps), f"Missing {snippet} for {rule_id}"
        assert plan.risks
        assert plan.rollback_notes

    # Verify malicious resource ID / region / targetType cannot inject shell characters
    malicious = Finding(
        rule_id="ebs_unattached",
        rule_name="ebs_unattached",
        title="Malicious",
        severity="medium",
        status="open",
        aws_service="EBS",
        region="us-east-1; rm -rf /",
        resource_id="vol-123; rm -rf /",
        resource_type="gp3",
        savings_monthly_usd=Decimal("0.00"),
        savings_formula="test",
        savings_inputs={},
        price_source="unavailable",
        price_retrieved_at=NOW,
        savings_limitations=[],
        confidence="low",
    )
    safe_plan = build_deterministic_remediation(malicious)
    for step in safe_plan.steps:
        assert "rm -rf" not in step.command


def test_remediation_review_workflow_audit_and_tenant_isolation(
    client: TestClient, db_session: Session
) -> None:
    user1, _ = seed_development_user_and_rules(db_session)
    user2 = UserRepository(db_session).create_user(
        email="rem-other@finsight.dev",
        hashed_password=hash_password("OtherRemPass!2026"),
        full_name="Other Rem User",
    )

    scan = Scan(
        user_id=user1.id,
        account_id="123456789012",
        status="completed",
        triggered_by="Test",
        regions=["us-east-1"],
        resources_scanned=1,
        findings_count=1,
        total_monthly_savings_usd=Decimal("3.65"),
    )
    db_session.add(scan)
    db_session.flush()
    finding = Finding(
        user_id=user1.id,
        scan_id=scan.id,
        account_id="123456789012",
        rule_id="eip_unassociated",
        rule_name="Unassociated Elastic IP",
        title="Idle EIP",
        severity="medium",
        status="open",
        aws_service="VPC",
        region="us-east-1",
        resource_id="eipalloc-999",
        resource_type="VPC Elastic IPv4",
        detected_at=NOW,
        current_monthly_cost=Decimal("3.65"),
        savings_monthly_usd=Decimal("3.65"),
        savings_formula="$0.005 * 730 = $3.65",
        savings_inputs={"region": "us-east-1"},
        price_source="AWS Price List Query API",
        price_retrieved_at=NOW,
        savings_limitations=[],
        confidence="high",
    )
    db_session.add(finding)
    db_session.commit()

    _login(client, DEFAULT_DEV_USER_EMAIL, "FinSightDev!2026")

    list_res = client.get("/api/remediation")
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1
    assert list_res.json()[0]["approval"] == "not_reviewed"

    get_res = client.get(f"/api/remediation/{finding.id}")
    assert get_res.status_code == 200
    assert "aws ec2 release-address" in get_res.json()["steps"][1]["command"]

    # Approve remediation plan -> transitions open finding to accepted and preserves overview savings
    approve_res = client.patch(
        f"/api/remediation/{finding.id}/review",
        json={"decision": "approved"},
    )
    assert approve_res.status_code == 200
    approved = approve_res.json()
    assert approved["approval"] == "approved"
    assert approved["reviewedBy"] == user1.full_name
    assert approved["reviewedAt"] is not None

    db_session.refresh(finding)
    assert finding.status == "accepted"
    ov_after_approve = client.get("/api/overview")
    assert ov_after_approve.status_code == 200
    assert ov_after_approve.json()["potentialMonthlySavings"] == 3.65

    # Reject remediation plan -> transitions accepted finding back to open
    reject_res = client.patch(
        f"/api/remediation/{finding.id}/review",
        json={"decision": "rejected"},
    )
    assert reject_res.status_code == 200
    assert reject_res.json()["approval"] == "rejected"
    db_session.refresh(finding)
    assert finding.status == "open"

    # Audit history recorded transitions
    rem_events = (
        db_session.query(AnalysisHistory)
        .filter(AnalysisHistory.category == "remediation")
        .all()
    )
    assert len(rem_events) == 2

    # Tenant isolation for User 2
    client.post("/api/auth/logout")
    _login(client, user2.email, "OtherRemPass!2026")
    assert client.get("/api/remediation").json() == []
    assert client.get(f"/api/remediation/{finding.id}").status_code == 404
    assert (
        client.patch(f"/api/remediation/{finding.id}/review", json={"decision": "approved"}).status_code
        == 404
    )
