from datetime import datetime, timedelta, timezone
import secrets
import uuid

import pyotp
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.logging import get_audit_logger
from app.core.security import (
    create_access_token,
    create_mfa_token,
    decode_mfa_token,
    hash_password,
    hash_reset_token,
    verify_password,
    verify_totp_code,
)
from app.core.totp_crypto import encrypt_totp_secret
from app.models.tables import PasswordResetToken, User
from app.repositories.user_repository import UserRepository
from app.schemas.auth import (
    AuthUser,
    LoginRequest,
    LoginResponse,
    MfaDisableRequest,
    MfaEnrollResponse,
    MfaLoginRequest,
    MfaStatusResponse,
    MessageResponse,
    PasswordChangeRequest,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    RegisterRequest,
    TotpCodeRequest,
)
from app.services.email_sender import get_email_sender

audit_logger = get_audit_logger()
RESET_TOKEN_TTL = timedelta(minutes=30)
INVALID_AUTHENTICATOR_CODE = "Invalid authenticator code"


def to_auth_user(user: User) -> AuthUser:
    return AuthUser(
        id=str(user.id),
        email=user.email,
        fullName=user.full_name,
        role=user.role,
        mode="authenticated",
    )


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class AuthService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.users = UserRepository(db)

    def _issue_session(self, user: User) -> LoginResponse:
        self.users.record_login(user)
        token, _ = create_access_token(
            subject=str(user.id),
            extra_claims={"tv": int(user.token_version or 0)},
        )
        audit_logger.info(
            "User login succeeded",
            extra={"audit_data": {"user_id": str(user.id)}},
        )
        return LoginResponse(
            accessToken=token,
            user=to_auth_user(user),
            mfaRequired=False,
        )

    def register(self, payload: RegisterRequest) -> LoginResponse:
        existing = self.users.get_by_email(payload.email)
        if existing is not None:
            # Keep response timing closer to a real signup without creating a duplicate
            # or revealing that the email is already registered.
            hash_password(payload.password)
            return LoginResponse(user=None, mfaRequired=False)
        user = self.users.create_user(
            email=payload.email,
            hashed_password=hash_password(payload.password),
            full_name=payload.fullName,
            role=payload.role,
        )
        audit_logger.info(
            "User registered",
            extra={"audit_data": {"user_id": str(user.id)}},
        )
        return self._issue_session(user)

    def login(self, payload: LoginRequest) -> LoginResponse:
        if payload.mfaToken and payload.totpCode and not payload.password:
            return self.complete_mfa_login(
                MfaLoginRequest(mfaToken=payload.mfaToken, totpCode=payload.totpCode)
            )

        if not payload.email or not payload.password:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Email and password are required",
            )

        user: User | None = self.users.get_by_email(payload.email)
        if user is None or not verify_password(payload.password, user.hashed_password):
            audit_logger.warning(
                "Failed login attempt",
                extra={"audit_data": {"user_id": str(user.id) if user is not None else None}},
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

        if user.mfa_enabled:
            if payload.totpCode:
                if not verify_totp_code(user.totp_secret, payload.totpCode):
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail=INVALID_AUTHENTICATOR_CODE,
                    )
                return self._issue_session(user)
            return LoginResponse(
                mfaRequired=True,
                mfaToken=create_mfa_token(str(user.id)),
            )

        return self._issue_session(user)

    def complete_mfa_login(self, payload: MfaLoginRequest) -> LoginResponse:
        token_payload = decode_mfa_token(payload.mfaToken)
        try:
            user_id = uuid.UUID(str(token_payload.get("sub")))
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid MFA challenge token",
            ) from exc
        user = self.users.get_by_id(user_id)
        if user is None or not user.is_active or not user.mfa_enabled:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid MFA challenge token",
            )
        if not verify_totp_code(user.totp_secret, payload.totpCode):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=INVALID_AUTHENTICATOR_CODE,
            )
        return self._issue_session(user)

    def request_password_reset(self, payload: PasswordResetRequest) -> MessageResponse:
        generic = MessageResponse(
            detail="If the account exists, a password reset message was issued.",
        )
        user = self.users.get_by_email(payload.email)
        if user is None or not user.is_active:
            return generic

        raw_token = secrets.token_urlsafe(32)
        reset = PasswordResetToken(
            user_id=user.id,
            token_hash=hash_reset_token(raw_token),
            expires_at=datetime.now(timezone.utc) + RESET_TOKEN_TTL,
        )
        self.db.add(reset)
        self.db.commit()
        get_email_sender().send_password_reset(to_email=user.email, token=raw_token)
        return generic

    def confirm_password_reset(self, payload: PasswordResetConfirmRequest) -> MessageResponse:
        token_hash = hash_reset_token(payload.token)
        reset = self.db.execute(
            select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
        ).scalar_one_or_none()
        if reset is None or reset.used_at is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired password reset token",
            )
        if _as_utc(reset.expires_at) <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Password reset token has expired",
            )

        user = self.users.get_by_id(reset.user_id)
        if user is None or not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired password reset token",
            )

        user.hashed_password = hash_password(payload.password)
        user.token_version = int(user.token_version or 0) + 1
        reset.used_at = datetime.now(timezone.utc)
        self.db.commit()
        return MessageResponse(detail="Password updated. Sign in with the new password.")

    def change_password(self, user: User, payload: PasswordChangeRequest) -> LoginResponse:
        if not verify_password(payload.currentPassword, user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Current password is incorrect",
            )
        user.hashed_password = hash_password(payload.newPassword)
        user.token_version = int(user.token_version or 0) + 1
        self.db.commit()
        self.db.refresh(user)
        return self._issue_session(user)

    def enroll_mfa(self, user: User) -> MfaEnrollResponse:
        if user.mfa_enabled:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="MFA is already enabled",
            )
        secret = pyotp.random_base32()
        user.totp_secret = encrypt_totp_secret(secret)
        self.db.commit()
        otpauth_url = pyotp.TOTP(secret).provisioning_uri(
            name=user.email,
            issuer_name="FinSight",
        )
        return MfaEnrollResponse(secret=secret, otpauthUrl=otpauth_url, mfaEnabled=False)

    def verify_mfa_enrollment(self, user: User, payload: TotpCodeRequest) -> MfaStatusResponse:
        if not user.totp_secret:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Start MFA enrollment before verifying a code",
            )
        if not verify_totp_code(user.totp_secret, payload.totpCode):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=INVALID_AUTHENTICATOR_CODE,
            )
        user.mfa_enabled = True
        self.db.commit()
        return MfaStatusResponse(mfaEnabled=True)

    def disable_mfa(self, user: User, payload: MfaDisableRequest) -> MfaStatusResponse:
        if not verify_password(payload.password, user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid password or authenticator code",
            )
        if not user.mfa_enabled or not verify_totp_code(user.totp_secret, payload.totpCode):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid password or authenticator code",
            )
        user.mfa_enabled = False
        user.totp_secret = None
        self.db.commit()
        return MfaStatusResponse(mfaEnabled=False)
