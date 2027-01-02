from datetime import datetime, timedelta, timezone
from typing import Any

import pyotp
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.rate_limit import limiter
from app.core.security import hash_password
from app.models.tables import User
from app.repositories.user_repository import UserRepository
from app.services.email_sender import get_email_sender

GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com"
GENERIC_GOOGLE_ERROR = "Unable to sign in with Google"


def _google_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "iss": "https://accounts.google.com",
        "aud": GOOGLE_CLIENT_ID,
        "sub": "google-sub-123",
        "email": "google.user@finsight.dev",
        "email_verified": True,
        "name": "Google User",
        "exp": int((datetime.now(timezone.utc) + timedelta(hours=1)).timestamp()),
    }
    payload.update(overrides)
    return payload


@pytest.fixture()
def google_client_id(monkeypatch: pytest.MonkeyPatch) -> str:
    monkeypatch.setenv("GOOGLE_CLIENT_ID", GOOGLE_CLIENT_ID)
    from app.core.config import get_settings

    get_settings.cache_clear()
    return GOOGLE_CLIENT_ID


def _mock_verify(monkeypatch: pytest.MonkeyPatch, payload: dict[str, Any] | Exception) -> None:
    def fake_verify(credential: str, request: object, audience: str) -> dict[str, Any]:
        _ = credential, request
        if audience != GOOGLE_CLIENT_ID:
            raise ValueError("Token has wrong audience")
        if isinstance(payload, Exception):
            raise payload
        return payload

    monkeypatch.setattr(
        "app.services.google_auth.id_token.verify_oauth2_token",
        fake_verify,
    )


