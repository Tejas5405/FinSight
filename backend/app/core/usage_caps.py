from collections import defaultdict
from datetime import datetime, timezone
from threading import Lock

from fastapi import HTTPException, status

from app.core.logging import log_security_event

_lock = Lock()
_minute_counts: dict[tuple[str, str, str], int] = defaultdict(int)
_daily_counts: dict[tuple[str, str, str], int] = defaultdict(int)


def reset_usage_caps() -> None:
    with _lock:
        _minute_counts.clear()
        _daily_counts.clear()


def consume_user_quota(
    *,
    user_id: str,
    bucket: str,
    per_minute: int,
    daily: int,
    minute_message: str,
    daily_message: str,
) -> None:
    now = datetime.now(timezone.utc)
    minute_key = (user_id, bucket, now.strftime("%Y-%m-%dT%H:%M"))
    daily_key = (user_id, bucket, now.strftime("%Y-%m-%d"))
    with _lock:
        if per_minute > 0 and _minute_counts[minute_key] >= per_minute:
            log_security_event("auth.rate_limited", user_id=user_id, bucket=bucket)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=minute_message,
            )
        if daily > 0 and _daily_counts[daily_key] >= daily:
            log_security_event("auth.daily_cap", user_id=user_id, bucket=bucket)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=daily_message,
            )
        _minute_counts[minute_key] += 1
        _daily_counts[daily_key] += 1
