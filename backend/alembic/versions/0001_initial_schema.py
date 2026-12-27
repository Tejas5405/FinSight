"""Phase 1 FinSight PostgreSQL foundation schema

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-26 15:55:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("hashed_password", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column("role", sa.String(length=80), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )
    op.create_index("ix_users_email", "users", ["email"])

    op.create_table(
        "pricing_records",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("service", sa.String(length=40), nullable=False),
        sa.Column("region", sa.String(length=32), nullable=False),
        sa.Column("sku_key", sa.String(length=120), nullable=False),
        sa.Column("unit", sa.String(length=32), nullable=False),
        sa.Column("price_usd", sa.Numeric(precision=12, scale=6), nullable=False),
        sa.Column("price_source", sa.String(length=255), nullable=False),
        sa.Column("is_verified", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("retrieved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("service", "region", "sku_key", name="uq_pricing_service_region_sku"),
    )
    op.create_index("ix_pricing_records_service_region", "pricing_records", ["service", "region"])

    op.create_table(
        "detection_rules",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rule_id", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("aws_service", sa.String(length=16), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("default_severity", sa.String(length=20), nullable=False),
        sa.Column("lookback_days", sa.Integer(), nullable=False),
        sa.Column("threshold_label", sa.String(length=200), nullable=False),
        sa.Column("thresholds_json", sa.JSON(), nullable=False),
        sa.Column("formula_description", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "rule_id", name="uq_detection_rule_user_rule_id"),
    )
    op.create_index("ix_detection_rules_user_id", "detection_rules", ["user_id"])

    op.create_table(
        "scans",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", sa.String(length=64), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("progress_stage", sa.String(length=32), nullable=True),
        sa.Column("progress_percent", sa.Integer(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("triggered_by", sa.String(length=120), nullable=False),
        sa.Column("regions", sa.JSON(), nullable=False),
        sa.Column("resources_scanned", sa.Integer(), nullable=False),
        sa.Column("findings_count", sa.Integer(), nullable=False),
        sa.Column("total_monthly_savings_usd", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_scans_user_account_started", "scans", ["user_id", "account_id", "started_at"])
    op.create_index("ix_scans_user_status", "scans", ["user_id", "status"])

    op.create_table(
        "findings",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("scan_id", sa.Uuid(), sa.ForeignKey("scans.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", sa.String(length=64), nullable=False),
        sa.Column("rule_id", sa.String(length=64), nullable=False),
        sa.Column("rule_name", sa.String(length=120), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("severity", sa.String(length=20), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("aws_service", sa.String(length=16), nullable=False),
        sa.Column("region", sa.String(length=32), nullable=False),
        sa.Column("resource_id", sa.String(length=128), nullable=False),
        sa.Column("resource_name", sa.String(length=160), nullable=True),
        sa.Column("resource_type", sa.String(length=120), nullable=False),
        sa.Column("detected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("current_monthly_cost", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("tags", sa.JSON(), nullable=False),
        sa.Column("utilization_series", sa.JSON(), nullable=False),
        sa.Column("savings_monthly_usd", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("savings_formula", sa.Text(), nullable=False),
        sa.Column("savings_inputs", sa.JSON(), nullable=False),
        sa.Column("price_source", sa.String(length=255), nullable=False),
        sa.Column("price_retrieved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("savings_limitations", sa.JSON(), nullable=False),
        sa.Column("confidence", sa.String(length=16), nullable=False),
        sa.Column("explanation_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "account_id", "rule_id", "resource_id", name="uq_user_acc_rule_res"),
    )
    op.create_index("ix_findings_user_account_status", "findings", ["user_id", "account_id", "status"])
    op.create_index("ix_findings_user_severity", "findings", ["user_id", "severity"])
    op.create_index("ix_findings_scan_id", "findings", ["scan_id"])

    op.create_table(
        "finding_evidence",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("finding_id", sa.Uuid(), sa.ForeignKey("findings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("metric", sa.String(length=120), nullable=False),
        sa.Column("value", sa.String(length=255), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("threshold", sa.String(length=120), nullable=True),
        sa.Column("window", sa.String(length=64), nullable=True),
        sa.Column("source", sa.String(length=80), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_finding_evidence_finding_id", "finding_evidence", ["finding_id"])

    op.create_table(
        "cost_snapshots",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", sa.String(length=64), nullable=False),
        sa.Column("range_key", sa.String(length=8), nullable=False),
        sa.Column("period_start", sa.String(length=16), nullable=False),
        sa.Column("period_end", sa.String(length=16), nullable=False),
        sa.Column("total_usd", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column("by_service_json", sa.JSON(), nullable=False),
        sa.Column("daily_json", sa.JSON(), nullable=False),
        sa.Column("previous_json", sa.JSON(), nullable=True),
        sa.Column("monthly_trend_json", sa.JSON(), nullable=False),
        sa.Column("data_fresh_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "account_id", "range_key", name="uq_cost_snapshot_user_acc_range"),
    )
    op.create_index("ix_cost_snapshots_data_fresh_at", "cost_snapshots", ["data_fresh_at"])

    op.create_table(
        "remediation_plans",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("finding_id", sa.Uuid(), sa.ForeignKey("findings.id", ondelete="CASCADE"), unique=True, nullable=False),
        sa.Column("account_id", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("aws_service", sa.String(length=16), nullable=False),
        sa.Column("resource_id", sa.String(length=128), nullable=False),
        sa.Column("region", sa.String(length=32), nullable=False),
        sa.Column("severity", sa.String(length=20), nullable=False),
        sa.Column("monthly_savings_usd", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("problem_description", sa.Text(), nullable=False),
        sa.Column("proposed_action", sa.Text(), nullable=False),
        sa.Column("steps", sa.JSON(), nullable=False),
        sa.Column("risks", sa.JSON(), nullable=False),
        sa.Column("rollback_notes", sa.Text(), nullable=False),
        sa.Column("approval", sa.String(length=24), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reviewed_by", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_remediation_plans_user_id", "remediation_plans", ["user_id"])

    op.create_table(
        "analysis_history",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", sa.String(length=64), nullable=True),
        sa.Column("actor", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("action", sa.String(length=255), nullable=False),
        sa.Column("target", sa.String(length=255), nullable=False),
        sa.Column("metadata_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_analysis_history_user_created", "analysis_history", ["user_id", "created_at"])


def downgrade() -> None:
    op.drop_table("analysis_history")
    op.drop_table("remediation_plans")
    op.drop_table("cost_snapshots")
    op.drop_table("finding_evidence")
    op.drop_table("findings")
    op.drop_table("scans")
    op.drop_table("detection_rules")
    op.drop_table("pricing_records")
    op.drop_table("users")
