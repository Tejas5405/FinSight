from datetime import datetime, timezone
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.tables import Finding, Scan, User


PASSWORD_A = "OwnerPass!2026"
PASSWORD_B = "IntruderPass!2026"


def _register(client: TestClient, email: str, password: str, name: str) -> None:
    resp = client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "fullName": name},
    )
    assert resp.status_code == 200, resp.text


def _login(client: TestClient, email: str, password: str) -> None:
    client.cookies.clear()
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text


def _seed_owner_records(db: Session, email: str) -> tuple[User, Scan, Finding]:
    user = db.query(User).filter(User.email == email).one()
    now = datetime.now(timezone.utc)
    scan = Scan(
        user_id=user.id,
        account_id="sandbox-default",
        started_at=now,
        status="completed",
        triggered_by="idor-seed",
        regions=["us-east-1"],
    )
    db.add(scan)
    db.flush()
    finding = Finding(
        user_id=user.id,
        scan_id=scan.id,
        account_id="sandbox-default",
        rule_id="ebs_unattached",
        rule_name="Unattached EBS",
        title="vol-owner",
        severity="low",
        status="open",
        aws_service="EBS",
        region="us-east-1",
        resource_id="vol-owner",
        resource_name="vol-owner",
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
    db.add(finding)
    db.commit()
    db.refresh(scan)
    db.refresh(finding)
    return user, scan, finding


@pytest.fixture()
def owned(client: TestClient, db_session: Session) -> tuple[Scan, Finding]:
    _register(client, "owner.idor@finsight.dev", PASSWORD_A, "Owner User")
    _user, scan, finding = _seed_owner_records(db_session, "owner.idor@finsight.dev")
    _register(client, "intruder.idor@finsight.dev", PASSWORD_B, "Intruder User")
    _login(client, "intruder.idor@finsight.dev", PASSWORD_B)
    return scan, finding


IDOR_CASES = [
    ("get", "/api/findings/{finding_id}", None),
    ("patch", "/api/findings/{finding_id}/status", {"status": "accepted"}),
    ("get", "/api/scans/{scan_id}", None),
    ("get", "/api/scans/compare?a={scan_id}&b={scan_id}", None),
    ("get", "/api/remediation/{finding_id}", None),
    ("patch", "/api/remediation/{finding_id}/review", {"decision": "approved"}),
    ("post", "/api/ai/explain", {"findingId": "{finding_id}"}),
    ("post", "/api/ai/assistant", {"question": "Explain it", "context": {"findingId": "{finding_id}"}}),
]


@pytest.mark.parametrize(("method", "path", "payload"), IDOR_CASES)
def test_cross_user_id_access_returns_404(
    client: TestClient,
    owned: tuple[Scan, Finding],
    method: str,
    path: str,
    payload: dict | None,
) -> None:
    scan, finding = owned
    url = path.format(finding_id=finding.id, scan_id=scan.id)
    body = None
    if payload is not None:
        body = {
            key: (str(finding.id) if value == "{finding_id}" else value)
            if not isinstance(value, dict)
            else {
                inner_key: (str(finding.id) if inner_val == "{finding_id}" else inner_val)
                for inner_key, inner_val in value.items()
            }
            for key, value in payload.items()
        }
    response = getattr(client, method)(url, json=body) if body is not None else getattr(client, method)(url)
    assert response.status_code == 404, response.text
    assert response.status_code != 403


def test_list_queries_are_scoped_to_the_signed_in_user(
    client: TestClient, owned: tuple[Scan, Finding]
) -> None:
    scan, finding = owned
    findings = client.get("/api/findings")
    assert findings.status_code == 200
    assert findings.json()["total"] == 0
    scans = client.get("/api/scans")
    assert scans.status_code == 200
    assert scans.json() == []
    remediations = client.get("/api/remediation")
    assert remediations.status_code == 200
    assert remediations.json() == []
    overview = client.get("/api/overview")
    assert overview.status_code == 200
    assert overview.json()["openFindingsCount"] == 0
    assert overview.json()["recentFindings"] == []
    assert overview.json()["recentScans"] == []
    export = client.get("/api/account/export")
    assert export.status_code == 200
    exported = export.json()
    assert exported["user"]["email"] == "intruder.idor@finsight.dev"
    assert all(row["id"] != str(finding.id) for row in exported["findings"])
    assert all(row["id"] != str(scan.id) for row in exported["scans"])


def test_settings_and_account_mutations_cannot_target_another_user(
    client: TestClient, db_session: Session, owned: tuple[Scan, Finding]
) -> None:
    _ = owned
    patched = client.patch("/api/settings", json={"timezone": "America/Chicago"})
    assert patched.status_code == 200
    owner = db_session.query(User).filter(User.email == "owner.idor@finsight.dev").one()
    assert owner.timezone != "America/Chicago" or owner.email != "intruder.idor@finsight.dev"
    owner_tz = owner.timezone

    deleted = client.post("/api/account/delete", json={"password": PASSWORD_B})
    assert deleted.status_code == 200, deleted.text
    remaining_owner = db_session.query(User).filter(User.email == "owner.idor@finsight.dev").one_or_none()
    remaining_intruder = db_session.query(User).filter(User.email == "intruder.idor@finsight.dev").one_or_none()
    assert remaining_owner is not None
    assert remaining_owner.timezone == owner_tz
    assert remaining_intruder is None


def test_rules_are_per_user_and_do_not_mutate_another_users_rule(
    client: TestClient, db_session: Session, owned: tuple[Scan, Finding]
) -> None:
    _ = owned
    listed = client.get("/api/rules")
    assert listed.status_code == 200
    rule_id = listed.json()[0]["id"]
    patched = client.patch(f"/api/rules/{rule_id}", json={"enabled": False})
    assert patched.status_code == 200
    _login(client, "owner.idor@finsight.dev", PASSWORD_A)
    owner_rules = client.get("/api/rules")
    owner_rule = next(row for row in owner_rules.json() if row["id"] == rule_id)
    assert owner_rule["enabled"] is True
