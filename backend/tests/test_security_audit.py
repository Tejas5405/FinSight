from collections.abc import Generator
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
import pyotp
import pytest
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import build_engine, get_db
from app.core.rate_limit import limiter
from app.core.security import hash_password
from app.models.tables import User
from app.repositories.user_repository import UserRepository
from app.services.email_sender import get_email_sender
from main import create_app

PRODUCTION_ENV = {
    "APP_ENV": "production",
    "DATABASE_URL": "postgresql+psycopg://finsight_app:strongpass@pg.internal:5432/finsight",
    "JWT_SECRET": "prod-super-strong-random-signing-secret-64-chars-long-value",
    "AWS_ROLE_ARN": "arn:aws:iam::123456789012:role/FinSightReadOnly",
    "AWS_EXTERNAL_ID": "finsight-ext-prod-01",
    "AI_PROVIDER": "none",
    "AI_API_KEY": "",
    "CORS_ORIGINS": "https://finsight-frontend-ashy.vercel.app",
    "COOKIE_SECURE": "true",
    "TRUSTED_HOSTS": "testserver",
}


def _prod_client(
    monkeypatch: pytest.MonkeyPatch,
    db_session: Session,
    extra_env: dict[str, str] | None = None,
) -> Generator[TestClient, None, None]:
    env = {**PRODUCTION_ENV, **(extra_env or {})}
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    monkeypatch.setattr("main.wait_for_database", lambda *_args, **_kwargs: None)

    app = create_app()

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(
        app,
        base_url="https://testserver",
        headers={"Origin": env["CORS_ORIGINS"]},
        raise_server_exceptions=False,
    ) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_totp_secret_is_encrypted_at_rest_and_verification_still_works(
    client: TestClient, db_session: Session
) -> None:
    UserRepository(db_session).create_user(
        email="totp.encrypt@finsight.dev",
        hashed_password=hash_password("TotpEncrypt!2026"),
        full_name="TOTP Encrypt",
    )
    login = client.post(
        "/api/auth/login",
        json={"email": "totp.encrypt@finsight.dev", "password": "TotpEncrypt!2026"},
    )
    assert login.status_code == 200, login.text

    enroll = client.post("/api/auth/mfa/enroll")
    assert enroll.status_code == 200, enroll.text
    raw_secret = enroll.json()["secret"]
    assert raw_secret

    stored = db_session.query(User).filter(User.email == "totp.encrypt@finsight.dev").one()
    db_session.refresh(stored)
    assert stored.totp_secret is not None
    assert stored.totp_secret != raw_secret

    verify = client.post("/api/auth/mfa/verify", json={"totpCode": pyotp.TOTP(raw_secret).now()})
    assert verify.status_code == 200, verify.text
    assert verify.json()["mfaEnabled"] is True

    client.post("/api/auth/logout")
    complete = client.post(
        "/api/auth/login",
        json={
            "email": "totp.encrypt@finsight.dev",
            "password": "TotpEncrypt!2026",
            "totpCode": pyotp.TOTP(raw_secret).now(),
        },
    )
    assert complete.status_code == 200, complete.text
    assert complete.json()["user"]["email"] == "totp.encrypt@finsight.dev"


def test_login_and_register_json_omit_access_token(client: TestClient, db_session: Session) -> None:
    register = client.post(
        "/api/auth/register",
        json={
            "email": "cookie.only@finsight.dev",
            "password": "CookieOnly!2026",
            "fullName": "Cookie Only",
            "role": "Cloud FinOps Engineer",
        },
    )
    assert register.status_code == 200, register.text
    register_body = register.json()
    assert "accessToken" not in register_body
    assert register_body["user"]["email"] == "cookie.only@finsight.dev"
    assert "finsight_access_token=" in register.headers.get("set-cookie", "")

    client.post("/api/auth/logout")
    login = client.post(
        "/api/auth/login",
        json={"email": "cookie.only@finsight.dev", "password": "CookieOnly!2026"},
    )
    assert login.status_code == 200, login.text
    assert "accessToken" not in login.json()
    assert login.json()["user"]["email"] == "cookie.only@finsight.dev"
    assert client.get("/api/me").status_code == 200


def test_register_existing_email_returns_generic_success_without_duplicate(
    client: TestClient, db_session: Session
) -> None:
    payload = {
        "email": "taken.enum@finsight.dev",
        "password": "TakenEnum!2026",
        "fullName": "Taken Enum",
        "role": "Cloud FinOps Engineer",
    }
    first = client.post("/api/auth/register", json=payload)
    assert first.status_code == 200, first.text
    assert first.json()["user"]["email"] == "taken.enum@finsight.dev"

    client.post("/api/auth/logout")
    duplicate = client.post(
        "/api/auth/register",
        json={**payload, "fullName": "Someone Else", "password": "DifferentPass!2026"},
    )
    assert duplicate.status_code == 200, duplicate.text
    body = duplicate.json()
    assert body.get("user") in (None, {})
    assert "accessToken" not in body
    assert "already exists" not in str(body).lower()
    assert db_session.query(User).filter(User.email == "taken.enum@finsight.dev").count() == 1
    stored = db_session.query(User).filter(User.email == "taken.enum@finsight.dev").one()
    assert stored.full_name == "Taken Enum"


