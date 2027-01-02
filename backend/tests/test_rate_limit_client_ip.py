from collections.abc import Generator

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from main import create_app


class SimulateUntrustedForwardedClientMiddleware:
    """Mimic uvicorn --forwarded-allow-ips='*': client becomes leftmost X-Forwarded-For."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            headers = {key.decode("latin1"): value.decode("latin1") for key, value in scope.get("headers", [])}
            forwarded = headers.get("x-forwarded-for", "")
            leftmost = forwarded.split(",")[0].strip()
            if leftmost:
                scope["client"] = (leftmost, 0)
        await self.app(scope, receive, send)


def _request_with_xff(xff: str, client_host: str = "10.0.0.8") -> object:
    from starlette.requests import Request

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "https",
        "path": "/api/auth/login",
        "raw_path": b"/api/auth/login",
        "query_string": b"",
        "headers": [(b"x-forwarded-for", xff.encode("latin1"))],
        "client": (client_host, 12345),
        "server": ("testserver", 443),
    }
    return Request(scope)


def test_spoofed_leftmost_xff_does_not_change_rate_limit_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.core.rate_limit import get_rate_limit_client_ip

    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "1")
    get_settings.cache_clear()

    first = get_rate_limit_client_ip(_request_with_xff("198.51.100.10, 203.0.113.50"))  # type: ignore[arg-type]
    second = get_rate_limit_client_ip(_request_with_xff("192.0.2.99, 203.0.113.50"))  # type: ignore[arg-type]
    assert first == "203.0.113.50"
    assert second == first


def test_distinct_real_clients_get_distinct_keys_with_configured_hops(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.core.rate_limit import get_rate_limit_client_ip

    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "2")
    get_settings.cache_clear()

    client_a = get_rate_limit_client_ip(
        _request_with_xff("198.51.100.10, 203.0.113.10, 192.0.2.80")  # type: ignore[arg-type]
    )
    client_b = get_rate_limit_client_ip(
        _request_with_xff("198.51.100.10, 203.0.113.20, 192.0.2.80")  # type: ignore[arg-type]
    )
    assert client_a == "203.0.113.10"
    assert client_b == "203.0.113.20"
    assert client_a != client_b


def _proxy_client(
    monkeypatch: pytest.MonkeyPatch,
    db_session: Session,
    hops: str,
) -> Generator[TestClient, None, None]:
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", hops)
    get_settings.cache_clear()
    app = create_app()
    app.add_middleware(SimulateUntrustedForwardedClientMiddleware)

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(
        app,
        base_url="https://testserver",
        headers={"Origin": "http://localhost:3000"},
    ) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_password_reset_rate_limit_holds_when_spoofed_xff_rotates(
    monkeypatch: pytest.MonkeyPatch, db_session: Session
) -> None:
    limiter.reset()
    try:
        for client in _proxy_client(monkeypatch, db_session, "1"):
            statuses = []
            for index in range(6):
                response = client.post(
                    "/api/auth/password-reset/request",
                    json={"email": "nobody@finsight.dev"},
                    headers={"X-Forwarded-For": f"198.51.100.{index}, 203.0.113.50"},
                )
                statuses.append(response.status_code)
            assert statuses[:5] == [200] * 5
            assert statuses[5] == 429
    finally:
        limiter.reset()
