from __future__ import annotations

from dataclasses import dataclass
import json
import logging
import threading
from typing import Any
import uuid

from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.core.database import SessionLocal

logger = logging.getLogger("finsight.scan_queue")

SCAN_JOBS_KEY = "finsight:scan_jobs"
SCAN_PROCESSING_KEY = "finsight:scan_jobs:processing"


@dataclass
class ScanJob:
    scan_id: str
    user_id: str
    requested_regions: list[str] | None = None
    raw: str | None = None

    def dumps(self) -> str:
        return json.dumps(
            {
                "scan_id": self.scan_id,
                "user_id": self.user_id,
                "requested_regions": self.requested_regions,
            },
            separators=(",", ":"),
        )

    @classmethod
    def loads(cls, raw: str) -> ScanJob:
        payload = json.loads(raw)
        regions = payload.get("requested_regions")
        return cls(
            scan_id=str(payload["scan_id"]),
            user_id=str(payload["user_id"]),
            requested_regions=list(regions) if isinstance(regions, list) else None,
            raw=raw,
        )


def redis_enabled() -> bool:
    return bool(get_settings().redis_url.strip())


def get_redis_client(redis_url: str | None = None) -> Any:
    import redis

    url = (redis_url or get_settings().redis_url).strip()
    return redis.Redis.from_url(url, decode_responses=True)


class ScanQueue:
    def __init__(self, redis_url: str | None = None) -> None:
        self.redis_url = (redis_url or get_settings().redis_url).strip()
        self.client = get_redis_client(self.redis_url)

    def enqueue(self, job: ScanJob) -> None:
        self.client.lpush(SCAN_JOBS_KEY, job.dumps())

    def claim(self, timeout_seconds: int = 5) -> ScanJob | None:
        raw = self.client.brpoplpush(SCAN_JOBS_KEY, SCAN_PROCESSING_KEY, timeout=timeout_seconds)
        if not raw:
            return None
        return ScanJob.loads(str(raw))

    def ack(self, job: ScanJob) -> None:
        raw = job.raw or job.dumps()
        self.client.lrem(SCAN_PROCESSING_KEY, 1, raw)


def recover_in_flight_jobs(redis_url: str | None = None) -> int:
    client = get_redis_client(redis_url)
    recovered = 0
    while True:
        raw = client.rpoplpush(SCAN_PROCESSING_KEY, SCAN_JOBS_KEY)
        if not raw:
            break
        recovered += 1
    return recovered


class ScanWorker:
    """Background Redis consumer that survives API process restarts via durable lists."""

    def __init__(self, session_factory: sessionmaker | None = None) -> None:
        self._session_factory = session_factory or SessionLocal
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        recover_in_flight_jobs()
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="finsight-scan-worker", daemon=True)
        self._thread.start()
        logger.info("Redis scan worker started")

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=2)
            self._thread = None

    def _run(self) -> None:
        from app.services.scan_service import ScanOrchestrator

        queue = ScanQueue()
        orchestrator = ScanOrchestrator()
        while not self._stop.is_set():
            try:
                job = queue.claim(timeout_seconds=2)
            except Exception:
                logger.exception("Failed to claim scan job from Redis")
                self._stop.wait(1)
                continue
            if job is None:
                continue
            try:
                orchestrator.execute_scan_background(
                    scan_id=uuid.UUID(job.scan_id),
                    user_id=uuid.UUID(job.user_id),
                    requested_regions=job.requested_regions,
                    session_maker=self._session_factory,
                )
            except Exception:
                logger.exception("Scan worker failed while executing job %s", job.scan_id)
            finally:
                try:
                    queue.ack(job)
                except Exception:
                    logger.exception("Failed to ack scan job %s", job.scan_id)


_worker: ScanWorker | None = None


def start_scan_worker_if_configured() -> None:
    global _worker
    if not redis_enabled():
        return
    if _worker is None:
        _worker = ScanWorker()
    _worker.start()


def stop_scan_worker() -> None:
    global _worker
    if _worker is not None:
        _worker.stop()
        _worker = None
