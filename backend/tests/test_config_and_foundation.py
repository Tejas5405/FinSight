from fastapi.testclient import TestClient
import pytest

from app.core.config import Settings
from app.core.database import normalize_database_url


def test_settings_supports_all_phase1_env_vars(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "staging")
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://u:p@db.internal:5432/finsight")
    monkeypatch.setenv("JWT_SECRET", "x" * 40)
    monkeypatch.setenv("JWT_EXPIRY", "90")
    monkeypatch.setenv("AWS_REGION", "us-west-2")
    monkeypatch.setenv("AWS_ROLE_ARN", "arn:aws:iam::123456789012:role/FinSightReadOnly")
    monkeypatch.setenv("AWS_EXTERNAL_ID", "finsight-ext-staging-99")
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("AI_API_KEY", "test-ai-key-value")
    monkeypatch.setenv("AI_MODEL", "gemini-2.5-flash")
    monkeypatch.setenv("CORS_ORIGINS", "https://app.finsight.example")

    cfg = Settings()
    assert cfg.app_env == "staging"
    assert cfg.jwt_expiry == 90
    assert cfg.aws_region == "us-west-2"
    assert cfg.aws_role_arn.endswith(":role/FinSightReadOnly")
    assert cfg.aws_external_id == "finsight-ext-staging-99"
    assert cfg.ai_provider == "gemini"
    assert cfg.ai_model == "gemini-2.5-flash"
    assert cfg.cors_origin_list == ["https://app.finsight.example"]
    cfg.validate_startup_config()


def test_production_config_validation_enforces_strict_security() -> None:
    base_prod = {
        "APP_ENV": "production",
        "DATABASE_URL": "postgresql+psycopg://finsight_app:strongpass@pg.internal:5432/finsight",
        "JWT_SECRET": "prod-super-strong-random-signing-secret-64-chars-long-value",
        "JWT_EXPIRY": 60,
        "AWS_REGION": "us-east-1",
        "AWS_ROLE_ARN": "arn:aws:iam::123456789012:role/FinSightReadOnly",
        "AWS_EXTERNAL_ID": "finsight-ext-prod-01",
        "AI_PROVIDER": "gemini",
        "AI_API_KEY": "real-api-key-value",
        "AI_MODEL": "gemini-2.5-flash",
        "CORS_ORIGINS": "https://finsight.example.com",
        "COOKIE_SECURE": True,
        "TRUSTED_HOSTS": "api.finsight.example",
    }
    Settings(**base_prod).validate_startup_config()

    # Placeholder or short JWT secret rejected
    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(**{**base_prod, "JWT_SECRET": "dev-only-short"}).validate_startup_config()

    # SQLite in production rejected
    with pytest.raises(ValueError, match="PostgreSQL"):
        Settings(**{**base_prod, "DATABASE_URL": "sqlite:///prod.db"}).validate_startup_config()

    # Wildcard CORS rejected
    with pytest.raises(ValueError, match="wildcard"):
        Settings(**{**base_prod, "CORS_ORIGINS": "*"}).validate_startup_config()

    # Disabled Secure cookie rejected
    with pytest.raises(ValueError, match="COOKIE_SECURE"):
        Settings(**{**base_prod, "COOKIE_SECURE": False}).validate_startup_config()

    # Missing AWS Role ARN rejected
    with pytest.raises(ValueError, match="AWS_ROLE_ARN"):
        Settings(**{**base_prod, "AWS_ROLE_ARN": ""}).validate_startup_config()

    # Missing AI key when provider enabled rejected, but AI_PROVIDER=none allowed
    with pytest.raises(ValueError, match="AI_API_KEY"):
        Settings(**{**base_prod, "AI_API_KEY": ""}).validate_startup_config()
    Settings(**{**base_prod, "AI_PROVIDER": "none", "AI_API_KEY": ""}).validate_startup_config()


