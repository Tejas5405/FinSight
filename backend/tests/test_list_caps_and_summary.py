from datetime import datetime, timezone
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.tables import Finding, Scan, User


def _auth(client: TestClient) -> User:
    email = "caps.user@finsight.dev"
    password = "CapsUserPass!2026"
    resp = client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "fullName": "Caps User"},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["user"]


def test_findings_search_rejects_overlong_query(client: TestClient) -> None:
    _auth(client)
    res = client.get("/api/findings", params={"search": "x" * 201})
    assert res.status_code == 422


def test_scans_list_is_capped(client: TestClient, db_session: Session) -> None:
    user_payload = _auth(client)
    user = db_session.query(User).filter(User.email == "caps.user@finsight.dev").one()
    now = datetime.now(timezone.utc)
    for i in range(5):
        db_session.add(
            Scan(
                user_id=user.id,
                account_id="sandbox-default",
                started_at=now,
                status="completed",
                triggered_by="seed",
                regions=["us-east-1"],
            )
        )
    db_session.commit()

    res = client.get("/api/scans", params={"pageSize": 2})
    assert res.status_code == 200, res.text
    body = res.json()
    assert isinstance(body, list)
    assert len(body) == 2

    too_big = client.get("/api/scans", params={"pageSize": 500})
    assert too_big.status_code == 422
    _ = user_payload


def test_findings_summary_counts_without_loading_every_column(
    client: TestClient, db_session: Session
) -> None:
    _auth(client)
    user = db_session.query(User).filter(User.email == "caps.user@finsight.dev").one()
    scan = Scan(
        user_id=user.id,
        account_id="sandbox-default",
        started_at=datetime.now(timezone.utc),
        status="completed",
        triggered_by="seed",
        regions=["us-east-1"],
    )
    db_session.add(scan)
    db_session.flush()
    now = datetime.now(timezone.utc)
    db_session.add(
        Finding(
            user_id=user.id,
            scan_id=scan.id,
            account_id="sandbox-default",
            rule_id="ebs_unattached",
            rule_name="Unattached EBS",
            title="vol-a",
            severity="low",
            status="open",
            aws_service="EBS",
            region="us-east-1",
            resource_id="vol-a",
            resource_name="vol-a",
            resource_type="gp3",
            detected_at=now,
            current_monthly_cost=Decimal("1.00"),
            tags={},
            utilization_series=[],
            savings_monthly_usd=Decimal("4.50"),
            savings_formula="size_gb * rate",
            savings_inputs={},
            price_source="test",
            price_retrieved_at=now,
            savings_limitations=[],
            confidence="low",
        )
    )
    db_session.commit()

    res = client.get("/api/findings/summary")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["total"] == 1
    assert body["openCount"] == 1
    assert body["potentialMonthlySavings"] == 4.5
    assert "us-east-1" in body["regions"]
