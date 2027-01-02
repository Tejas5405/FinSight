from datetime import datetime, timezone
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.seed import seed_development_user_and_rules
from app.models.tables import Finding, Scan


def _add_finding(
    db: Session,
    *,
    user_id,
    scan_id,
    title: str,
    resource_id: str,
) -> None:
    now = datetime.now(timezone.utc)
    db.add(
        Finding(
            user_id=user_id,
            scan_id=scan_id,
            account_id="sandbox-default",
            rule_id="ebs_unattached",
            rule_name="Unattached EBS",
            title=title,
            severity="low",
            status="open",
            aws_service="EBS",
            region="us-east-1",
            resource_id=resource_id,
            resource_name=title,
            resource_type="gp3",
            detected_at=now,
            current_monthly_cost=Decimal("1.00"),
            tags={},
            utilization_series=[],
            savings_monthly_usd=Decimal("1.00"),
            savings_formula="size_gb * rate",
            savings_inputs={},
            price_source="test",
            price_retrieved_at=now,
            savings_limitations=[],
            confidence="high",
        )
    )


def test_findings_search_treats_percent_and_underscore_as_literal_characters(
    client: TestClient,
    db_session: Session,
) -> None:
    user, _ = seed_development_user_and_rules(db_session)
    scan = Scan(
        user_id=user.id,
        account_id="sandbox-default",
        started_at=datetime.now(timezone.utc),
        status="completed",
        triggered_by="test",
        regions=["us-east-1"],
        resources_scanned=2,
        findings_count=2,
        total_monthly_savings_usd=Decimal("2.00"),
    )
    db_session.add(scan)
    db_session.flush()
    _add_finding(
        db_session,
        user_id=user.id,
        scan_id=scan.id,
        title="alpha-volume",
        resource_id="vol-aaa",
    )
    _add_finding(
        db_session,
        user_id=user.id,
        scan_id=scan.id,
        title="beta-volume",
        resource_id="vol-bbb",
    )
    db_session.commit()

    login = client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "FinSightDev!2026"},
        headers={"Origin": "http://localhost:3000"},
    )
    assert login.status_code == 200

    literal_alpha = client.get("/api/findings", params={"search": "alpha"})
    assert literal_alpha.status_code == 200
    assert literal_alpha.json()["total"] == 1

    wildcard_percent = client.get("/api/findings", params={"search": "%"})
    assert wildcard_percent.status_code == 200
    assert wildcard_percent.json()["total"] == 0

    wildcard_underscore = client.get("/api/findings", params={"search": "_"})
    assert wildcard_underscore.status_code == 200
    assert wildcard_underscore.json()["total"] == 0
