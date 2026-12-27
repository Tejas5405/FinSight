import re
from typing import Any

ACCOUNT_ID_RE = re.compile(r"\b\d{12}\b")
ARN_RE = re.compile(r"arn:aws(?:-us-gov|-cn)?:[a-z0-9-]+:[a-z0-9-]*:\d{12}:[^\s\"',;]+", re.IGNORECASE)
AWS_ACCESS_KEY_RE = re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")
BEARER_RE = re.compile(r"\bBearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)
PRIVATE_IPV4_RE = re.compile(
    r"\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b"
)
IPV4_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

SENSITIVE_FIELD_NAMES = {
    "secret",
    "password",
    "token",
    "api_key",
    "ai_api_key",
    "gemini_api_key",
    "jwt_secret",
    "external_id",
    "aws_external_id",
    "role_arn",
    "aws_role_arn",
    "access_key",
    "secret_key",
    "session_token",
    "authorization",
    "cookie",
    "accountid",
    "account_id",
}


def redact_text(text: str) -> str:
    cleaned = AWS_ACCESS_KEY_RE.sub("[REDACTED_AWS_KEY]", text)
    cleaned = BEARER_RE.sub("Bearer [REDACTED_TOKEN]", cleaned)
    cleaned = ARN_RE.sub("arn:aws:[REDACTED_ARN]", cleaned)
    cleaned = ACCOUNT_ID_RE.sub("[REDACTED_ACCOUNT_ID]", cleaned)
    cleaned = PRIVATE_IPV4_RE.sub("[REDACTED_PRIVATE_IP]", cleaned)
    cleaned = IPV4_RE.sub("[REDACTED_IP]", cleaned)
    cleaned = EMAIL_RE.sub("[REDACTED_EMAIL]", cleaned)
    return cleaned


def redact_payload(value: Any, *, key_name: str = "") -> Any:
    lowered_key = key_name.strip().lower()
    if lowered_key and any(marker in lowered_key for marker in SENSITIVE_FIELD_NAMES):
        return "[REDACTED]"

    if isinstance(value, dict):
        return {k: redact_payload(v, key_name=str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_payload(item, key_name=key_name) for item in value]
    if isinstance(value, tuple):
        return [redact_payload(item, key_name=key_name) for item in value]
    if isinstance(value, str):
        return redact_text(value)
    return value
