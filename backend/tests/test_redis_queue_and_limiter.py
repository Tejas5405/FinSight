import json
import os
import shutil
import subprocess
import time
import uuid

import pytest

from app.core.config import get_settings
from app.core.rate_limit import configure_rate_limiter, limiter
from app.core.scan_queue import (
    SCAN_JOBS_KEY,
    SCAN_PROCESSING_KEY,
    ScanJob,
    ScanQueue,
    recover_in_flight_jobs,
)


def _redis_url() -> str:
    return os.environ.get("REDIS_URL", "redis://127.0.0.1:6379/15")


def _ensure_redis() -> str:
    url = _redis_url()
    try:
        import redis

        client = redis.Redis.from_url(url, socket_connect_timeout=0.4)
        if client.ping():
            return url
    except Exception:
        pass

    redis_server = shutil.which("redis-server")
    if redis_server:
        subprocess.run(
            [redis_server, "--daemonize", "yes", "--port", "6379", "--save", "", "--appendonly", "no"],
            check=False,
            capture_output=True,
        )
        time.sleep(0.3)
        import redis

        client = redis.Redis.from_url(url, socket_connect_timeout=0.8)
        if client.ping():
            return url

    pytest.skip("Redis is not available for durable queue / limiter tests")


def test_rate_limiter_uses_redis_storage_when_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    redis_url = _ensure_redis()
    monkeypatch.setenv("REDIS_URL", redis_url)
    get_settings.cache_clear()
    configure_rate_limiter()
    try:
        storage_name = type(limiter._storage).__name__
        assert "Redis" in storage_name
        assert limiter._storage_uri == redis_url
    finally:
        monkeypatch.delenv("REDIS_URL", raising=False)
        get_settings.cache_clear()
        configure_rate_limiter()
        limiter.reset()
    assert "Memory" in type(limiter._storage).__name__


def test_scan_job_survives_worker_restart_and_completes_after_redispatch() -> None:
    redis_url = _ensure_redis()
    import redis

    client = redis.Redis.from_url(redis_url, decode_responses=True)
    client.delete(SCAN_JOBS_KEY, SCAN_PROCESSING_KEY)

    queue = ScanQueue(redis_url)
    job = ScanJob(
        scan_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        requested_regions=["us-east-1"],
    )
    queue.enqueue(job)
    assert client.llen(SCAN_JOBS_KEY) == 1

    claimed = queue.claim(timeout_seconds=1)
    assert claimed is not None
    assert claimed.scan_id == job.scan_id
    assert client.llen(SCAN_JOBS_KEY) == 0
    assert client.llen(SCAN_PROCESSING_KEY) == 1

    # Simulate worker crash after claim: job remains in the processing list.
    recovered = recover_in_flight_jobs(redis_url)
    assert recovered == 1
    assert client.llen(SCAN_JOBS_KEY) == 1
    assert client.llen(SCAN_PROCESSING_KEY) == 0

    completed: list[str] = []

    def _handler(dispatched: ScanJob) -> None:
        completed.append(dispatched.scan_id)

    redispatched = queue.claim(timeout_seconds=1)
    assert redispatched is not None
    _handler(redispatched)
    queue.ack(redispatched)
    assert completed == [job.scan_id]
    assert client.llen(SCAN_JOBS_KEY) == 0
    assert client.llen(SCAN_PROCESSING_KEY) == 0
    leftover = client.lrange(SCAN_JOBS_KEY, 0, -1)
    assert leftover == []
    _ = json.dumps({"ok": True})
