"""Encrypt TOTP secrets at rest and widen the storage column.

Revision ID: 0004_encrypt_totp_secrets
Revises: 0003_auth_settings_queue
Create Date: 2027-01-02 20:00:00.000000
"""

from alembic import context, op
import sqlalchemy as sa

from app.core.totp_crypto import encrypt_totp_secret, totp_secret_is_encrypted

revision = "0004_encrypt_totp_secrets"
down_revision = "0003_auth_settings_queue"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "totp_secret",
            existing_type=sa.String(length=64),
            type_=sa.String(length=512),
            existing_nullable=True,
        )

    if context.is_offline_mode():
        return

    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT id, totp_secret FROM users WHERE totp_secret IS NOT NULL"))
    for user_id, stored in rows:
        if not stored or totp_secret_is_encrypted(stored):
            continue
        bind.execute(
            sa.text("UPDATE users SET totp_secret = :secret WHERE id = :id"),
            {"secret": encrypt_totp_secret(stored), "id": user_id},
        )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "totp_secret",
            existing_type=sa.String(length=512),
            type_=sa.String(length=64),
            existing_nullable=True,
        )
