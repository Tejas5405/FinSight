import os

import pytest
from sqlalchemy import create_engine, text


pytestmark = pytest.mark.skipif(
    os.getenv("FINSIGHT_PG_INTEGRATION") != "1",
    reason="Postgres integration runs only when FINSIGHT_PG_INTEGRATION=1",
)


def test_postgres_select_one_and_migrated_users_table() -> None:
    url = os.environ["DATABASE_URL"]
    engine = create_engine(url)
    with engine.connect() as conn:
        assert conn.execute(text("SELECT 1")).scalar_one() == 1
        tables = {
            row[0]
            for row in conn.execute(
                text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
            )
        }
    assert "users" in tables
    assert "findings" in tables
