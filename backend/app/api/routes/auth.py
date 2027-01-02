from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.models.tables import User
from app.schemas.auth import (
    AuthUser,
    LoginRequest,
    LoginResponse,
    MessageResponse,
    MfaDisableRequest,
    MfaEnrollResponse,
    MfaLoginRequest,
    MfaStatusResponse,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    RegisterRequest,
    TotpCodeRequest,
)
from app.services.auth_service import AuthService, to_auth_user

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


@router.post("/auth/register", response_model=LoginResponse)
@limiter.limit("10/minute")
def register(
    request: Request,
    response: Response,
    payload: RegisterRequest,
    db: Session = Depends(get_db),
) -> LoginResponse:
    _ = request
    result = AuthService(db).register(payload)
    if result.accessToken:
        _set_session_cookie(response, result.accessToken)
    return result


@router.post("/auth/login", response_model=LoginResponse)
@limiter.limit("20/minute")
def login(
    request: Request,
    response: Response,
    payload: LoginRequest,
    db: Session = Depends(get_db),
) -> LoginResponse:
    _ = request
    result = AuthService(db).login(payload)
    if result.accessToken:
        _set_session_cookie(response, result.accessToken)
    return result


@router.post("/auth/mfa/login", response_model=LoginResponse)
@limiter.limit("20/minute")
def complete_mfa_login(
    request: Request,
    response: Response,
    payload: MfaLoginRequest,
    db: Session = Depends(get_db),
) -> LoginResponse:
    _ = request
    result = AuthService(db).complete_mfa_login(payload)
    if result.accessToken:
        _set_session_cookie(response, result.accessToken)
    return result


@router.post("/auth/password-reset/request", response_model=MessageResponse)
@limiter.limit("5/minute")
def request_password_reset(
    request: Request,
    payload: PasswordResetRequest,
    db: Session = Depends(get_db),
) -> MessageResponse:
    _ = request
    return AuthService(db).request_password_reset(payload)


@router.post("/auth/password-reset/confirm", response_model=MessageResponse)
@limiter.limit("10/minute")
def confirm_password_reset(
    request: Request,
    payload: PasswordResetConfirmRequest,
    db: Session = Depends(get_db),
) -> MessageResponse:
    _ = request
    return AuthService(db).confirm_password_reset(payload)


@router.post("/auth/mfa/enroll", response_model=MfaEnrollResponse)
@limiter.limit("10/minute")
def enroll_mfa(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MfaEnrollResponse:
    _ = request
    return AuthService(db).enroll_mfa(current_user)


@router.post("/auth/mfa/verify", response_model=MfaStatusResponse)
@limiter.limit("10/minute")
def verify_mfa(
    request: Request,
    payload: TotpCodeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MfaStatusResponse:
    _ = request
    return AuthService(db).verify_mfa_enrollment(current_user, payload)


@router.post("/auth/mfa/disable", response_model=MfaStatusResponse)
@limiter.limit("10/minute")
def disable_mfa(
    request: Request,
    payload: MfaDisableRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MfaStatusResponse:
    _ = request
    return AuthService(db).disable_mfa(current_user, payload)


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=settings.cookie_name,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )


@router.get("/me", response_model=AuthUser)
def get_me(current_user: User = Depends(get_current_user)) -> AuthUser:
    return to_auth_user(current_user)
