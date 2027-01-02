from functools import lru_cache
import os
import re
from typing import Literal

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

IAM_ROLE_ARN_RE = re.compile(
    r"^arn:aws(?:-us-gov|-cn)?:iam::\d{12}:role/[\w+=,.@/-]{1,128}$"
)
INSECURE_SECRET_MARKERS = ("dev-only", "change_me", "changeme", "placeholder", "example")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["development", "test", "staging", "production"] = Field(
        default="development",
        validation_alias=AliasChoices("APP_ENV"),
    )
    app_name: str = Field(default="FinSight API")

    database_url: str = Field(
        default="postgresql+psycopg://finsight:finsight@localhost:5432/finsight",
        validation_alias=AliasChoices("DATABASE_URL"),
    )
    redis_url: str = Field(
        default="",
        validation_alias=AliasChoices("REDIS_URL"),
    )

    jwt_secret: str = Field(
        default="dev-only-insecure-secret-replace-before-production-32chars",
        validation_alias=AliasChoices("JWT_SECRET", "JWT_SECRET_KEY"),
    )
    jwt_algorithm: str = Field(default="HS256")
    jwt_expiry: int = Field(
        default=60,
        ge=5,
        le=1440,
        validation_alias=AliasChoices("JWT_EXPIRY", "JWT_ACCESS_TOKEN_EXPIRE_MINUTES"),
    )

    aws_region: str = Field(
        default="us-east-1",
        validation_alias=AliasChoices("AWS_REGION", "AWS_DEFAULT_REGION"),
    )
    aws_role_arn: str = Field(
        default="",
        validation_alias=AliasChoices("AWS_ROLE_ARN"),
    )
    aws_external_id: str = Field(
        default="",
        validation_alias=AliasChoices("AWS_EXTERNAL_ID"),
    )
    aws_scan_regions: str = Field(
        default="",
        validation_alias=AliasChoices("AWS_SCAN_REGIONS"),
    )
    scan_stale_minutes: int = Field(
        default=15,
        ge=1,
        le=120,
        validation_alias=AliasChoices("SCAN_STALE_MINUTES"),
    )

    ai_provider: Literal["gemini", "none"] = Field(
        default="gemini",
        validation_alias=AliasChoices("AI_PROVIDER"),
    )
    ai_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("AI_API_KEY", "GEMINI_API_KEY"),
    )
    ai_model: str = Field(
        default="gemini-2.5-flash",
        validation_alias=AliasChoices("AI_MODEL"),
    )

    cors_origins: str = Field(
        default="http://localhost:3000",
        validation_alias=AliasChoices("CORS_ORIGINS"),
    )

    cookie_name: str = Field(default="finsight_access_token")
    cookie_secure: bool = Field(
        default=True,
        validation_alias=AliasChoices("COOKIE_SECURE"),
    )
    cookie_samesite: Literal["lax", "strict", "none"] = Field(
        default="lax",
        validation_alias=AliasChoices("COOKIE_SAMESITE"),
    )
    trusted_hosts: str = Field(
        default="",
        validation_alias=AliasChoices("TRUSTED_HOSTS"),
    )
    render_external_hostname: str = Field(
        default="",
        validation_alias=AliasChoices("RENDER_EXTERNAL_HOSTNAME"),
    )
    totp_encryption_key: str = Field(
        default="",
        validation_alias=AliasChoices("TOTP_ENCRYPTION_KEY"),
    )
    resend_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("RESEND_API_KEY"),
    )
    email_from: str = Field(
        default="",
        validation_alias=AliasChoices("EMAIL_FROM"),
    )
    frontend_url: str = Field(
        default="https://finsight-frontend-ashy.vercel.app",
        validation_alias=AliasChoices("FRONTEND_URL"),
    )
    google_client_id: str = Field(
        default="",
        validation_alias=AliasChoices("GOOGLE_CLIENT_ID"),
    )
    db_pool_size: int = Field(
        default=2,
        ge=1,
        le=20,
        validation_alias=AliasChoices("DB_POOL_SIZE"),
    )
    db_max_overflow: int = Field(
        default=1,
        ge=0,
        le=20,
        validation_alias=AliasChoices("DB_MAX_OVERFLOW"),
    )
    db_pool_pre_ping: bool = Field(
        default=True,
        validation_alias=AliasChoices("DB_POOL_PRE_PING"),
    )
    db_pool_recycle: int = Field(
        default=280,
        ge=30,
        le=3600,
        validation_alias=AliasChoices("DB_POOL_RECYCLE"),
    )
    # Number of trusted reverse proxies that append to X-Forwarded-For.
    # Direct Render traffic is typically 1 hop. Browser → Vercel rewrite → Render is likely 2.
    sentry_dsn: str = Field(
        default="",
        validation_alias=AliasChoices("SENTRY_DSN"),
    )
    ai_per_minute_cap: int = Field(
        default=15,
        ge=1,
        le=120,
        validation_alias=AliasChoices("AI_PER_MINUTE_CAP"),
    )
    ai_daily_cap: int = Field(
        default=50,
        ge=1,
        le=1000,
        validation_alias=AliasChoices("AI_DAILY_CAP"),
    )
    cost_refresh_per_minute_cap: int = Field(
        default=4,
        ge=1,
        le=60,
        validation_alias=AliasChoices("COST_REFRESH_PER_MINUTE_CAP"),
    )
    cost_refresh_daily_cap: int = Field(
        default=12,
        ge=1,
        le=200,
        validation_alias=AliasChoices("COST_REFRESH_DAILY_CAP"),
    )
    trusted_proxy_hops: int = Field(
        default=1,
        ge=0,
        le=5,
        validation_alias=AliasChoices("TRUSTED_PROXY_HOPS"),
    )

    @field_validator("jwt_algorithm")
    @classmethod
    def validate_jwt_algorithm(cls, value: str) -> str:
        allowed = {"HS256", "HS384", "HS512"}
        if value not in allowed:
            raise ValueError(f"Unsupported JWT algorithm: {value}")
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def aws_scan_region_list(self) -> list[str]:
        return [region.strip() for region in self.aws_scan_regions.split(",") if region.strip()]

    @property
    def trusted_host_list(self) -> list[str]:
        hosts = [host.strip() for host in self.trusted_hosts.split(",") if host.strip()]
        if hosts:
            return hosts
        # Render injects RENDER_EXTERNAL_HOSTNAME (e.g. finsight-backend-f2rq.onrender.com).
        # Prefer an explicit TRUSTED_HOSTS value; otherwise default so Host checks work
        # without requiring a duplicate dashboard entry on first deploy.
        render_host = self.render_external_hostname.strip() or os.environ.get(
            "RENDER_EXTERNAL_HOSTNAME", ""
        ).strip()
        if render_host:
            return [render_host]
        return []

    def validate_startup_config(self) -> None:
        origins = self.cors_origin_list
        if not origins:
            raise ValueError(
                "Set CORS_ORIGINS to at least one exact frontend origin "
                "(comma-separated, no trailing slash), e.g. "
                "https://your-app.vercel.app. "
                "On Render, sync:false env vars are not filled by blueprint sync — "
                "set CORS_ORIGINS in the service dashboard (or use an explicit value: in "
                "render.yaml). This allowlist is also used by cookie-auth CSRF "
                "Origin/Referer checks; leaving it empty would reject every mutating "
                "browser request with 403."
            )

        if self.aws_role_arn.strip() and not IAM_ROLE_ARN_RE.match(self.aws_role_arn.strip()):
            raise ValueError(
                "AWS_ROLE_ARN must match arn:aws:iam::<12-digit-account>:role/<role-name>."
            )

        if self.app_env != "production":
            return

        secret_lower = self.jwt_secret.strip().lower()
        if len(self.jwt_secret.strip()) < 32 or any(
            marker in secret_lower for marker in INSECURE_SECRET_MARKERS
        ):
            raise ValueError(
                "Production JWT_SECRET must be at least 32 characters and not use placeholder values."
            )

        if not self.database_url.startswith(("postgresql", "postgres://")):
            raise ValueError("Production DATABASE_URL must target PostgreSQL.")
        if "finsight:finsight@localhost" in self.database_url:
            raise ValueError("Production DATABASE_URL must not use default local dev credentials.")

        if "*" in origins:
            raise ValueError("Production CORS_ORIGINS must not allow wildcard '*'.")

        if not self.cookie_secure:
            raise ValueError("Production COOKIE_SECURE must be enabled (True).")

        if not IAM_ROLE_ARN_RE.match(self.aws_role_arn.strip()):
            raise ValueError("Production AWS_ROLE_ARN is required and must be a valid IAM Role ARN.")
        if len(self.aws_external_id.strip()) < 8:
            raise ValueError("Production AWS_EXTERNAL_ID is required and must be >= 8 characters.")

        if self.ai_provider != "none":
            if not self.ai_model.strip():
                raise ValueError("Production AI_MODEL must be set when AI_PROVIDER is enabled.")
            if not self.ai_api_key.strip() or "change_me" in self.ai_api_key.lower():
                raise ValueError("Production AI_API_KEY must be set when AI_PROVIDER is enabled.")

        if not self.trusted_host_list:
            raise ValueError(
                "Production TRUSTED_HOSTS must resolve to at least one hostname "
                "(set TRUSTED_HOSTS or RENDER_EXTERNAL_HOSTNAME)."
            )


@lru_cache
def get_settings() -> Settings:
    return Settings()
