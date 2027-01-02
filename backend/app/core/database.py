from collections.abc import Generator
from time import sleep
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings
from app.core.logging import get_structured_logger

logger = get_structured_logger("finsight.db")
PSYCOPG_PREFIX = "postgresql+psycopg://"


class Base(DeclarativeBase):
    pass


def normalize_database_url(raw_url: str) -> str:
    """Ensure managed PostgreSQL URLs use psycopg v3 and Neon-friendly SSL defaults."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = PSYCOPG_PREFIX + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = PSYCOPG_PREFIX + url[len("postgresql://") :]

    if not url.startswith(PSYCOPG_PREFIX):
        return url

    parts = urlsplit(url)
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    host = (parts.hostname or "").lower()
    query_keys = {k.lower() for k in query}
    # Neon Free requires TLS. Local compose Postgres does not; only default Neon hosts.
    if "neon.tech" in host and "sslmode" not in query_keys:
        query["sslmode"] = "require"
    normalized_query = urlencode(query)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, normalized_query, parts.fragment))


def build_engine(database_url: str) -> Engine:
    settings = get_settings()
    normalized = normalize_database_url(database_url)
    if normalized.startswith("sqlite"):
        return create_engine(
            normalized,
            pool_pre_ping=settings.db_pool_pre_ping,
            connect_args={"check_same_thread": False},
        )
    # Neon free + Render free: keep the pool tiny; cold starts reopen connections often.
    return create_engine(
        normalized,
        pool_pre_ping=settings.db_pool_pre_ping,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_recycle=settings.db_pool_recycle,
        pool_timeout=30,
    )


def wait_for_database(
    target_engine: Engine,
    *,
    attempts: int = 12,
    delay_seconds: float = 2.5,
) -> None:
    """Retry DB connectivity for Render free-tier cold starts and Neon wake-ups."""
    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            with target_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            if attempt > 1:
                logger.info(
                    "Database became reachable after retry",
                    extra={"audit_data": {"attempt": attempt}},
                )
            return
        except SQLAlchemyError as exc:
            last_error = exc
            logger.warning(
                "Database not ready; retrying",
                extra={"audit_data": {"attempt": attempt, "attempts": attempts}},
            )
            sleep(delay_seconds)
    raise RuntimeError(
        f"Database not reachable after {attempts} attempts: {last_error}"
    ) from last_error


settings = get_settings()
engine = build_engine(settings.database_url)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
