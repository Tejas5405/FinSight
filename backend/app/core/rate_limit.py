from slowapi import Limiter
from slowapi.util import get_remote_address

# Shared per-process rate limiter (multi-worker production deployments should back
# slowapi with a shared storage URI or enforce equivalent edge limits at Nginx/WAF).
limiter = Limiter(key_func=get_remote_address, default_limits=["120/minute"])
