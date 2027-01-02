from datetime import datetime, timedelta, timezone

import pyotp
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.tables import PasswordResetToken, User
from app.repositories.user_repository import UserRepository
from app.services.email_sender import get_email_sender


def _register_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "email": "new.user@finsight.dev",
        "password": "RegisterPass!2026",
        "fullName": "New User",
        "role": "Cloud FinOps Engineer",
    }
    payload.update(overrides)
    return payload


def test_register_creates_user_sets_cookie_and_returns_auth_user(
    client: TestClient, db_session: Session
) -> None:
    resp = client.post("/api/auth/register", json=_register_payload())
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["user"]["email"] == "new.user@finsight.dev"
    assert body["user"]["fullName"] == "New User"
    assert body["mfaRequired"] is False
    assert isinstance(body["accessToken"], str)
    assert len(body["accessToken"]) > 20
    assert "finsight_access_token=" in resp.headers.get("set-cookie", "")

    me = client.get("/api/me")
    assert me.status_code == 200
    assert me.json()["email"] == "new.user@finsight.dev"

    stored = db_session.query(User).filter(User.email == "new.user@finsight.dev").one()
    assert stored.hashed_password != "RegisterPass!2026"


def test_register_duplicate_email_returns_409(client: TestClient, db_session: Session) -> None:
    UserRepository(db_session).create_user(
        email="taken@finsight.dev",
        hashed_password=hash_password("TakenPass!2026"),
        full_name="Taken User",
    )
    resp = client.post(
        "/api/auth/register",
        json=_register_payload(email="taken@finsight.dev"),
    )
    assert resp.status_code == 409
    assert resp.json()["code"] == "CONFLICT"


