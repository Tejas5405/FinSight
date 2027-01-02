from typing import Protocol

import httpx

from app.core.config import get_settings
from app.core.logging import get_structured_logger

logger = get_structured_logger("finsight.email")
RESEND_EMAILS_URL = "https://api.resend.com/emails"


class EmailSender(Protocol):
    outbox: list[dict[str, str]]

    def send_password_reset(self, *, to_email: str, token: str) -> None: ...


def password_reset_link(token: str) -> str:
    frontend = get_settings().frontend_url.strip().rstrip("/") or "https://finsight-frontend-ashy.vercel.app"
    return f"{frontend}/reset-password?token={token}"


class LoggingEmailSender:
    """Development/test sender that records messages instead of calling a provider."""

    def __init__(self) -> None:
        self.outbox: list[dict[str, str]] = []

    def send_password_reset(self, *, to_email: str, token: str) -> None:
        settings = get_settings()
        record = {
            "to": to_email,
            "token": token,
            "subject": "Reset your FinSight password",
        }
        if settings.app_env in {"development", "test"}:
            self.outbox.append(record)
            logger.info(
                "Password reset email recorded for development/test",
                extra={"audit_data": {"email_domain": to_email.split("@")[-1]}},
            )
            return
        logger.warning(
            "Password reset requested; RESEND_API_KEY or EMAIL_FROM is unset",
            extra={"audit_data": {"email_domain": to_email.split("@")[-1]}},
        )


class ResendEmailSender:
    def __init__(self, api_key: str, email_from: str) -> None:
        self.api_key = api_key
        self.email_from = email_from
        self.outbox: list[dict[str, str]] = []

    def send_password_reset(self, *, to_email: str, token: str) -> None:
        reset_url = password_reset_link(token)
        payload = {
            "from": self.email_from,
            "to": [to_email],
            "subject": "Reset your FinSight password",
            "text": (
                "Reset your FinSight password using this link:\n"
                f"{reset_url}\n\n"
                "If you did not request a reset, you can ignore this email."
            ),
        }
        try:
            with httpx.Client(timeout=10.0) as client:
                response = client.post(
                    RESEND_EMAILS_URL,
                    headers={
                        "Authorization": f"Bearer {self.api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
                response.raise_for_status()
        except Exception:
            logger.warning(
                "Password reset email could not be sent",
                extra={"audit_data": {"email_domain": to_email.split("@")[-1]}},
            )


_email_sender = LoggingEmailSender()


def get_email_sender() -> LoggingEmailSender | ResendEmailSender:
    settings = get_settings()
    api_key = settings.resend_api_key.strip()
    email_from = settings.email_from.strip()
    if api_key and email_from:
        return ResendEmailSender(api_key=api_key, email_from=email_from)
    return _email_sender
