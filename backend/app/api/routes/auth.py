from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.models.tables import User
from app.schemas.auth import (
    AuthConfigResponse,
    AuthUser,
    GoogleLoginRequest,
    LoginRequest,
    LoginResponse,
    MessageResponse,
    MfaDisableRequest,
    MfaEnrollResponse,
    MfaLoginRequest,
    MfaStatusResponse,
    PasswordChangeRequest,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    RegisterRequest,
    TotpCodeRequest,
)
from app.services.auth_service import AuthService, to_auth_user
from app.services.google_auth import google_sign_in_enabled

router = APIRouter(prefix="/api", tags=["authentication"])


def _set_session_cookie(response: Response, access_token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key=settings.cookie_name,
        value=access_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=settings.jwt_expiry * 60,
        path="/",
    )


@router.post("/auth/register")
@limiter.limit("10/minute")
def register(
    request: Request,
    response: Response,
    payload: RegisterRequest,
    db: Annotated[Session, Depends(get_db)],
) -> LoginResponse:
    _ = request
    result = AuthService(db).register(payload)
    if result.accessToken:
        _set_session_cookie(response, result.accessToken)
    return result


@router.get("/auth/config")
def auth_config() -> AuthConfigResponse:
    return AuthConfigResponse(google_enabled=google_sign_in_enabled())


@router.post("/auth/google")
@limiter.limit("20/minute")
def login_with_google(
    request: Request,
    response: Response,
    payload: GoogleLoginRequest,
    db: Annotated[Session, Depends(get_db)],
) -> LoginResponse:
    _ = request
    result = AuthService(db).login_with_google(payload.credential)
    if result.accessToken:
        _set_session_cookie(response, result.accessToken)
    return result


@router.post("/auth/login")
@limiter.limit("20/minute")
def login(
    request: Request,
    response: Response,
    payload: LoginRequest,
    db: Annotated[Session, Depends(get_db)],
) -> LoginResponse:
    _ = request
    result = AuthService(db).login(payload)
    if result.accessToken:
        _set_session_cookie(response, result.accessToken)
    return result


@router.post("/auth/mfa/login")
@limiter.limit("20/minute")
def complete_mfa_login(
    request: Request,
    response: Response,
    payload: MfaLoginRequest,
    db: Annotated[Session, Depends(get_db)],
) -> LoginResponse:
    _ = request
    result = AuthService(db).complete_mfa_login(payload)
    if result.accessToken:
        _set_session_cookie(response, result.accessToken)
    return result


@router.post("/auth/password-reset/request")
@limiter.limit("5/minute")
def request_password_reset(
    request: Request,
    payload: PasswordResetRequest,
    db: Annotated[Session, Depends(get_db)],
) -> MessageResponse:
    _ = request
    return AuthService(db).request_password_reset(payload)


@router.post("/auth/password-reset/confirm")
@limiter.limit("10/minute")
def confirm_password_reset(
    request: Request,
    payload: PasswordResetConfirmRequest,
    db: Annotated[Session, Depends(get_db)],
) -> MessageResponse:
    _ = request
    return AuthService(db).confirm_password_reset(payload)


@router.post("/auth/mfa/enroll")
@limiter.limit("10/minute")
def enroll_mfa(
    request: Request,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> MfaEnrollResponse:
    _ = request
    return AuthService(db).enroll_mfa(current_user)


@router.post("/auth/mfa/verify")
@limiter.limit("10/minute")
def verify_mfa(
    request: Request,
    payload: TotpCodeRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> MfaStatusResponse:
    _ = request
    return AuthService(db).verify_mfa_enrollment(current_user, payload)


@router.post("/auth/mfa/disable")
@limiter.limit("10/minute")
def disable_mfa(
    request: Request,
    payload: MfaDisableRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> MfaStatusResponse:
    _ = request
    return AuthService(db).disable_mfa(current_user, payload)


@router.post("/auth/password/change")
@limiter.limit("10/minute")
def change_password(
    request: Request,
    response: Response,
    payload: PasswordChangeRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> LoginResponse:
    _ = request
    result = AuthService(db).change_password(current_user, payload)
    if result.accessToken:
        _set_session_cookie(response, result.accessToken)
    return result


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/minute")
def logout(request: Request, response: Response) -> None:
    _ = request
    settings = get_settings()
    response.delete_cookie(
        key=settings.cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )


@router.get("/me")
def me(current_user: Annotated[User, Depends(get_current_user)]) -> AuthUser:
    return to_auth_user(current_user)