def test_auth_config_reports_google_disabled_when_client_id_unset(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    from app.core.config import get_settings

    get_settings.cache_clear()
    resp = client.get("/api/auth/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["google_enabled"] is False


def test_auth_config_reports_google_enabled_when_client_id_set(
    client: TestClient, google_client_id: str
) -> None:
    _ = google_client_id
    resp = client.get("/api/auth/config")
    assert resp.status_code == 200, resp.text
    assert resp.json()["google_enabled"] is True


def test_google_login_unset_client_id_returns_503(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    from app.core.config import get_settings

    get_settings.cache_clear()
    resp = client.post("/api/auth/google", json={"credential": "any-token"})
    assert resp.status_code == 503
    assert "not configured" in resp.json()["detail"].lower()


def test_google_login_valid_token_creates_user_and_sets_cookie(
    client: TestClient,
    db_session: Session,
    google_client_id: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _ = google_client_id
    _mock_verify(monkeypatch, _google_payload())

    resp = client.post("/api/auth/google", json={"credential": "valid-google-id-token"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "accessToken" not in body
    assert body["mfaRequired"] is False
    assert body["user"]["email"] == "google.user@finsight.dev"
    assert body["user"]["fullName"] == "Google User"
    assert body["user"]["mode"] == "authenticated"

    set_cookie = resp.headers.get("set-cookie", "")
    assert "finsight_access_token=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "Secure" in set_cookie
    assert "SameSite=lax" in set_cookie

    me = client.get("/api/me")
    assert me.status_code == 200
    assert me.json()["email"] == "google.user@finsight.dev"

    stored = db_session.query(User).filter(User.email == "google.user@finsight.dev").one()
    assert stored.google_sub == "google-sub-123"
    assert stored.hashed_password is None


def test_google_login_existing_email_links_google_sub(
    client: TestClient,
    db_session: Session,
    google_client_id: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _ = google_client_id
    existing = UserRepository(db_session).create_user(
        email="google.user@finsight.dev",
        hashed_password=hash_password("ExistingPass!2026"),
        full_name="Existing User",
    )
    _mock_verify(monkeypatch, _google_payload())

    resp = client.post("/api/auth/google", json={"credential": "valid-google-id-token"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["id"] == str(existing.id)
    assert "finsight_access_token=" in resp.headers.get("set-cookie", "")

    db_session.refresh(existing)
    assert existing.google_sub == "google-sub-123"
    assert existing.hashed_password is not None


def test_google_login_finds_user_by_google_sub(
    client: TestClient,
    db_session: Session,
    google_client_id: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _ = google_client_id
    user = UserRepository(db_session).create_user(
        email="old.email@finsight.dev",
        hashed_password=None,
        full_name="Linked User",
        google_sub="google-sub-123",
    )
    _mock_verify(monkeypatch, _google_payload(email="new.email@finsight.dev"))

    resp = client.post("/api/auth/google", json={"credential": "valid-google-id-token"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["id"] == str(user.id)
    assert resp.json()["user"]["email"] == "old.email@finsight.dev"


@pytest.mark.parametrize(
    ("payload", "verify_error"),
    [
        (_google_payload(aud="wrong-audience.apps.googleusercontent.com"), ValueError("Token has wrong audience")),
        (_google_payload(iss="https://evil.example"), None),
        (_google_payload(email_verified=False), None),
        (_google_payload(exp=int((datetime.now(timezone.utc) - timedelta(minutes=5)).timestamp())), ValueError("Token expired")),
        (None, ValueError("Could not verify token")),
    ],
)
def test_google_login_rejects_invalid_tokens(
    client: TestClient,
    google_client_id: str,
    monkeypatch: pytest.MonkeyPatch,
    payload: dict[str, Any] | None,
    verify_error: Exception | None,
) -> None:
    _ = google_client_id
    if verify_error is not None:
        _mock_verify(monkeypatch, verify_error)
        credential = "bad-token"
    else:
        assert payload is not None
        _mock_verify(monkeypatch, payload)
        credential = "valid-looking-token"

    resp = client.post("/api/auth/google", json={"credential": credential})
    assert resp.status_code == 401, resp.text
    assert resp.json()["detail"] == GENERIC_GOOGLE_ERROR
    assert "finsight_access_token=" not in resp.headers.get("set-cookie", "")


def test_google_login_garbage_token_returns_401(
    client: TestClient, google_client_id: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    _ = google_client_id
    _mock_verify(monkeypatch, ValueError("Wrong number of segments"))
    resp = client.post("/api/auth/google", json={"credential": "not-a-jwt"})
    assert resp.status_code == 401
    assert resp.json()["detail"] == GENERIC_GOOGLE_ERROR


def test_google_login_mfa_user_requires_challenge(
    client: TestClient,
    db_session: Session,
    google_client_id: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _ = google_client_id
    user = UserRepository(db_session).create_user(
        email="google.user@finsight.dev",
        hashed_password=hash_password("MfaGoogle!2026"),
        full_name="MFA Google",
    )
    secret = pyotp.random_base32()
    user.totp_secret = secret
    user.mfa_enabled = True
    db_session.commit()
    _mock_verify(monkeypatch, _google_payload())

    resp = client.post("/api/auth/google", json={"credential": "valid-google-id-token"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["mfaRequired"] is True
    assert body["mfaToken"]
    assert not body.get("user")
    assert "finsight_access_token=" not in resp.headers.get("set-cookie", "")

    complete = client.post(
        "/api/auth/mfa/login",
        json={"mfaToken": body["mfaToken"], "totpCode": pyotp.TOTP(secret).now()},
    )
    assert complete.status_code == 200, complete.text
    assert complete.json()["user"]["email"] == "google.user@finsight.dev"
    assert client.get("/api/me").status_code == 200


def test_google_login_rate_limit_returns_429(
    client: TestClient, google_client_id: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    _ = google_client_id
    _mock_verify(monkeypatch, ValueError("Could not verify token"))
    limiter.reset()
    try:
        statuses = [
            client.post("/api/auth/google", json={"credential": "bad-token"}).status_code
            for _ in range(21)
        ]
        assert statuses[:20] == [401] * 20
        assert statuses[20] == 429
    finally:
        limiter.reset()


def test_password_login_without_password_fails_generically(
    client: TestClient, db_session: Session
) -> None:
    UserRepository(db_session).create_user(
        email="google.only@finsight.dev",
        hashed_password=None,
        full_name="Google Only",
        google_sub="google-only-sub",
    )
    resp = client.post(
        "/api/auth/login",
        json={"email": "google.only@finsight.dev", "password": "AnyPassword!2026"},
    )
    assert resp.status_code == 401
    assert resp.json()["detail"] == "Invalid email or password"


def test_forgot_password_for_google_only_user_is_generic_and_sets_password(
    client: TestClient, db_session: Session
) -> None:
    UserRepository(db_session).create_user(
        email="google.only.reset@finsight.dev",
        hashed_password=None,
        full_name="Google Only Reset",
        google_sub="google-reset-sub",
    )
    sender = get_email_sender()
    sender.outbox.clear()

    missing = client.post(
        "/api/auth/password-reset/request",
        json={"email": "nobody.google@finsight.dev"},
    )
    present = client.post(
        "/api/auth/password-reset/request",
        json={"email": "google.only.reset@finsight.dev"},
    )
    assert missing.status_code == 200
    assert present.status_code == 200
    assert missing.json()["detail"] == present.json()["detail"]
    assert sender.outbox, "reset mail should be issued for a Google-only account"
    token = sender.outbox[-1]["token"]

    confirm = client.post(
        "/api/auth/password-reset/confirm",
        json={"token": token, "password": "NowHasPassword!2026"},
    )
    assert confirm.status_code == 200, confirm.text

    login = client.post(
        "/api/auth/login",
        json={"email": "google.only.reset@finsight.dev", "password": "NowHasPassword!2026"},
    )
    assert login.status_code == 200
    stored = db_session.query(User).filter(User.email == "google.only.reset@finsight.dev").one()
    assert stored.hashed_password is not None
    assert stored.google_sub == "google-reset-sub"
