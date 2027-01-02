from contextlib import asynccontextmanager
import re
import time
from urllib.parse import urlsplit
import uuid
from collections.abc import AsyncIterator

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.routes import account, ai, auth, costs, findings, overview, remediation, rules, scans, settings as settings_routes
from app.core.config import get_settings
from app.core.database import engine, get_db, wait_for_database
from app.core.logging import get_structured_logger
from app.core.rate_limit import configure_rate_limiter, limiter
from app.core.scan_queue import start_scan_worker_if_configured, stop_scan_worker
from app.schemas.common import ErrorResponse, HealthResponse, ReadinessResponse

logger = get_structured_logger("finsight.api")
REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")

STATUS_TO_CODE: dict[int, str] = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    409: "CONFLICT",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
    501: "NOT_IMPLEMENTED",
    502: "UPSTREAM_ERROR",
    503: "SERVICE_UNAVAILABLE",
}


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    settings.validate_startup_config()
    if settings.app_env == "production":
        try:
            from scripts.preflight import run_preflight

            for item in run_preflight(live=False):
                if item.status != "PASS":
                    logger.warning(
                        "Preflight %s: %s",
                        item.name,
                        item.detail,
                        extra={"audit_data": {"check": item.name, "status": item.status}},
                    )
        except Exception:
            logger.warning("Preflight light check could not run")
    if settings.sentry_dsn.strip():
        try:
            import sentry_sdk

            sentry_sdk.init(
                dsn=settings.sentry_dsn.strip(),
                send_default_pii=False,
                traces_sample_rate=0.0,
            )
        except Exception:
            logger.warning("Sentry SDK is not installed or failed to initialize")
    # Render free + Neon free can be cold. Skip retries for sqlite / unit tests.
    if settings.app_env != "test" and not settings.database_url.startswith("sqlite"):
        wait_for_database(engine)
    configure_rate_limiter()
    start_scan_worker_if_configured()
    logger.info(
        "FinSight API starting",
        extra={"audit_data": {"app_env": settings.app_env, "ai_provider": settings.ai_provider}},
    )
    try:
        yield
    finally:
        stop_scan_worker()
        logger.info("FinSight API shutting down")


