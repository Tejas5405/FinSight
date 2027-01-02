from limits.storage import storage_from_string
from limits.strategies import STRATEGIES
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import get_settings

# Shared per-process rate limiter. When REDIS_URL is set, SlowAPI stores counters in Redis
# so multi-worker deployments share the same limits.
limiter = Limiter(key_func=get_remote_address, default_limits=["120/minute"])


def configure_rate_limiter() -> None:
    settings = get_settings()
    storage_uri = settings.redis_url.strip() or "memory://"
    limiter._storage_uri = storage_uri
    limiter._storage = storage_from_string(storage_uri)
    strategy = limiter._strategy or "fixed-window"
    limiter._limiter = STRATEGIES[strategy](limiter._storage)
    limiter._storage_dead = False


configure_rate_limiter()
