from collections.abc import Generator

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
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

HIDDEN_PATHS = (
    "/docs",
    "/redoc",
    "/openapi.json",
    "/debug",
    "/admin",
    "/mock",
    "/api/debug",
    "/api/admin",
    "/api/mock",
    "/api/test",
    "/metrics",
)


def _production_client(
    monkeypatch: pytest.MonkeyPatch, db_session: Session
) -> Generator[TestClient, None, None]:
    for key, value in PRODUCTION_ENV.items():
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
        headers={"Origin": PRODUCTION_ENV["CORS_ORIGINS"]},
    ) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_production_hides_docs_debug_admin_and_mock_routes(
    monkeypatch: pytest.MonkeyPatch, db_session: Session
) -> None:
    for client in _production_client(monkeypatch, db_session):
        for path in HIDDEN_PATHS:
            response = client.get(path)
            assert response.status_code == 404, path
