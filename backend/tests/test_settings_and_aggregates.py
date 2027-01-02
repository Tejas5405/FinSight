from datetime import datetime, timezone
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.seed import seed_development_user_and_rules
from app.models.tables import Finding, Scan


def _login(client: TestClient) -> None:
    user_login = client.post(
        "/api/auth/login",
        json={"email": "dev@finsight.dev", "password": "FinSightDev!2026"},
    )
    assert user_login.status_code == 200, user_login.text


def _add_finding(
    db: Session,
    *,
    user_id,
    scan_id,
    index: int,
    region: str,
    savings: str,
    status: str = "open",
    severity: str = "medium",
) -> None:
    now = datetime.now(timezone.utc)
    db.add(
        Finding(
            user_id=user_id,
            scan_id=scan_id,
            account_id="sandbox-default",
            rule_id="ebs_unattached",
            rule_name="Unattached EBS",
            title=f"Unattached volume {index}",
            severity=severity,
            status=status,
            aws_service="EBS",
            region=region,
            resource_id=f"vol-{index:04d}",
            resource_name=f"vol-{index:04d}",
            resource_type="gp3",
            detected_at=now,
            current_monthly_cost=Decimal(savings),
            tags={},
            utilization_series=[],
            savings_monthly_usd=Decimal(savings),
            savings_formula="size_gb * rate",
            savings_inputs={},
            price_source="test",
            price_retrieved_at=now,
            savings_limitations=[],
            confidence="high",
        )
    )


def test_settings_persist_across_reload(client: TestClient, db_session: Session) -> None:
    seed_development_user_and_rules(db_session)
    _login(client)

    initial = client.get("/api/settings")
    assert initial.status_code == 200, initial.text
    body = initial.json()
    assert body["timezone"] == "UTC"
    assert body["defaultRegionFilter"] == "all"
    assert body["requireApprovalBeforeComplete"] is True
    assert body["compactTables"] is False
    assert body["criticalFindingsAlert"] is True
    assert body["weeklySavingsDigest"] is True
    assert body["scanCompletionAlert"] is True

    patched = client.patch(
        "/api/settings",
        json={
            "timezone": "America/Chicago",
            "defaultRegionFilter": "us-west-2",
            "requireApprovalBeforeComplete": False,
            "compactTables": True,
            "criticalFindingsAlert": False,
            "weeklySavingsDigest": False,
            "scanCompletionAlert": False,
        },
    )
    assert patched.status_code == 200, patched.text

    reloaded = client.get("/api/settings")
    assert reloaded.status_code == 200
    saved = reloaded.json()
    assert saved["timezone"] == "America/Chicago"
    assert saved["defaultRegionFilter"] == "us-west-2"
    assert saved["requireApprovalBeforeComplete"] is False
    assert saved["compactTables"] is True
    assert saved["criticalFindingsAlert"] is False
    assert saved["weeklySavingsDigest"] is False
    assert saved["scanCompletionAlert"] is False


def test_findings_summary_and_overview_include_more_than_200_findings(
    client: TestClient, db_session: Session
) -> None:
    user, _ = seed_development_user_and_rules(db_session)
    scan = Scan(
        user_id=user.id,
        account_id="sandbox-default",
        status="completed",
        triggered_by=user.full_name,
        regions=["us-east-1", "us-west-2"],
        resources_scanned=201,
        findings_count=201,
        finished_at=datetime.now(timezone.utc),
    )
    db_session.add(scan)
    db_session.flush()

    for i in range(201):
        region = "us-east-1" if i < 100 else "us-west-2"
        _add_finding(
            db_session,
            user_id=user.id,
            scan_id=scan.id,
            index=i,
            region=region,
            savings="2.50",
            severity="critical" if i == 200 else "medium",
        )
    db_session.commit()
    _login(client)

    listed = client.get("/api/findings", params={"page": 1, "pageSize": 200})
    assert listed.status_code == 200
    assert listed.json()["total"] == 201
    assert len(listed.json()["items"]) == 200

    summary = client.get("/api/findings/summary")
    assert summary.status_code == 200, summary.text
    payload = summary.json()
    assert payload["total"] == 201
    assert payload["openAcceptedCount"] == 201
    assert payload["potentialMonthlySavings"] == 502.5

    west = client.get("/api/findings/summary", params={"region": "us-west-2"})
    assert west.status_code == 200
    assert west.json()["total"] == 101
    assert west.json()["potentialMonthlySavings"] == 252.5

    overview = client.get("/api/overview", params={"accountId": "sandbox-default"})
    assert overview.status_code == 200
    assert overview.json()["openFindingsCount"] == 201
    assert overview.json()["potentialMonthlySavings"] == 502.5
    assert overview.json()["criticalFindingsCount"] == 1

    overview_west = client.get(
        "/api/overview",
        params={"accountId": "sandbox-default", "region": "us-west-2"},
    )
    assert overview_west.status_code == 200
    assert overview_west.json()["openFindingsCount"] == 101
    assert overview_west.json()["potentialMonthlySavings"] == 252.5
    assert overview_west.json()["criticalFindingsCount"] == 1