def test_password_reset_request_same_response_whether_or_not_email_exists(
    client: TestClient, db_session: Session
) -> None:
    UserRepository(db_session).create_user(
        email="exists.reset@finsight.dev",
        hashed_password=hash_password("ExistsReset!2026"),
        full_name="Exists Reset",
    )
    known = client.post(
        "/api/auth/password-reset/request",
        json={"email": "exists.reset@finsight.dev"},
    )
    unknown = client.post(
        "/api/auth/password-reset/request",
        json={"email": "missing.reset@finsight.dev"},
    )
    assert known.status_code == 200
    assert unknown.status_code == 200
    assert known.json() == unknown.json()
    assert "devResetToken" not in known.json()
    assert "devResetToken" not in unknown.json()


def test_password_reset_email_sends_via_resend_when_configured(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    UserRepository(db_session).create_user(
        email="resend.user@finsight.dev",
        hashed_password=hash_password("ResendUser!2026"),
        full_name="Resend User",
    )
    monkeypatch.setenv("RESEND_API_KEY", "re_test_key")
    monkeypatch.setenv("EMAIL_FROM", "FinSight <noreply@finsight.dev>")
    monkeypatch.setenv("FRONTEND_URL", "https://finsight-frontend-ashy.vercel.app")
    get_settings.cache_clear()

    captured: dict[str, object] = {}

    class FakeResponse:
        status_code = 200

        def raise_for_status(self) -> None:
            return None

    class FakeClient:
        def __init__(self, *args: object, **kwargs: object) -> None:
            pass

        def __enter__(self) -> "FakeClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def post(self, url: str, **kwargs: object) -> FakeResponse:
            captured["url"] = url
            captured["kwargs"] = kwargs
            return FakeResponse()

        def close(self) -> None:
            return None

    monkeypatch.setattr("app.services.email_sender.httpx.Client", FakeClient)

    resp = client.post(
        "/api/auth/password-reset/request",
        json={"email": "resend.user@finsight.dev"},
    )
    assert resp.status_code == 200, resp.text
    assert captured["url"] == "https://api.resend.com/emails"
    payload = captured["kwargs"]["json"]  # type: ignore[index]
    assert payload["from"] == "FinSight <noreply@finsight.dev>"
    assert payload["to"] == ["resend.user@finsight.dev"]
    body_text = payload.get("text") or payload.get("html") or ""
    assert "https://finsight-frontend-ashy.vercel.app/reset-password?token=" in body_text
    token = body_text.split("token=", 1)[1].split()[0].strip()
    assert token
    assert token not in resp.text


def test_password_reset_email_does_not_send_when_resend_unset(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    UserRepository(db_session).create_user(
        email="nosend.user@finsight.dev",
        hashed_password=hash_password("NoSendUser!2026"),
        full_name="No Send User",
    )
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.delenv("EMAIL_FROM", raising=False)
    get_settings.cache_clear()

    constructed = MagicMock()
    monkeypatch.setattr("app.services.email_sender.httpx.Client", constructed)

    resp = client.post(
        "/api/auth/password-reset/request",
        json={"email": "nosend.user@finsight.dev"},
    )
    assert resp.status_code == 200, resp.text
    constructed.assert_not_called()
    assert "devResetToken" not in resp.json()


def test_production_ready_returns_only_status_and_database_flag(
    monkeypatch: pytest.MonkeyPatch, db_session: Session
) -> None:
    for client in _prod_client(monkeypatch, db_session):
        ready = client.get("/health/ready")
        assert ready.status_code == 200, ready.text
        body = ready.json()
        assert set(body) <= {"status", "database"}
        assert body["status"] in {"ready", "ok"}
        assert body["database"] in {"ok", "connected", True}
        assert "awsRoleConfigured" not in body
        assert "aiKeyConfigured" not in body
        assert "aiProviderMode" not in body
        assert "environment" not in body


def test_production_startup_requires_trusted_hosts(monkeypatch: pytest.MonkeyPatch) -> None:
    base = {
        "APP_ENV": "production",
        "DATABASE_URL": "postgresql+psycopg://finsight_app:strongpass@pg.internal:5432/finsight",
        "JWT_SECRET": "prod-super-strong-random-signing-secret-64-chars-long-value",
        "AWS_ROLE_ARN": "arn:aws:iam::123456789012:role/FinSightReadOnly",
        "AWS_EXTERNAL_ID": "finsight-ext-prod-01",
        "AI_PROVIDER": "none",
        "CORS_ORIGINS": "https://finsight.example.com",
        "COOKIE_SECURE": True,
        "TRUSTED_HOSTS": "",
    }
    empty_hosts = Settings(**base)
    with pytest.raises(ValueError, match="TRUSTED_HOSTS"):
        empty_hosts.validate_startup_config()

    Settings(**{**base, "TRUSTED_HOSTS": "finsight-backend-f2rq.onrender.com"}).validate_startup_config()
    Settings(
        **{**base, "TRUSTED_HOSTS": "", "RENDER_EXTERNAL_HOSTNAME": "finsight-backend-f2rq.onrender.com"}
    ).validate_startup_config()


def test_production_unhandled_error_is_generic_json_with_request_id(
    monkeypatch: pytest.MonkeyPatch, db_session: Session
) -> None:
    for client in _prod_client(monkeypatch, db_session):

        def boom(*_args: object, **_kwargs: object) -> None:
            raise RuntimeError("secret-db-password-and-stack-trace")

        monkeypatch.setattr(db_session, "execute", boom)
        resp = client.get("/health", headers={"X-Request-ID": "req_prod_500"})
        assert resp.status_code == 500
        body = resp.json()
        dumped = str(body)
        assert "secret-db-password-and-stack-trace" not in dumped
        assert "RuntimeError" not in dumped
        assert "Traceback" not in dumped
        assert body.get("requestId") == "req_prod_500" or body.get("request_id") == "req_prod_500"
        assert resp.headers.get("x-request-id") == "req_prod_500"


def test_sqlalchemy_engine_picks_up_pool_env_vars(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DB_POOL_SIZE", "4")
    monkeypatch.setenv("DB_MAX_OVERFLOW", "2")
    monkeypatch.setenv("DB_POOL_PRE_PING", "true")
    monkeypatch.setenv("DB_POOL_RECYCLE", "180")
    get_settings.cache_clear()

    engine = build_engine("postgresql+psycopg://u:p@localhost:5432/finsight")
    try:
        assert engine.pool.size() == 4
        assert engine.pool._max_overflow == 2  # noqa: SLF001
        assert engine.pool._pre_ping is True  # noqa: SLF001
        assert engine.pool._recycle == 180  # noqa: SLF001
    finally:
        engine.dispose()


def test_auth_endpoints_return_429_after_limit(client: TestClient, db_session: Session) -> None:
    limiter.reset()
    try:
        UserRepository(db_session).create_user(
            email="limit.user@finsight.dev",
            hashed_password=hash_password("LimitUser!2026"),
            full_name="Limit User",
        )
        login_statuses = [
            client.post(
                "/api/auth/login",
                json={"email": "limit.user@finsight.dev", "password": "wrong-password"},
            ).status_code
            for _ in range(21)
        ]
        assert login_statuses[:20] == [401] * 20
        assert login_statuses[20] == 429

        limiter.reset()
        register_statuses = [
            client.post(
                "/api/auth/register",
                json={
                    "email": f"limit.reg.{index}@finsight.dev",
                    "password": "LimitReg!2026",
                    "fullName": "Limit Register",
                    "role": "Cloud FinOps Engineer",
                },
            ).status_code
            for index in range(11)
        ]
        assert register_statuses[:10] == [200] * 10
        assert register_statuses[10] == 429

        limiter.reset()
        reset_req_statuses = [
            client.post(
                "/api/auth/password-reset/request",
                json={"email": "nobody.limit@finsight.dev"},
            ).status_code
            for _ in range(6)
        ]
        assert reset_req_statuses[:5] == [200] * 5
        assert reset_req_statuses[5] == 429

        limiter.reset()
        confirm_statuses = [
            client.post(
                "/api/auth/password-reset/confirm",
                json={"token": "not-a-real-reset-token", "password": "WhateverPass!2026"},
            ).status_code
            for _ in range(11)
        ]
        assert confirm_statuses[:10] == [400] * 10
        assert confirm_statuses[10] == 429

        limiter.reset()
        login_ok = client.post(
            "/api/auth/login",
            json={"email": "limit.user@finsight.dev", "password": "LimitUser!2026"},
        )
        assert login_ok.status_code == 200, login_ok.text
        enroll = client.post("/api/auth/mfa/enroll")
        secret = enroll.json()["secret"]
        verify_ok = client.post("/api/auth/mfa/verify", json={"totpCode": pyotp.TOTP(secret).now()})
        assert verify_ok.status_code == 200, verify_ok.text

        limiter.reset()
        totp_statuses = [
            client.post("/api/auth/mfa/verify", json={"totpCode": "000000"}).status_code
            for _ in range(11)
        ]
        assert totp_statuses[:10] == [401] * 10
        assert totp_statuses[10] == 429
    finally:
        limiter.reset()
        get_email_sender()
