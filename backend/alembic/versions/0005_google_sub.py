"""Add Google subject identifier and allow passwordless users.

Revision ID: 0005_google_sub
Revises: 0004_encrypt_totp_secrets
Create Date: 2027-01-02 20:10:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0005_google_sub"
down_revision = "0004_encrypt_totp_secrets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("google_sub", sa.String(length=255), nullable=True))
        batch_op.alter_column(
            "hashed_password",
            existing_type=sa.String(length=255),
            nullable=True,
        )
        batch_op.create_index("ix_users_google_sub", ["google_sub"], unique=True)


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_index("ix_users_google_sub")
        batch_op.drop_column("google_sub")
        batch_op.alter_column(
            "hashed_password",
            existing_type=sa.String(length=255),
            nullable=False,
        )
