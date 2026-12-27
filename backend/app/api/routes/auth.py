from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.models.tables import User
from app.schemas.auth import AuthUser, LoginRequest, LoginResponse
from app.services.auth_service import AuthService, to_auth_user

router = APIRouter(prefix="/api", tags=["authentication"])


@router.post("/auth/login", response_model=LoginResponse)
@limiter.limit("20/minute")
def login(
    request: Request,
    response: Response,
    payload: LoginRequest,
    db: Session = Depends(get_db),
) -> LoginResponse:
    _ = request
    settings = get_settings()
    result = AuthService(db).login(payload)
    response.set_cookie(
        key=settings.cookie_name,
        value=result.accessToken,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=settings.jwt_expiry * 60,
        path="/",
    )
    return result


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
