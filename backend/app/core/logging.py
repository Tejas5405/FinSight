import json
import logging
import re
from datetime import datetime, timezone
from typing import Any

SENSITIVE_KEYS = {
    "password",
    "hashed_password",
    "token",
    "access_token",
    "authorization",
    "cookie",
    "secret",
    "jwt_secret",
    "ai_api_key",
    "gemini_api_key",
    "aws_external_id",
    "aws_access_key_id",
    "aws_secret_access_key",
    "aws_session_token",
}

ACCOUNT_ID_PATTERN = re.compile(r"\b\d{12}\b")


def redact_value(key: str, value: Any) -> Any:
    lowered = key.lower()
    if any(sensitive in lowered for sensitive in SENSITIVE_KEYS):
        return "[REDACTED]"
    if isinstance(value, dict):
        return {k: redact_value(k, v) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_value(key, item) for item in value]
    if isinstance(value, str) and "arn:aws:" in value:
        return ACCOUNT_ID_PATTERN.sub("************", value)
    return value


class JsonStructuredFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        request_id = getattr(record, "request_id", None)
        if request_id:
            payload["request_id"] = request_id

        extra_data = getattr(record, "audit_data", None)
        if isinstance(extra_data, dict):
            payload["context"] = redact_value("context", extra_data)

        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def get_structured_logger(name: str = "finsight") -> logging.Logger:
    logger = logging.getLogger(name)
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonStructuredFormatter())
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
        logger.propagate = False
    return logger


def get_audit_logger(name: str = "finsight.audit") -> logging.Logger:
    return get_structured_logger(name)