def create_app() -> FastAPI:
    settings = get_settings()
    docs_enabled = settings.app_env != "production"
    application = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        description="FinSight Read-Only AWS Cloud FinOps API (Phases 1–4: Discovery, Deterministic Pricing, Cost Explorer, AI Guardrails & Human-Reviewed Remediation)",
        lifespan=lifespan,
        docs_url="/docs" if docs_enabled else None,
        redoc_url="/redoc" if docs_enabled else None,
        openapi_url="/openapi.json" if docs_enabled else None,
    )

    application.state.limiter = limiter
    if settings.trusted_host_list:
        application.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.trusted_host_list)
    application.add_middleware(SlowAPIMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID", "X-Requested-With"],
        expose_headers=["X-Request-ID"],
    )

    @application.middleware("http")
    async def csrf_origin_check(request: Request, call_next):  # type: ignore[no-untyped-def]
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            has_cookie = settings.cookie_name in request.cookies
            has_bearer = request.headers.get("authorization", "").lower().startswith("bearer ")
            if has_cookie and not has_bearer:
                allowed = {o.rstrip("/") for o in settings.cors_origin_list}
                origin = request.headers.get("origin")
                referer = request.headers.get("referer")
                candidate_origin: str | None = None
                if origin:
                    candidate_origin = origin.rstrip("/")
                elif referer:
                    parts = urlsplit(referer)
                    if parts.scheme and parts.netloc:
                        candidate_origin = f"{parts.scheme}://{parts.netloc}".rstrip("/")
                    else:
                        candidate_origin = ""
                if candidate_origin is None or candidate_origin not in allowed:
                    body = ErrorResponse(
                        detail="Cross-origin request rejected by CSRF protection.",
                        code="FORBIDDEN",
                        where=request.url.path,
                        retryable=False,
                    )
                    return JSONResponse(
                        status_code=status.HTTP_403_FORBIDDEN,
                        content=body.model_dump(),
                    )
        return await call_next(request)

    @application.middleware("http")
    async def structured_request_logging(request: Request, call_next):  # type: ignore[no-untyped-def]
        raw_req_id = request.headers.get("X-Request-ID", "")
        request_id = raw_req_id if REQUEST_ID_RE.match(raw_req_id) else uuid.uuid4().hex[:12]
        start = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if get_settings().app_env == "production":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        user_id = getattr(request.state, "user_id", None)
        logger.info(
            "HTTP request completed",
            extra={
                "request_id": request_id,
                "audit_data": {
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                    "user_id": user_id,
                },
            },
        )
        return response

    @application.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
        body = ErrorResponse(
            detail=str(exc.detail),
            code=STATUS_TO_CODE.get(exc.status_code, "API_ERROR"),
            where=request.url.path,
            retryable=exc.status_code >= 500 or exc.status_code == 429,
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=body.model_dump(exclude_none=True),
            headers=exc.headers,
        )

    @application.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        first_err = exc.errors()[0] if exc.errors() else {"msg": "Invalid request payload"}
        loc = ".".join(str(part) for part in first_err.get("loc", []))
        detail = f"{loc}: {first_err.get('msg')}" if loc else str(first_err.get("msg"))
        body = ErrorResponse(
            detail=detail,
            code="VALIDATION_ERROR",
            where=request.url.path,
            retryable=False,
        )
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content=body.model_dump(exclude_none=True),
        )

    @application.exception_handler(RateLimitExceeded)
    async def rate_limit_handler(request: Request, _exc: RateLimitExceeded) -> JSONResponse:
        from app.core.logging import log_security_event

        log_security_event(
            "auth.rate_limited",
            user_id=getattr(request.state, "user_id", None),
            path=request.url.path,
        )
        body = ErrorResponse(
            detail="Rate limit exceeded. Retry shortly.",
            code="RATE_LIMITED",
            where=request.url.path,
            retryable=True,
        )
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content=body.model_dump(exclude_none=True),
        )

    @application.exception_handler(ValueError)
    async def value_error_handler(request: Request, exc: ValueError) -> JSONResponse:
        body = ErrorResponse(
            detail=str(exc),
            code="BAD_REQUEST",
            where=request.url.path,
            retryable=False,
        )
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content=body.model_dump(exclude_none=True),
        )

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        raw_req_id = request.headers.get("X-Request-ID", "")
        request_id = raw_req_id if REQUEST_ID_RE.match(raw_req_id) else uuid.uuid4().hex[:12]
        logger.exception(
            "Unhandled server exception",
            extra={"request_id": request_id},
            exc_info=exc,
        )
        body = ErrorResponse(
            detail="An unexpected internal error occurred.",
            code="INTERNAL_ERROR",
            where=request.url.path,
            retryable=True,
            requestId=request_id,
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=body.model_dump(exclude_none=True),
            headers={"X-Request-ID": request_id},
        )

    @application.get("/health", response_model=HealthResponse, tags=["health"])
    def health_check(db: Session = Depends(get_db)) -> JSONResponse:
        cfg = get_settings()
        try:
            db.execute(text("SELECT 1"))
            payload = HealthResponse(
                status="ok",
                service="finsight-backend",
                environment=cfg.app_env,
                database="connected",
            )
            return JSONResponse(status_code=status.HTTP_200_OK, content=payload.model_dump())
        except SQLAlchemyError:
            payload = HealthResponse(
                status="degraded",
                service="finsight-backend",
                environment=cfg.app_env,
                database="error",
            )
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content=payload.model_dump(),
            )

    @application.get("/health/ready", tags=["health"])
    def readiness_check(db: Session = Depends(get_db)) -> JSONResponse:
        cfg = get_settings()
        aws_configured = bool(cfg.aws_role_arn.strip())
        ai_key_configured = bool(cfg.ai_api_key.strip()) and "change_me" not in cfg.ai_api_key.lower()
        try:
            db.execute(text("SELECT 1"))
            db_ok = True
        except SQLAlchemyError:
            db_ok = False

        status_code = status.HTTP_200_OK if db_ok else status.HTTP_503_SERVICE_UNAVAILABLE
        if cfg.app_env == "production":
            return JSONResponse(
                status_code=status_code,
                content={"status": "ready" if db_ok else "degraded", "database": "ok" if db_ok else "error"},
            )

        ready_payload = ReadinessResponse(
            status="ready" if db_ok else "degraded",
            service="finsight-backend",
            environment=cfg.app_env,
            database="connected" if db_ok else "error",
            awsRoleConfigured=aws_configured,
            aiProviderMode=cfg.ai_provider,
            aiKeyConfigured=ai_key_configured,
        )
        return JSONResponse(
            status_code=status_code,
            content=ready_payload.model_dump(),
        )

    application.include_router(auth.router)
    application.include_router(findings.router)
    application.include_router(scans.router)
    application.include_router(costs.router)
    application.include_router(remediation.router)
    application.include_router(rules.router)
    application.include_router(ai.router)
    application.include_router(overview.router)
    application.include_router(overview.aws_accounts_router)
    application.include_router(settings_routes.router)
    application.include_router(account.router)
    return application


app = create_app()
