"""Add scan_finding_snapshots table for historical scan comparisons

Revision ID: 0002_scan_finding_snapshots
Revises: 0001_initial_schema
Create Date: 2026-12-26 16:12:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0002_scan_finding_snapshots"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "scan_finding_snapshots",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("scan_id", sa.Uuid(), sa.ForeignKey("scans.id", ondelete="CASCADE"), nullable=False),
        sa.Column("finding_id", sa.Uuid(), sa.ForeignKey("findings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rule_id", sa.String(length=64), nullable=False),
        sa.Column("resource_id", sa.String(length=128), nullable=False),
        sa.Column("status_at_scan", sa.String(length=20), nullable=False),
        sa.Column("savings_monthly_usd", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("scan_id", "finding_id", name="uq_scan_finding_snapshot"),
    )
    op.create_index("ix_scan_finding_snapshots_scan_id", "scan_finding_snapshots", ["scan_id"])


def downgrade() -> None:
    op.drop_index("ix_scan_finding_snapshots_scan_id", table_name="scan_finding_snapshots")
    op.drop_table("scan_finding_snapshots")
