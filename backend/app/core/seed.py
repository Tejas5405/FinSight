import os
import sys

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models.tables import User
from app.repositories.user_repository import UserRepository

DEFAULT_DEV_USER_EMAIL = "dev@finsight.dev"
DEFAULT_DEV_USER_NAME = "Elena Vance"
DEFAULT_DEV_USER_ROLE = "Staff FinOps Engineer"


def seed_development_user_and_rules(
    db: Session,
    *,
    email: str = DEFAULT_DEV_USER_EMAIL,
    password: str | None = None,
    full_name: str = DEFAULT_DEV_USER_NAME,
    role: str = DEFAULT_DEV_USER_ROLE,
) -> tuple[User, bool]:
    settings = get_settings()
    if settings.app_env not in {"development", "test"}:
        raise RuntimeError(
            "Refusing to run development seed outside development/test environments."
        )

    dev_password = password or os.environ.get("DEV_SEED_PASSWORD") or "FinSightDev!2026"
    repo = UserRepository(db)
    existing = repo.get_by_email(email)
    if existing is not None:
        repo.ensure_default_rules(existing)
        db.commit()
        db.refresh(existing)
        return existing, False

    user = repo.create_user(
        email=email,
        hashed_password=hash_password(dev_password),
        full_name=full_name,
        role=role,
    )
    return user, True


def main() -> int:
    with SessionLocal() as db:
        user, created = seed_development_user_and_rules(db)
        status_label = "created" if created else "verified existing"
        print(
            f"[seed] {status_label} development user '{user.email}' "
            f"with {len(user.detection_rules)} detection rules."
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
