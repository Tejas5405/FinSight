from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.logging import get_audit_logger
from app.core.security import create_access_token, verify_password
from app.models.tables import User
from app.repositories.user_repository import UserRepository
from app.schemas.auth import AuthUser, LoginRequest, LoginResponse

audit_logger = get_audit_logger()


def to_auth_user(user: User) -> AuthUser:
    return AuthUser(
        id=str(user.id),
        email=user.email,
        fullName=user.full_name,
        role=user.role,
        mode="authenticated",
    )


class AuthService:
    def __init__(self, db: Session) -> None:
        self.users = UserRepository(db)

    def login(self, payload: LoginRequest) -> LoginResponse:
        user: User | None = self.users.get_by_email(payload.email)
        if user is None or not verify_password(payload.password, user.hashed_password):
            audit_logger.warning(
                "Failed login attempt",
                extra={"audit_data": {"email": payload.email}},
            )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password",
                headers={"WWW-Authenticate": "Bearer"},
            )

        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is deactivated",
            )

        self.users.record_login(user)
        token, _ = create_access_token(
            subject=str(user.id),
            extra_claims={"email": user.email},
        )
        audit_logger.info(
            "User login succeeded",
            extra={"audit_data": {"user_id": str(user.id)}},
        )
        return LoginResponse(
            accessToken=token,
            user=to_auth_user(user),
        )