def test_health_endpoint_and_consistent_error_responses(client: TestClient) -> None:
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["database"] == "connected"
    assert "X-Request-ID" in health.headers

    # Validation error returns standardized ErrorResponse shape
    bad_login = client.post("/api/auth/login", json={"email": "not-an-email"})
    assert bad_login.status_code == 422
    err = bad_login.json()
    assert err["code"] == "VALIDATION_ERROR"
    assert err["where"] == "/api/auth/login"
    assert err["retryable"] is False
    assert "detail" in err


def test_normalize_database_url_and_trusted_hosts() -> None:
    assert (
        normalize_database_url("postgres://u:p@ep-cool.neon.tech/neondb?sslmode=require")
        == "postgresql+psycopg://u:p@ep-cool.neon.tech/neondb?sslmode=require"
    )
    assert (
        normalize_database_url("postgresql://u:p@ep-cool.neon.tech/neondb?sslmode=require")
        == "postgresql+psycopg://u:p@ep-cool.neon.tech/neondb?sslmode=require"
    )
    assert (
        normalize_database_url("postgresql+psycopg://u:p@host:5432/db")
        == "postgresql+psycopg://u:p@host:5432/db"
    )
    assert (
        normalize_database_url("postgresql://u:p@ep-cool.neon.tech/neondb")
        == "postgresql+psycopg://u:p@ep-cool.neon.tech/neondb?sslmode=require"
    )
    assert normalize_database_url("sqlite:///./test.db") == "sqlite:///./test.db"

    cfg = Settings(
        APP_ENV="production",
        DATABASE_URL="postgres://finsight_app:strongpass@ep-cool.neon.tech/neondb?sslmode=require",
        JWT_SECRET="prod-super-strong-random-signing-secret-64-chars-long-value",
        AWS_ROLE_ARN="arn:aws:iam::123456789012:role/FinSightReadOnly",
        AWS_EXTERNAL_ID="finsight-ext-prod-01",
        AI_PROVIDER="none",
        CORS_ORIGINS="https://finsight.vercel.app",
        COOKIE_SECURE=True,
        TRUSTED_HOSTS="finsight-backend.onrender.com, api.finsight.example",
    )
    cfg.validate_startup_config()
    assert cfg.trusted_host_list == ["finsight-backend.onrender.com", "api.finsight.example"]


def test_empty_cors_origins_fail_fast_with_actionable_message() -> None:
    """Empty CORS_ORIGINS must hard-fail: CSRF cookie mutations use the same allowlist."""
    empty = Settings(CORS_ORIGINS="")
    with pytest.raises(ValueError, match=r"CORS_ORIGINS") as empty_exc:
        empty.validate_startup_config()
    message = str(empty_exc.value)
    assert "https://" in message
    assert "frontend origin" in message.lower()
    assert "CSRF" in message
    assert "sync:false" in message
    assert "dashboard" in message.lower()

    blank = Settings(CORS_ORIGINS="  ,  , ")
    with pytest.raises(ValueError, match=r"CORS_ORIGINS"):
        blank.validate_startup_config()


def test_trusted_hosts_default_to_render_external_hostname(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("RENDER_EXTERNAL_HOSTNAME", "finsight-backend-f2rq.onrender.com")

    unset = Settings(
        CORS_ORIGINS="https://finsight.vercel.app",
        TRUSTED_HOSTS="",
    )
    assert unset.trusted_host_list == ["finsight-backend-f2rq.onrender.com"]

    explicit = Settings(
        CORS_ORIGINS="https://finsight.vercel.app",
        TRUSTED_HOSTS="api.finsight.example",
    )
    assert explicit.trusted_host_list == ["api.finsight.example"]

    monkeypatch.delenv("RENDER_EXTERNAL_HOSTNAME", raising=False)
    no_render = Settings(
        CORS_ORIGINS="https://finsight.vercel.app",
        TRUSTED_HOSTS="",
    )
    assert no_render.trusted_host_list == []
