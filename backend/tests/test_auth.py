from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import create_access_token, hash_password, verify_password
from app.models.tables import AnalysisHistory, DetectionRule, Finding, Scan
from app.repositories.user_repository import UserRepository


def test_bcrypt_password_hashing_and_verification() -> None:
    plain = "FinOpsStrongPass!2026"
    hashed = hash_password(plain)
    assert hashed != plain
    assert hashed.startswith("$2")
    assert verify_password(plain, hashed) is True
    assert verify_password("WrongPass!2026", hashed) is False
    assert verify_password("", hashed) is False
    assert verify_password(plain, "not-a-valid-bcrypt-hash") is False

    too_long = "A" * 73
    try:
        hash_password(too_long)
        raise AssertionError("Expected ValueError for >72 byte password")
    except ValueError:
        pass
    assert verify_password(too_long, hashed) is False


def test_login_overlong_password_returns_422_and_security_headers_present(
    client: TestClient,
) -> None:
    resp = client.post(
        "/api/auth/login",
        json={"email": "elena@finsight.dev", "password": "X" * 75},
    )
    assert resp.status_code == 422
    assert resp.json()["code"] == "VALIDATION_ERROR"
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"
    assert resp.headers.get("referrer-policy") == "strict-origin-when-cross-origin"


def test_login_success_sets_secure_httponly_samesite_cookie_and_returns_auth_user(
    client: TestClient, db_session: Session
) -> None:
    repo = UserRepository(db_session)
    user = repo.create_user(
        email="elena@finsight.dev",
        hashed_password=hash_password("StrongFinOps!2026"),
        full_name="Elena Vance",
        role="Staff FinOps Engineer",
    )

    resp = client.post(
        "/api/auth/login",
        json={"email": "elena@finsight.dev", "password": "StrongFinOps!2026"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "accessToken" not in body
    assert body["user"] == {
        "id": str(user.id),
        "email": "elena@finsight.dev",
        "fullName": "Elena Vance",
        "role": "Staff FinOps Engineer",
        "mode": "authenticated",
        "hasPassword": True,
    }

    set_cookie = resp.headers.get("set-cookie", "")
    assert "finsight_access_token=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "Secure" in set_cookie
    assert "SameSite=lax" in set_cookie

    # Subsequent /api/me call succeeds via Secure HttpOnly cookie without Authorization header
    me_resp = client.get("/api/me")
    assert me_resp.status_code == 200
    assert me_resp.json() == body["user"]


def test_login_failures_and_inactive_user(client: TestClient, db_session: Session) -> None:
    repo = UserRepository(db_session)
    user = repo.create_user(
        email="marcus@finsight.dev",
        hashed_password=hash_password("ValidPass!2026"),
        full_name="Marcus Thorne",
    )

    bad_pw = client.post(
        "/api/auth/login",
        json={"email": "marcus@finsight.dev", "password": "WrongPassword!"},
    )
    assert bad_pw.status_code == 401
    assert bad_pw.json()["code"] == "UNAUTHORIZED"

    unknown = client.post(
        "/api/auth/login",
        json={"email": "nobody@finsight.dev", "password": "ValidPass!2026"},
    )
    assert unknown.status_code == 401

    user.is_active = False
    db_session.commit()

    inactive_login = client.post(
        "/api/auth/login",
        json={"email": "marcus@finsight.dev", "password": "ValidPass!2026"},
    )
    assert inactive_login.status_code == 403
    assert inactive_login.json()["code"] == "FORBIDDEN"


def test_protected_endpoints_reject_missing_invalid_and_expired_jwts(
    client: TestClient, db_session: Session
) -> None:
    protected_paths = [
        ("GET", "/api/me"),
        ("GET", "/api/findings"),
        ("GET", "/api/scans"),
        ("GET", "/api/costs"),
        ("GET", "/api/costs/changes"),
        ("GET", "/api/remediation"),
        ("GET", "/api/rules"),
        ("GET", "/api/overview"),
        ("POST", "/api/ai/explain"),
        ("POST", "/api/ai/assistant"),
    ]
    for method, path in protected_paths:
        res = client.request(method, path)
        assert res.status_code == 401, f"{method} {path} should require auth"

    repo = UserRepository(db_session)
    user = repo.create_user(
        email="jwtcheck@finsight.dev",
        hashed_password=hash_password("JwtTestPass!2026"),
        full_name="JWT Checker",
    )

    # Expired JWT rejected
    expired, _ = create_access_token(
        subject=str(user.id), expires_delta=timedelta(seconds=-30)
    )
    assert (
        client.get("/api/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401
    )

    # Tampered / malformed JWT rejected
    assert (
        client.get("/api/me", headers={"Authorization": "Bearer not.a.jwt"}).status_code == 401
    )

    # Wrong token type rejected
    wrong_type, _ = create_access_token(subject=str(user.id), extra_claims={"type": "refresh"})
    assert (
        client.get("/api/me", headers={"Authorization": f"Bearer {wrong_type}"}).status_code == 401
    )

    # Valid JWT returns 200 across all implemented Phase 1-4 endpoints
    valid, _ = create_access_token(subject=str(user.id))
    assert client.get("/api/me", headers={"Authorization": f"Bearer {valid}"}).status_code == 200
    assert client.get("/api/findings", headers={"Authorization": f"Bearer {valid}"}).status_code == 200
    assert client.get("/api/scans", headers={"Authorization": f"Bearer {valid}"}).status_code == 200
    assert client.get("/api/rules", headers={"Authorization": f"Bearer {valid}"}).status_code == 200
    assert client.get("/api/remediation", headers={"Authorization": f"Bearer {valid}"}).status_code == 200
    assert client.get("/api/overview", headers={"Authorization": f"Bearer {valid}"}).status_code == 200


def test_user_data_isolation_across_tenants(db_session: Session) -> None:
    repo = UserRepository(db_session)
    user_a = repo.create_user(
        email="tenant-a@finsight.dev",
        hashed_password=hash_password("TenantAPass!2026"),
        full_name="Tenant A",
    )
    user_b = repo.create_user(
        email="tenant-b@finsight.dev",
        hashed_password=hash_password("TenantBPass!2026"),
        full_name="Tenant B",
    )

    scan_a = Scan(
        user_id=user_a.id,
        account_id="sandbox-default",
        status="completed",
        triggered_by=user_a.full_name,
        regions=["us-east-1"],
    )
    db_session.add(scan_a)
    db_session.flush()

    finding_a = Finding(
        user_id=user_a.id,
        scan_id=scan_a.id,
        account_id="sandbox-default",
        rule_id="ebs_unattached",
        rule_name="Unattached EBS Volume",
        title="Unattached volume vol-123",
        severity="medium",
        status="open",
        aws_service="EBS",
        region="us-east-1",
        resource_id="vol-123",
        resource_type="gp3 · 100 GiB",
        savings_formula="100 * 0.08 = 8.00",
        price_source="AWS Pricing API",
        confidence="high",
    )
    db_session.add(finding_a)
    db_session.commit()

    # Tenant B queries scoped by user_id cannot see Tenant A's findings, scans, rules, or history
    b_findings = list(
        db_session.execute(select(Finding).where(Finding.user_id == user_b.id)).scalars()
    )
    b_scans = list(db_session.execute(select(Scan).where(Scan.user_id == user_b.id)).scalars())
    b_rules = list(
        db_session.execute(select(DetectionRule).where(DetectionRule.user_id == user_b.id)).scalars()
    )
    b_hist = list(
        db_session.execute(
            select(AnalysisHistory).where(AnalysisHistory.user_id == user_b.id)
        ).scalars()
    )

    assert b_findings == []
    assert b_scans == []
    assert len(b_rules) == 6
    assert all(r.user_id == user_b.id for r in b_rules)
    assert all(h.target != "tenant-a@finsight.dev" for h in b_hist)


def test_seeded_dev_user_can_login_and_call_me(
    client: TestClient, db_session: Session
) -> None:
    from app.core.seed import seed_development_user_and_rules

    user, created = seed_development_user_and_rules(db_session)
    assert created is True

    login_resp = client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "FinSightDev!2026"},
    )
    assert login_resp.status_code == 200
    me_resp = client.get("/api/me")
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "dev@finsight.dev"


def test_csrf_origin_validation_blocks_cross_origin_cookie_mutations(
    client: TestClient, db_session: Session
) -> None:
    from app.core.seed import seed_development_user_and_rules

    user, _ = seed_development_user_and_rules(db_session)
    login_resp = client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "FinSightDev!2026"},
    )
    assert login_resp.status_code == 200
    token, _ = create_access_token(subject=str(user.id), extra_claims={"email": user.email})

    # Untrusted Origin with cookie auth MUST be rejected with 403
    blocked = client.patch(
        "/api/rules/snapshot_old",
        json={"enabled": False},
        headers={"Origin": "https://evil.example.com"},
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "FORBIDDEN"

    # Trusted CORS Origin with cookie auth succeeds
    allowed = client.patch(
        "/api/rules/snapshot_old",
        json={"enabled": False},
        headers={"Origin": "http://localhost:3000"},
    )
    assert allowed.status_code == 200
    assert allowed.json()["enabled"] is False

    # Cookie-authenticated mutations with neither Origin nor Referer MUST be rejected
    missing_origin = client.patch(
        "/api/rules/snapshot_old",
        json={"enabled": True},
        headers={"Origin": ""},
    )
    assert missing_origin.status_code == 403
    assert missing_origin.json()["code"] == "FORBIDDEN"

    # Bearer token clients are not vulnerable to ambient cookie CSRF
    bearer_ok = client.patch(
        "/api/rules/snapshot_old",
        json={"enabled": True},
        headers={
            "Authorization": f"Bearer {token}",
            "Origin": "https://evil.example.com",
        },
    )
    assert bearer_ok.status_code == 200
    assert bearer_ok.json()["enabled"] is True


