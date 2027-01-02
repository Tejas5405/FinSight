"""Add session token_version and findings list/filter indexes.

Revision ID: 0005_session_version_and_indexes
Revises: 0004_encrypt_totp_secrets
Create Date: 2027-01-02 20:10:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0005_session_version_and_indexes"
down_revision = "0004_encrypt_totp_secrets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(
            sa.Column("token_version", sa.Integer(), nullable=False, server_default="0")
        )

    op.create_index("ix_findings_user_savings", "findings", ["user_id", "savings_monthly_usd"])
    op.create_index("ix_findings_user_detected", "findings", ["user_id", "detected_at"])
    op.create_index("ix_findings_user_service", "findings", ["user_id", "aws_service"])
    op.create_index("ix_findings_user_region", "findings", ["user_id", "region"])
    op.create_index("ix_findings_user_rule", "findings", ["user_id", "rule_id"])
    op.create_index(
        "uq_scans_one_running_per_user",
        "scans",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'running'"),
        sqlite_where=sa.text("status = 'running'"),
    )


def downgrade() -> None:
    op.drop_index("uq_scans_one_running_per_user", table_name="scans")
    op.drop_index("ix_findings_user_rule", table_name="findings")
    op.drop_index("ix_findings_user_region", table_name="findings")
    op.drop_index("ix_findings_user_service", table_name="findings")
    op.drop_index("ix_findings_user_detected", table_name="findings")
    op.drop_index("ix_findings_user_savings", table_name="findings")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("token_version")
