from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, NoReturn

from fastapi import HTTPException, status
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

from app.core.config import get_settings

ALLOWED_GOOGLE_ISSUERS = frozenset({"accounts.google.com", "https://accounts.google.com"})
GENERIC_GOOGLE_ERROR = "Unable to sign in with Google"
GOOGLE_NOT_CONFIGURED = "Google sign-in is not configured"


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str
    email: str
    full_name: str


def google_sign_in_enabled() -> bool:
    return bool(get_settings().google_client_id.strip())


def _reject_google_credential() -> NoReturn:
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=GENERIC_GOOGLE_ERROR,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _display_name(payload: dict[str, Any], email: str) -> str:
    raw_name = str(payload.get("name") or "").strip()
    if len(raw_name) >= 2:
        return raw_name[:120]
    local_part = email.split("@", 1)[0].strip()
    if len(local_part) >= 2:
        return local_part[:120]
    return "Google User"


def verify_google_credential(credential: str) -> GoogleIdentity:
    client_id = get_settings().google_client_id.strip()
    if not client_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=GOOGLE_NOT_CONFIGURED,
        )

    token = credential.strip()
    if not token:
        _reject_google_credential()

    try:
        payload = id_token.verify_oauth2_token(
            token,
            google_requests.Request(),
            audience=client_id,
        )
    except Exception:
        _reject_google_credential()

    if not isinstance(payload, dict):
        _reject_google_credential()

    issuer = str(payload.get("iss") or "")
    if issuer not in ALLOWED_GOOGLE_ISSUERS:
        _reject_google_credential()

    if payload.get("email_verified") is not True:
        _reject_google_credential()

    expires_at = payload.get("exp")
    if not isinstance(expires_at, (int, float)):
        _reject_google_credential()
    if float(expires_at) <= datetime.now(timezone.utc).timestamp():
        _reject_google_credential()

    audience = payload.get("aud")
    if audience != client_id:
        _reject_google_credential()

    subject = str(payload.get("sub") or "").strip()
    email = str(payload.get("email") or "").strip().lower()
    if not subject or "@" not in email:
        _reject_google_credential()

    return GoogleIdentity(sub=subject, email=email, full_name=_display_name(payload, email))
