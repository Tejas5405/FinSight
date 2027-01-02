from limits.storage import storage_from_string
from limits.strategies import STRATEGIES
from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request

from app.core.config import get_settings


def _forwarded_for_hops(request: Request) -> list[str]:
    values: list[str] = []
    for header_value in request.headers.getlist("x-forwarded-for"):
        values.extend(part.strip() for part in header_value.split(",") if part.strip())
    return values


def get_rate_limit_client_ip(request: Request) -> str:
    """Return the client IP used as the SlowAPI key.

    Count TRUSTED_PROXY_HOPS from the right of X-Forwarded-For so a client-prepended
    leftmost value cannot rotate the key. Fall back to the TCP peer when the header
    is missing or shorter than the configured hop count.
    """
    hops = get_settings().trusted_proxy_hops
    forwarded = _forwarded_for_hops(request)
    if hops > 0 and len(forwarded) >= hops:
        return forwarded[-hops]
    return get_remote_address(request)


# Shared per-process rate limiter. When REDIS_URL is set, SlowAPI stores counters in Redis
# so multi-worker deployments share the same limits.
limiter = Limiter(key_func=get_rate_limit_client_ip, default_limits=["120/minute"])


def configure_rate_limiter() -> None:
    settings = get_settings()
    storage_uri = settings.redis_url.strip() or "memory://"
    limiter._storage_uri = storage_uri
    limiter._storage = storage_from_string(storage_uri)
    strategy = limiter._strategy or "fixed-window"
    limiter._limiter = STRATEGIES[strategy](limiter._storage)
    limiter._storage_dead = False


configure_rate_limiter()