def test_password_reset_request_and_confirm_updates_password(
    client: TestClient, db_session: Session
) -> None:
    UserRepository(db_session).create_user(
        email="reset.me@finsight.dev",
        hashed_password=hash_password("OldResetPass!2026"),
        full_name="Reset User",
    )
    sender = get_email_sender()
    sender.outbox.clear()

    request_resp = client.post(
        "/api/auth/password-reset/request",
        json={"email": "reset.me@finsight.dev"},
    )
    assert request_resp.status_code == 200
    assert sender.outbox, "development email sender should record the reset message"
    token = sender.outbox[-1]["token"]
    assert token

    stored = db_session.query(PasswordResetToken).one()
    assert stored.token_hash != token
    assert stored.used_at is None

    confirm = client.post(
        "/api/auth/password-reset/confirm",
        json={"token": token, "password": "NewResetPass!2026"},
    )
    assert confirm.status_code == 200, confirm.text

    old_login = client.post(
        "/api/auth/login",
        json={"email": "reset.me@finsight.dev", "password": "OldResetPass!2026"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/auth/login",
        json={"email": "reset.me@finsight.dev", "password": "NewResetPass!2026"},
    )
    assert new_login.status_code == 200
    assert new_login.json()["user"]["email"] == "reset.me@finsight.dev"


def test_password_reset_rejects_bad_and_expired_tokens(
    client: TestClient, db_session: Session
) -> None:
    user = UserRepository(db_session).create_user(
        email="expired.reset@finsight.dev",
        hashed_password=hash_password("ExpirePass!2026"),
        full_name="Expired Reset",
    )
    bad = client.post(
        "/api/auth/password-reset/confirm",
        json={"token": "not-a-real-reset-token", "password": "WhateverPass!2026"},
    )
    assert bad.status_code == 400
    assert bad.json()["code"] == "BAD_REQUEST"

    from app.core.security import hash_reset_token

    expired = PasswordResetToken(
        user_id=user.id,
        token_hash=hash_reset_token("expired-token-value"),
        expires_at=datetime.now(timezone.utc) - timedelta(minutes=5),
    )
    db_session.add(expired)
    db_session.commit()

    expired_resp = client.post(
        "/api/auth/password-reset/confirm",
        json={"token": "expired-token-value", "password": "WhateverPass!2026"},
    )
    assert expired_resp.status_code == 400
    assert "expired" in expired_resp.json()["detail"].lower() or expired_resp.json()["code"] == "BAD_REQUEST"


def test_password_reset_request_does_not_reveal_unknown_email(client: TestClient) -> None:
    sender = get_email_sender()
    sender.outbox.clear()
    resp = client.post(
        "/api/auth/password-reset/request",
        json={"email": "nobody@finsight.dev"},
    )
    assert resp.status_code == 200
    assert sender.outbox == []


def _login(client: TestClient, email: str, password: str) -> None:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text


def test_totp_mfa_enroll_verify_and_login_requires_second_factor(
    client: TestClient, db_session: Session
) -> None:
    UserRepository(db_session).create_user(
        email="mfa.user@finsight.dev",
        hashed_password=hash_password("MfaUserPass!2026"),
        full_name="MFA User",
    )
    _login(client, "mfa.user@finsight.dev", "MfaUserPass!2026")

    enroll = client.post("/api/auth/mfa/enroll")
    assert enroll.status_code == 200, enroll.text
    secret = enroll.json()["secret"]
    assert enroll.json()["otpauthUrl"].startswith("otpauth://totp/")
    totp = pyotp.TOTP(secret)

    bad_verify = client.post("/api/auth/mfa/verify", json={"totpCode": "000000"})
    assert bad_verify.status_code == 401

    verify = client.post("/api/auth/mfa/verify", json={"totpCode": totp.now()})
    assert verify.status_code == 200, verify.text
    assert verify.json()["mfaEnabled"] is True

    client.post("/api/auth/logout")

    password_only = client.post(
        "/api/auth/login",
        json={"email": "mfa.user@finsight.dev", "password": "MfaUserPass!2026"},
    )
    assert password_only.status_code == 200
    body = password_only.json()
    assert body["mfaRequired"] is True
    assert body["mfaToken"]
    assert not body.get("accessToken")
    assert "finsight_access_token=" not in password_only.headers.get("set-cookie", "")

    wrong = client.post(
        "/api/auth/mfa/login",
        json={"mfaToken": body["mfaToken"], "totpCode": "000000"},
    )
    assert wrong.status_code == 401

    complete = client.post(
        "/api/auth/mfa/login",
        json={"mfaToken": body["mfaToken"], "totpCode": totp.now()},
    )
    assert complete.status_code == 200, complete.text
    assert complete.json()["user"]["email"] == "mfa.user@finsight.dev"
    assert client.get("/api/me").status_code == 200


def test_login_accepts_totp_code_in_single_request(
    client: TestClient, db_session: Session
) -> None:
    user = UserRepository(db_session).create_user(
        email="mfa.inline@finsight.dev",
        hashed_password=hash_password("MfaInline!2026"),
        full_name="MFA Inline",
    )
    secret = pyotp.random_base32()
    user.totp_secret = secret
    user.mfa_enabled = True
    db_session.commit()

    missing = client.post(
        "/api/auth/login",
        json={"email": "mfa.inline@finsight.dev", "password": "MfaInline!2026"},
    )
    assert missing.json()["mfaRequired"] is True

    wrong = client.post(
        "/api/auth/login",
        json={
            "email": "mfa.inline@finsight.dev",
            "password": "MfaInline!2026",
            "totpCode": "111111",
        },
    )
    assert wrong.status_code == 401

    ok = client.post(
        "/api/auth/login",
        json={
            "email": "mfa.inline@finsight.dev",
            "password": "MfaInline!2026",
            "totpCode": pyotp.TOTP(secret).now(),
        },
    )
    assert ok.status_code == 200
    assert ok.json()["mfaRequired"] is False
    assert ok.json()["user"]["email"] == "mfa.inline@finsight.dev"


def test_mfa_disable_requires_password_and_valid_totp(
    client: TestClient, db_session: Session
) -> None:
    user = UserRepository(db_session).create_user(
        email="mfa.disable@finsight.dev",
        hashed_password=hash_password("MfaDisable!2026"),
        full_name="MFA Disable",
    )
    secret = pyotp.random_base32()
    user.totp_secret = secret
    user.mfa_enabled = True
    db_session.commit()

    login = client.post(
        "/api/auth/login",
        json={
            "email": "mfa.disable@finsight.dev",
            "password": "MfaDisable!2026",
            "totpCode": pyotp.TOTP(secret).now(),
        },
    )
    assert login.status_code == 200

    bad = client.post(
        "/api/auth/mfa/disable",
        json={"password": "MfaDisable!2026", "totpCode": "000000"},
    )
    assert bad.status_code == 401

    disabled = client.post(
        "/api/auth/mfa/disable",
        json={"password": "MfaDisable!2026", "totpCode": pyotp.TOTP(secret).now()},
    )
    assert disabled.status_code == 200
    assert disabled.json()["mfaEnabled"] is False

    client.post("/api/auth/logout")
    plain = client.post(
        "/api/auth/login",
        json={"email": "mfa.disable@finsight.dev", "password": "MfaDisable!2026"},
    )
    assert plain.status_code == 200
    assert plain.json()["mfaRequired"] is False
    assert plain.json()["user"]["email"] == "mfa.disable@finsight.dev"
