"""Production preflight checks for FinSight.

Light mode (default) validates presence and format of required environment
variables. --live adds read-only connectivity checks: database SELECT 1 and
alembic head, STS AssumeRole + GetCallerIdentity, and a Resend API key GET
that sends no email.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import os
import re
import sys
from typing import Mapping
from urllib.parse import urlparse

IAM_ROLE_ARN_RE = re.compile(
    r"^arn:aws(?:-us-gov|-cn)?:iam::\d{12}:role/[\w+=,.@/-]{1,128}$"
)
INSECURE_SECRET_MARKERS = ("dev-only", "change_me", "changeme", "placeholder", "example")
def _valid_email_from(value: str) -> bool:
    cleaned = value.strip()
    if "<" in cleaned and cleaned.endswith(">"):
        cleaned = cleaned[cleaned.rfind("<") + 1 : -1].strip()
    if cleaned.count("@") != 1 or " " in cleaned:
        return False
    local, domain = cleaned.split("@", 1)
    return bool(local) and "." in domain and not domain.startswith(".") and not domain.endswith(".")


@dataclass(frozen=True)
class CheckResult:
    name: str
    status: str
    detail: str
    fix: str


def _get(env: Mapping[str, str], key: str) -> str:
    return str(env.get(key, "") or "").strip()


def _pass(name: str, detail: str) -> CheckResult:
    return CheckResult(name, "PASS", detail, "")


def _fail(name: str, detail: str, fix: str) -> CheckResult:
    return CheckResult(name, "FAIL", detail, fix)


def _warn(name: str, detail: str, fix: str) -> CheckResult:
    return CheckResult(name, "WARN", detail, fix)


def check_app_env(env: Mapping[str, str]) -> CheckResult:
    value = _get(env, "APP_ENV") or "development"
    if value not in {"development", "test", "staging", "production"}:
        return _fail("APP_ENV", f"Unsupported value {value!r}", "Set APP_ENV to production for the live API.")
    if value != "production":
        return _warn("APP_ENV", f"APP_ENV is {value}", "Set APP_ENV=production on Render.")
    return _pass("APP_ENV", "production")


def check_database_url(env: Mapping[str, str]) -> CheckResult:
    value = _get(env, "DATABASE_URL")
    if not value:
        return _fail("DATABASE_URL", "Missing", "Set DATABASE_URL to the Neon pooled Postgres URL.")
    if not value.startswith(("postgresql", "postgres://")):
        return _fail("DATABASE_URL", "Must target PostgreSQL", "Use a postgresql:// or postgresql+psycopg:// URL.")
    if "finsight:finsight@localhost" in value and (_get(env, "APP_ENV") == "production"):
        return _fail("DATABASE_URL", "Uses local default credentials", "Replace with the Neon production URL.")
    return _pass("DATABASE_URL", "PostgreSQL URL present")


def check_jwt_secret(env: Mapping[str, str]) -> CheckResult:
    value = _get(env, "JWT_SECRET") or _get(env, "JWT_SECRET_KEY")
    if len(value) < 32 or any(marker in value.lower() for marker in INSECURE_SECRET_MARKERS):
        return _fail(
            "JWT_SECRET",
            "Missing, shorter than 32 characters, or a placeholder",
            "Set JWT_SECRET to a random string of at least 32 characters.",
        )
    return _pass("JWT_SECRET", "Length and placeholder checks passed")


def check_cors(env: Mapping[str, str]) -> CheckResult:
    value = _get(env, "CORS_ORIGINS")
    origins = [item.strip() for item in value.split(",") if item.strip()]
    if not origins:
        return _fail("CORS_ORIGINS", "Missing", "Set CORS_ORIGINS to the exact Vercel origin.")
    if "*" in origins:
        return _fail("CORS_ORIGINS", "Wildcard is not allowed", "List exact https origins, never *.")
    for origin in origins:
        parsed = urlparse(origin)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            return _fail("CORS_ORIGINS", f"Invalid origin {origin!r}", "Use full origins such as https://finsight-frontend-ashy.vercel.app.")
    return _pass("CORS_ORIGINS", ", ".join(origins))


def check_trusted_hosts(env: Mapping[str, str]) -> CheckResult:
    hosts = _get(env, "TRUSTED_HOSTS")
    render_host = _get(env, "RENDER_EXTERNAL_HOSTNAME")
    if _get(env, "APP_ENV") == "production" and not hosts and not render_host:
        return _fail(
            "TRUSTED_HOSTS",
            "Missing in production",
            "Set TRUSTED_HOSTS to the API hostname, or rely on RENDER_EXTERNAL_HOSTNAME.",
        )
    return _pass("TRUSTED_HOSTS", hosts or render_host or "not required outside production")


def check_aws(env: Mapping[str, str]) -> list[CheckResult]:
    results: list[CheckResult] = []
    role = _get(env, "AWS_ROLE_ARN")
    external_id = _get(env, "AWS_EXTERNAL_ID")
    access_key = _get(env, "AWS_ACCESS_KEY_ID")
    secret_key = _get(env, "AWS_SECRET_ACCESS_KEY")
    if not IAM_ROLE_ARN_RE.match(role):
        results.append(_fail("AWS_ROLE_ARN", "Missing or invalid", "Set AWS_ROLE_ARN to arn:aws:iam::<account>:role/<name>."))
    else:
        results.append(_pass("AWS_ROLE_ARN", "IAM role ARN format ok"))
    if len(external_id) < 8:
        results.append(_fail("AWS_EXTERNAL_ID", "Missing or shorter than 8 characters", "Set AWS_EXTERNAL_ID to the trust-policy ExternalId."))
    else:
        results.append(_pass("AWS_EXTERNAL_ID", "Present"))
    if not access_key or not secret_key:
        results.append(_fail("AWS_ACCESS_KEYS", "AWS_ACCESS_KEY_ID or AWS_SECRET_ACCESS_KEY missing", "Set the assume-role caller keys on the API host."))
    else:
        results.append(_pass("AWS_ACCESS_KEYS", "Caller key pair present"))
    return results


def check_resend(env: Mapping[str, str]) -> list[CheckResult]:
    key = _get(env, "RESEND_API_KEY")
    email_from = _get(env, "EMAIL_FROM")
    results: list[CheckResult] = []
    if not key:
        results.append(_fail("RESEND_API_KEY", "Missing", "Set RESEND_API_KEY so password-reset mail can send."))
    else:
        results.append(_pass("RESEND_API_KEY", "Present"))
    if not email_from or not _valid_email_from(email_from):
        results.append(_fail("EMAIL_FROM", "Missing or invalid", "Set EMAIL_FROM to a verified Resend from-address."))
    else:
        results.append(_pass("EMAIL_FROM", email_from))
    return results


def check_optional(env: Mapping[str, str]) -> list[CheckResult]:
    google = _get(env, "GOOGLE_CLIENT_ID")
    totp = _get(env, "TOTP_ENCRYPTION_KEY")
    results = [
        _pass("GOOGLE_CLIENT_ID", "Set") if google else _warn(
            "GOOGLE_CLIENT_ID",
            "Unset (optional; Sign in with Google stays hidden)",
            "Set GOOGLE_CLIENT_ID to the Google OAuth Web client ID to enable Google sign-in.",
        )
    ]
    if totp:
        results.append(_pass("TOTP_ENCRYPTION_KEY", "Dedicated Fernet key present"))
    else:
        results.append(
            _warn(
                "TOTP_ENCRYPTION_KEY",
                "Unset; TOTP secrets are encrypted with a key derived from JWT_SECRET",
                "Set TOTP_ENCRYPTION_KEY to a Fernet key if you want TOTP encryption independent of JWT rotation.",
            )
        )
    return results


def check_database_live(database_url: str) -> CheckResult:
    try:
        from alembic.config import Config
        from alembic.runtime.migration import MigrationContext
        from alembic.script import ScriptDirectory
        from sqlalchemy import create_engine, text

        from app.core.database import normalize_database_url

        engine = create_engine(normalize_database_url(database_url))
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            current = MigrationContext.configure(conn).get_current_revision()
        script = ScriptDirectory.from_config(Config("alembic.ini"))
        head = script.get_current_head()
        if current != head:
            return _fail(
                "DATABASE_LIVE",
                f"Connected, but alembic current={current!r} head={head!r}",
                "Run alembic upgrade head against DATABASE_URL.",
            )
        return _pass("DATABASE_LIVE", "SELECT 1 ok; alembic current == head")
    except Exception as exc:  # noqa: BLE001
        return _fail("DATABASE_LIVE", str(exc), "Check DATABASE_URL, network access, and that migrations have run.")


def check_aws_sts_live(**kwargs: str) -> CheckResult:
    try:
        import boto3

        sts = boto3.client(
            "sts",
            region_name=kwargs.get("region") or "us-east-1",
            aws_access_key_id=kwargs["access_key"],
            aws_secret_access_key=kwargs["secret_key"],
        )
        assume_kwargs = {
            "RoleArn": kwargs["role_arn"],
            "RoleSessionName": "finsight-preflight",
            "DurationSeconds": 900,
        }
        if kwargs.get("external_id"):
            assume_kwargs["ExternalId"] = kwargs["external_id"]
        assumed = sts.assume_role(**assume_kwargs)
        creds = assumed["Credentials"]
        ident = boto3.client(
            "sts",
            region_name=kwargs.get("region") or "us-east-1",
            aws_access_key_id=creds["AccessKeyId"],
            aws_secret_access_key=creds["SecretAccessKey"],
            aws_session_token=creds["SessionToken"],
        ).get_caller_identity()
        account = str(ident.get("Account", ""))
        return _pass("AWS_STS", f"AssumeRole + GetCallerIdentity ok (account …{account[-4:]})")
    except Exception as exc:  # noqa: BLE001
        return _fail("AWS_STS", str(exc), "Verify caller keys, role trust policy, and ExternalId. Preflight makes no other AWS calls.")


def check_resend_live(api_key: str) -> CheckResult:
    try:
        import httpx

        response = httpx.get(
            "https://api.resend.com/domains",
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=10.0,
        )
        if response.status_code in {200, 401, 403}:
            if response.status_code == 200:
                return _pass("RESEND_LIVE", "API key accepted (GET /domains, no email sent)")
            return _fail("RESEND_LIVE", f"Resend rejected the key ({response.status_code})", "Rotate RESEND_API_KEY in the Resend dashboard.")
        return _fail("RESEND_LIVE", f"Unexpected status {response.status_code}", "Retry later or check Resend status.")
    except Exception as exc:  # noqa: BLE001
        return _fail("RESEND_LIVE", str(exc), "Check outbound HTTPS to api.resend.com.")


def run_preflight(*, env: Mapping[str, str] | None = None, live: bool = False) -> list[CheckResult]:
    source = env if env is not None else os.environ
    results = [
        check_app_env(source),
        check_database_url(source),
        check_jwt_secret(source),
        check_cors(source),
        check_trusted_hosts(source),
        *check_aws(source),
        *check_resend(source),
        *check_optional(source),
    ]
    if live:
        results.extend(
            [
                check_database_live(_get(source, "DATABASE_URL")),
                check_aws_sts_live(
                    role_arn=_get(source, "AWS_ROLE_ARN"),
                    external_id=_get(source, "AWS_EXTERNAL_ID"),
                    access_key=_get(source, "AWS_ACCESS_KEY_ID"),
                    secret_key=_get(source, "AWS_SECRET_ACCESS_KEY"),
                    region=_get(source, "AWS_REGION") or "us-east-1",
                ),
                check_resend_live(_get(source, "RESEND_API_KEY")),
            ]
        )
    return results


def format_table(results: list[CheckResult]) -> str:
    lines = [f"{'CHECK':<22} {'STATUS':<6} DETAIL"]
    for item in results:
        lines.append(f"{item.name:<22} {item.status:<6} {item.detail}")
        if item.status != "PASS" and item.fix:
            lines.append(f"{'':<22} {'':<6} FIX: {item.fix}")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="FinSight production preflight")
    parser.add_argument("--live", action="store_true", help="Also run read-only connectivity checks")
    args = parser.parse_args(argv)
    results = run_preflight(live=args.live)
    print(format_table(results))
    return 1 if any(item.status == "FAIL" for item in results) else 0


if __name__ == "__main__":
    sys.exit(main())
