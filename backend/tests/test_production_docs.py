from collections.abc import Generator

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from main import create_app

DOC_PATHS = ("/docs", "/redoc", "/openapi.json")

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


def _client_for_env(
    monkeypatch: pytest.MonkeyPatch,
    db_session: Session,
    env: dict[str, str],
) -> Generator[TestClient, None, None]:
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
        headers={"Origin": env.get("CORS_ORIGINS", "http://localhost:3000")},
    ) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_production_disables_docs_redoc_and_openapi(
    monkeypatch: pytest.MonkeyPatch, db_session: Session
) -> None:
    for client in _client_for_env(monkeypatch, db_session, PRODUCTION_ENV):
        for path in DOC_PATHS:
            response = client.get(path)
            assert response.status_code == 404, path


def test_development_keeps_docs_redoc_and_openapi(
    monkeypatch: pytest.MonkeyPatch, db_session: Session
) -> None:
    env = {
        "APP_ENV": "development",
        "CORS_ORIGINS": "http://localhost:3000",
        "AI_PROVIDER": "none",
    }
    for client in _client_for_env(monkeypatch, db_session, env):
        for path in DOC_PATHS:
            response = client.get(path)
            assert response.status_code == 200, path
