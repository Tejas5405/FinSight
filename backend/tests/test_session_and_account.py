from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.tables import User


def _register(client: TestClient, email: str = "session.user@finsight.dev") -> dict[str, str]:
    password = "SessionPass!2026"
    resp = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": password,
            "fullName": "Session User",
            "role": "Cloud FinOps Engineer",
        },
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["email"] == email
    return {"email": email, "password": password}


def test_password_reset_invalidates_existing_session(client: TestClient, db_session: Session) -> None:
    creds = _register(client)
    me = client.get("/api/me")
    assert me.status_code == 200

    reset_req = client.post("/api/auth/password-reset/request", json={"email": creds["email"]})
    assert reset_req.status_code == 200

    from app.core.security import hash_reset_token
    from app.models.tables import PasswordResetToken
    from app.services.email_sender import get_email_sender

    sender = get_email_sender()
    assert sender.outbox, "development sender should record the reset token"
    raw_token = sender.outbox[-1]["token"]
    stored = db_session.query(PasswordResetToken).filter(
        PasswordResetToken.token_hash == hash_reset_token(raw_token)
    ).one()
    assert stored.used_at is None

    confirm = client.post(
        "/api/auth/password-reset/confirm",
        json={"token": raw_token, "password": "BrandNewPass!2026"},
    )
    assert confirm.status_code == 200, confirm.text

    stale = client.get("/api/me")
    assert stale.status_code == 401

    login = client.post(
        "/api/auth/login",
        json={"email": creds["email"], "password": "BrandNewPass!2026"},
    )
    assert login.status_code == 200, login.text
    assert client.get("/api/me").status_code == 200


def test_password_change_invalidates_other_sessions(client: TestClient) -> None:
    creds = _register(client, email="change.user@finsight.dev")
    first_cookie = client.cookies.get("finsight_access_token")
    assert first_cookie

    change = client.post(
        "/api/auth/password/change",
        json={"currentPassword": creds["password"], "newPassword": "ChangedPass!2026"},
    )
    assert change.status_code == 200, change.text

    # Previous token must fail even if a client still presents it.
    client.cookies.clear()
    stale = client.get("/api/me", headers={"Authorization": f"Bearer {first_cookie}"})
    assert stale.status_code == 401

    login = client.post(
        "/api/auth/login",
        json={"email": creds["email"], "password": "ChangedPass!2026"},
    )
    assert login.status_code == 200, login.text
    assert client.get("/api/me").status_code == 200


def test_export_and_delete_account(client: TestClient, db_session: Session) -> None:
    creds = _register(client, email="export.user@finsight.dev")

    export = client.get("/api/account/export")
    assert export.status_code == 200, export.text
    payload = export.json()
    assert payload["user"]["email"] == creds["email"]
    assert "hashedPassword" not in payload["user"]
    assert "totpSecret" not in payload["user"]
    assert "findings" in payload
    assert "scans" in payload

    bad = client.post("/api/account/delete", json={"password": "wrong-password"})
    assert bad.status_code == 401

    deleted = client.post("/api/account/delete", json={"password": creds["password"]})
    assert deleted.status_code == 200, deleted.text
    assert client.get("/api/me").status_code == 401
    remaining = db_session.query(User).filter(User.email == creds["email"]).one_or_none()
    assert remaining is None


def test_google_only_user_can_set_password_and_delete_with_email(
    client: TestClient, db_session: Session
) -> None:
    from app.repositories.user_repository import UserRepository

    user = UserRepository(db_session).create_user(
        email="google.only.selfserve@finsight.dev",
        hashed_password=None,
        full_name="Google Only Self Serve",
        google_sub="google-selfserve-sub",
    )
    db_session.commit()

    from app.services.auth_service import AuthService

    session = AuthService(db_session)._issue_session(user)
    assert session.accessToken
    client.cookies.set("finsight_access_token", session.accessToken)

    me = client.get("/api/me")
    assert me.status_code == 200, me.text
    assert me.json()["hasPassword"] is False

    changed = client.post(
        "/api/auth/password/change",
        json={"currentPassword": "", "newPassword": "GoogleSetPass!2026"},
    )
    assert changed.status_code == 200, changed.text
    assert client.get("/api/me").json()["hasPassword"] is True

    denied = client.post("/api/account/delete", json={"password": "wrong-password"})
    assert denied.status_code == 401

    # After a password is set, deletion requires that password.
    deleted = client.post("/api/account/delete", json={"password": "GoogleSetPass!2026"})
    assert deleted.status_code == 200, deleted.text
    remaining = db_session.query(User).filter(User.email == "google.only.selfserve@finsight.dev").one_or_none()
    assert remaining is None


def test_google_only_user_deletes_with_confirm_email(client: TestClient, db_session: Session) -> None:
    from app.repositories.user_repository import UserRepository
    from app.services.auth_service import AuthService

    user = UserRepository(db_session).create_user(
        email="google.only.delete@finsight.dev",
        hashed_password=None,
        full_name="Google Only Delete",
        google_sub="google-delete-sub",
    )
    db_session.commit()
    session = AuthService(db_session)._issue_session(user)
    client.cookies.set("finsight_access_token", session.accessToken)

    bad = client.post("/api/account/delete", json={"confirmEmail": "other@finsight.dev"})
    assert bad.status_code == 401

    deleted = client.post(
        "/api/account/delete",
        json={"confirmEmail": "google.only.delete@finsight.dev"},
    )
    assert deleted.status_code == 200, deleted.text
    remaining = db_session.query(User).filter(User.email == "google.only.delete@finsight.dev").one_or_none()
    assert remaining is None
