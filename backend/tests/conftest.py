from collections.abc import Generator
import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

# Avoid production-style DB wait retries during TestClient lifespan.
os.environ.setdefault("APP_ENV", "test")

from app.core.config import get_settings
from app.core.database import Base, get_db
from main import create_app


@pytest.fixture(autouse=True)
def _reset_settings_cache() -> Generator[None, None, None]:
    from app.core.usage_caps import reset_usage_caps

    get_settings.cache_clear()
    reset_usage_caps()
    yield
    get_settings.cache_clear()
    reset_usage_caps()


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client(db_session: Session) -> Generator[TestClient, None, None]:
    app = create_app()

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(
        app,
        base_url="https://testserver",
        headers={"Origin": "http://localhost:3000"},
    ) as test_client:
        yield test_client
    app.dependency_overrides.clear()
