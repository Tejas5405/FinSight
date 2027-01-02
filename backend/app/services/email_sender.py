from typing import Protocol

from app.core.config import get_settings
from app.core.logging import get_structured_logger

logger = get_structured_logger("finsight.email")


class EmailSender(Protocol):
    outbox: list[dict[str, str]]

    def send_password_reset(self, *, to_email: str, token: str) -> None: ...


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
                "Password reset email (development log only)",
                extra={"audit_data": {"email": to_email, "reset_token": token}},
            )
            return
        logger.info(
            "Password reset requested; no outbound email provider is configured",
            extra={"audit_data": {"email": to_email}},
        )


_email_sender = LoggingEmailSender()


def get_email_sender() -> LoggingEmailSender:
    return _email_sender
