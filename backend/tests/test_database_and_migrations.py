from pathlib import Path

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import create_engine, inspect

from app.core.seed import DEFAULT_DEV_USER_EMAIL, seed_development_user_and_rules
from app.models.tables import DetectionRule, User

EXPECTED_TABLES = {
    "users",
    "scans",
    "scan_finding_snapshots",
    "findings",
    "finding_evidence",
    "cost_snapshots",
    "pricing_records",
    "remediation_plans",
    "analysis_history",
    "detection_rules",
    "password_reset_tokens",
}


def test_alembic_upgrade_creates_all_nine_tables_and_indexes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_file = tmp_path / "phase1_migration_test.db"
    db_url = f"sqlite:///{db_file}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    backend_dir = Path(__file__).resolve().parent.parent
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))

    command.upgrade(alembic_cfg, "head")

    engine = create_engine(db_url)
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    assert EXPECTED_TABLES.issubset(tables)

    finding_indexes = {idx["name"] for idx in inspector.get_indexes("findings")}
    assert "ix_findings_user_account_status" in finding_indexes
    assert "ix_findings_user_severity" in finding_indexes
    assert "ix_findings_scan_id" in finding_indexes
    assert "ix_findings_user_savings" in finding_indexes
    user_columns = {col["name"] for col in inspector.get_columns("users")}
    assert "google_sub" in user_columns
    assert "token_version" in user_columns

    # Verify clean downgrade + re-upgrade round-trip
    command.downgrade(alembic_cfg, "base")
    tables_after_down = set(inspect(engine).get_table_names())
    assert EXPECTED_TABLES.isdisjoint(tables_after_down)

    command.upgrade(alembic_cfg, "head")
    assert EXPECTED_TABLES.issubset(set(inspect(engine).get_table_names()))


def test_alembic_offline_postgresql_sql_generation(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://finsight:test@localhost:5432/finsight")
    backend_dir = Path(__file__).resolve().parent.parent
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))

    # Compiles full PostgreSQL DDL without error
    command.upgrade(alembic_cfg, "head", sql=True)


def test_dev_seed_command_idempotent_and_blocked_in_production(
    db_session, monkeypatch: pytest.MonkeyPatch
) -> None:
    user, created = seed_development_user_and_rules(db_session)
    assert created is True
    assert user.email == DEFAULT_DEV_USER_EMAIL

    # Idempotent re-run does not duplicate user or rules
    user2, created2 = seed_development_user_and_rules(db_session)
    assert created2 is False
    assert user2.id == user.id
    assert db_session.query(User).count() == 1
    assert db_session.query(DetectionRule).count() == 6

    rule_ids = {r.rule_id for r in db_session.query(DetectionRule).all()}
    assert rule_ids == {
        "ebs_unattached",
        "eip_unassociated",
        "ec2_idle",
        "ec2_stopped_with_volumes",
        "snapshot_old",
        "rds_idle",
    }

    # Verify production guard blocks dev seed
    from app.core.config import get_settings

    monkeypatch.setenv("APP_ENV", "production")
    get_settings.cache_clear()
    with pytest.raises(RuntimeError, match="Refusing to run development seed"):
        seed_development_user_and_rules(db_session)
