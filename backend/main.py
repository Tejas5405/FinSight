from contextlib import asynccontextmanager
import time
import uuid
from collections.abc import AsyncIterator

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from slowapi.util import get_remote_address
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.routes import ai, auth, costs, findings, overview, remediation, rules, scans
from app.core.config import get_settings
from app.core.database import get_db
from app.core.logging import get_structured_logger
from app.schemas.common import ErrorResponse, HealthResponse

logger = get_structured_logger("finsight.api")
limiter = Limiter(key_func=get_remote_address, default_limits=["120/minute"])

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
    logger.info(
        "FinSight API starting",
        extra={"audit_data": {"app_env": settings.app_env, "ai_provider": settings.ai_provider}},
    )
    yield
    logger.info("FinSight API shutting down")


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        description="FinSight Cloud FinOps Backend (Phase 1 Foundation)",
        lifespan=lifespan,
    )

    application.state.limiter = limiter
    application.add_middleware(SlowAPIMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @application.middleware("http")
    async def structured_request_logging(request: Request, call_next):  # type: ignore[no-untyped-def]
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
        start = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        logger.info(
            "HTTP request completed",
            extra={
                "request_id": request_id,
                "audit_data": {
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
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
            content=body.model_dump(),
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
        return JSONResponse(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, content=body.model_dump())

    @application.exception_handler(RateLimitExceeded)
    async def rate_limit_handler(request: Request, _exc: RateLimitExceeded) -> JSONResponse:
        body = ErrorResponse(
            detail="Rate limit exceeded. Retry shortly.",
            code="RATE_LIMITED",
            where=request.url.path,
            retryable=True,
        )
        return JSONResponse(status_code=status.HTTP_429_TOO_MANY_REQUESTS, content=body.model_dump())

    @application.exception_handler(ValueError)
    async def value_error_handler(request: Request, exc: ValueError) -> JSONResponse:
        body = ErrorResponse(
            detail=str(exc),
            code="BAD_REQUEST",
            where=request.url.path,
            retryable=False,
        )
        return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content=body.model_dump())

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server exception", exc_info=exc)
        body = ErrorResponse(
            detail="An unexpected internal error occurred.",
            code="INTERNAL_ERROR",
            where=request.url.path,
            retryable=True,
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=body.model_dump(),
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

    application.include_router(auth.router)
    application.include_router(findings.router)
    application.include_router(scans.router)
    application.include_router(costs.router)
    application.include_router(remediation.router)
    application.include_router(rules.router)
    application.include_router(ai.router)
    application.include_router(overview.router)
    application.include_router(overview.aws_accounts_router)
    return application


app = create_app()
