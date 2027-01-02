from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import uuid

from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.aws.client import AwsClientError, ReadOnlyAwsSessionFactory
from app.aws.collector import AwsResourceCollector
from app.core.config import Settings, get_settings
from app.core.logging import get_audit_logger, redact_value
from app.models.tables import (
    AnalysisHistory,
    DetectionRule,
    Finding,
    FindingEvidence,
    Scan,
    ScanFindingSnapshot,
    User,
)
from app.repositories.scan_repository import ScanRepository, finding_to_schema, scan_to_schema
from app.repositories.user_repository import UserRepository
from app.rules import evaluate_all_rules
from app.rules.base import CandidateFinding, RuleRuleConfig, SavingsData, ScanInventory
from app.schemas.finsight import (
    Finding as FindingSchema,
    FindingStatus,
    Scan as ScanSchema,
    ScanComparison,
)

audit_logger = get_audit_logger("finsight.scan")

PricingHook = Callable[[Session, list[CandidateFinding], datetime], list[CandidateFinding]]


def _round_usd_decimal(value: float) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def reap_stale_running_scans(db: Session, *, stale_minutes: int = 15) -> int:
    """Marks abandoned in-process BackgroundTasks scans as failed after process restarts."""
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=stale_minutes)
    stale_scans = list(
        db.execute(
            select(Scan).where(Scan.status == "running", Scan.started_at < cutoff)
        ).scalars()
    )
    now = datetime.now(timezone.utc)
    for scan in stale_scans:
        started = scan.started_at
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        scan.status = "failed"
        scan.finished_at = now
        scan.duration_seconds = max(0, int((now - started).total_seconds()))
        scan.error = (
            "Scan interrupted before completion (worker restarted or timed out while running)."
        )
    if stale_scans:
        db.commit()
    return len(stale_scans)


class ScanOrchestrator:
    """Coordinates read-only AWS scans, stage persistence, deduplication, and scan comparisons."""

    def __init__(
        self,
        *,
        settings: Settings | None = None,
        session_factory_provider: Callable[[Settings], ReadOnlyAwsSessionFactory] | None = None,
        pricing_hook: PricingHook | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._session_factory_provider = session_factory_provider or (
            lambda cfg: ReadOnlyAwsSessionFactory(cfg)
        )
        self._pricing_hook = pricing_hook

    def resolve_sandbox_account_id(self) -> str:
        role_arn = self._settings.aws_role_arn.strip()
        parts = role_arn.split(":")
        if len(parts) >= 5 and len(parts[4]) == 12 and parts[4].isdigit():
            return parts[4]
        return "sandbox-default"

    def enqueue_scan(
        self,
        *,
        db: Session,
        background_tasks: BackgroundTasks,
        user: User,
        account_id: str | None = None,
        regions: list[str] | None = None,
    ) -> ScanSchema:
        UserRepository(db).ensure_default_rules(user)
        reap_stale_running_scans(db, stale_minutes=self._settings.scan_stale_minutes)

        _ = account_id  # Server-configured sandbox IAM role governs the target AWS account.
        target_account = self.resolve_sandbox_account_id()
        existing_running = db.execute(
            select(Scan).where(
                Scan.user_id == user.id,
                Scan.status == "running",
            )
        ).scalar_one_or_none()
        if existing_running is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A scan is already running for this AWS account.",
            )

        requested_regions = [
            r.strip() for r in (regions or self._settings.aws_scan_region_list) if r.strip()
        ]
        scan = Scan(
            user_id=user.id,
            account_id=target_account,
            started_at=datetime.now(timezone.utc),
            status="running",
            progress_stage="discovering",
            progress_percent=5,
            triggered_by=f"Manual Scan ({user.full_name})",
            regions=requested_regions or [self._settings.aws_region],
            resources_scanned=0,
            findings_count=0,
            total_monthly_savings_usd=Decimal("0.00"),
        )
        db.add(scan)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A scan is already running for this AWS account.",
            ) from exc
        db.add(
            AnalysisHistory(
                user_id=user.id,
                account_id=target_account,
                actor=user.full_name,
                category="scan",
                action="Started read-only AWS scan",
                target=str(scan.id),
                metadata_json={"regions": scan.regions},
            )
        )
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A scan is already running for this AWS account.",
            ) from exc
        db.refresh(scan)

        from app.core.scan_queue import ScanJob, ScanQueue, redis_enabled

        if redis_enabled():
            ScanQueue().enqueue(
                ScanJob(
                    scan_id=str(scan.id),
                    user_id=str(user.id),
                    requested_regions=requested_regions or None,
                )
            )
        else:
            bg_session_factory = sessionmaker(
                bind=db.get_bind(),
                autocommit=False,
                autoflush=False,
            )
            background_tasks.add_task(
                self.execute_scan_background,
                scan_id=scan.id,
                user_id=user.id,
                requested_regions=requested_regions or None,
                session_maker=bg_session_factory,
            )
        return scan_to_schema(scan)

    def execute_scan_background(
        self,
        *,
        scan_id: uuid.UUID,
        user_id: uuid.UUID,
        requested_regions: list[str] | None,
        session_maker: sessionmaker[Session],
    ) -> None:
        with session_maker() as db:
            scan = db.execute(
                select(Scan).where(Scan.id == scan_id, Scan.user_id == user_id)
            ).scalar_one_or_none()
            if scan is None:
                return

            try:
                rule_rows = list(
                    db.execute(
                        select(DetectionRule).where(DetectionRule.user_id == user_id)
                    ).scalars()
                )
                rule_configs = {
                    row.rule_id: RuleRuleConfig(
                        rule_id=row.rule_id,  # type: ignore[arg-type]
                        name=row.name,
                        enabled=row.enabled,
                        default_severity=row.default_severity,  # type: ignore[arg-type]
                        lookback_days=row.lookback_days,
                        thresholds=dict(row.thresholds_json or {}),
                    )
                    for row in rule_rows
                }
                lookback_days = max(
                    [cfg.lookback_days for key, cfg in rule_configs.items() if key in {"ec2_idle", "rds_idle"}],
                    default=14,
                )

                # Stage 1: discovering
                self._update_stage(db, scan, "discovering", 15)
                aws_ctx = self._session_factory_provider(self._settings).assume_readonly_session()
                collector = AwsResourceCollector(aws_ctx)
                scan_now = datetime.now(timezone.utc)
                inventory: ScanInventory = collector.collect_resources_only(
                    regions=requested_regions,
                    scan_now=scan_now,
                )
                scan.account_id = aws_ctx.account_id or scan.account_id
                scan.regions = list(inventory.regions)
                scan.resources_scanned = inventory.total_resources_count
                db.commit()

                # Stage 2: collecting_metrics
                self._update_stage(db, scan, "collecting_metrics", 45)
                collector.collect_metrics_for_inventory(inventory, lookback_days=lookback_days)
                db.commit()

                # Stage 3: evaluating_rules
                self._update_stage(db, scan, "evaluating_rules", 75)
                candidates = evaluate_all_rules(inventory, rule_configs)

                # Stage 4: calculating_savings
                self._update_stage(db, scan, "calculating_savings", 90)
                if self._pricing_hook is not None:
                    candidates = self._pricing_hook(db, candidates, scan_now)
                else:
                    from app.pricing.calculator import apply_deterministic_pricing
                    from app.pricing.catalog import AwsPricingCatalogClient
                    from app.pricing.sync import PricingService

                    pricing_service = PricingService(
                        db, catalog=AwsPricingCatalogClient(aws_ctx)
                    )
                    candidates = apply_deterministic_pricing(
                        db, candidates, scan_now, pricing_service=pricing_service
                    )

                persisted_findings = self._persist_scan_results(
                    db=db,
                    scan=scan,
                    user_id=user_id,
                    candidates=candidates,
                    scanned_regions=inventory.successful_regions,
                    scan_now=scan_now,
                )

                finished_at = datetime.now(timezone.utc)
                started_at = scan.started_at
                if started_at.tzinfo is None:
                    started_at = started_at.replace(tzinfo=timezone.utc)

                open_savings = sum(
                    (
                        f.savings_monthly_usd
                        for f in persisted_findings
                        if f.status in {"open", "accepted"}
                    ),
                    Decimal("0.00"),
                )
                scan.status = "completed"
                scan.progress_stage = "calculating_savings"
                scan.progress_percent = 100
                scan.finished_at = finished_at
                scan.duration_seconds = max(0, int((finished_at - started_at).total_seconds()))
                scan.findings_count = len(persisted_findings)
                scan.total_monthly_savings_usd = open_savings

                partial_notes: list[str] = []
                if inventory.region_errors:
                    failed_regions = ", ".join(sorted(inventory.region_errors))
                    partial_notes.append(f"Partial discovery warnings in: {failed_regions}.")
                if inventory.metric_errors:
                    partial_notes.append(
                        f"{len(inventory.metric_errors)} CloudWatch metric lookup(s) skipped due to errors."
                    )
                if partial_notes:
                    scan.error = str(redact_value("error", " ".join(partial_notes)))

                db.add(
                    AnalysisHistory(
                        user_id=user_id,
                        account_id=scan.account_id,
                        actor="FinSight Scanner",
                        category="scan",
                        action=(
                            f"Completed scan ({scan.resources_scanned} resources, "
                            f"{scan.findings_count} findings)"
                            + (" with partial warnings" if partial_notes else "")
                        ),
                        target=str(scan.id),
                        metadata_json={
                            "regions": scan.regions,
                            "successfulRegions": inventory.successful_regions,
                            "regionErrorCount": len(inventory.region_errors),
                            "metricErrorCount": len(inventory.metric_errors),
                            "resourcesScanned": scan.resources_scanned,
                            "findingsCount": scan.findings_count,
                        },
                    )
                )
                db.commit()

                audit_logger.info(
                    "Scan completed cleanly" if not partial_notes else "Scan completed with partial warnings",
                    extra={
                        "audit_data": {
                            "scan_id": str(scan.id),
                            "resources_scanned": scan.resources_scanned,
                            "findings_count": scan.findings_count,
                            "region_error_count": len(inventory.region_errors),
                            "metric_error_count": len(inventory.metric_errors),
                        }
                    },
                )
            except Exception as exc:
                db.rollback()
                failed_scan = db.execute(
                    select(Scan).where(Scan.id == scan_id, Scan.user_id == user_id)
                ).scalar_one_or_none()
                if failed_scan is None:
                    return
                finished_at = datetime.now(timezone.utc)
                started_at = failed_scan.started_at
                if started_at.tzinfo is None:
                    started_at = started_at.replace(tzinfo=timezone.utc)

                if isinstance(exc, AwsClientError):
                    safe_message = str(exc)
                else:
                    safe_message = "Unexpected error while executing AWS scan."
                safe_message = str(redact_value("error", safe_message))

                failed_scan.status = "failed"
                failed_scan.finished_at = finished_at
                failed_scan.duration_seconds = max(
                    0, int((finished_at - started_at).total_seconds())
                )
                failed_scan.error = safe_message

                db.add(
                    AnalysisHistory(
                        user_id=user_id,
                        account_id=failed_scan.account_id,
                        actor="FinSight Scanner",
                        category="scan",
                        action="AWS scan failed",
                        target=str(failed_scan.id),
                        metadata_json={"error": safe_message},
                    )
                )
                db.commit()
                audit_logger.error(
                    "AWS scan failed",
                    extra={"audit_data": {"scan_id": str(scan_id), "error": safe_message}},
                )

    def _update_stage(self, db: Session, scan: Scan, stage: str, percent: int) -> None:
        scan.progress_stage = stage
        scan.progress_percent = percent
        db.commit()

    def _persist_scan_results(
        self,
        *,
        db: Session,
        scan: Scan,
        user_id: uuid.UUID,
        candidates: list[CandidateFinding],
        scanned_regions: list[str],
        scan_now: datetime,
    ) -> list[Finding]:
        # Deduplicate candidates within a single scan by (rule_id, resource_id)
        unique_candidates: dict[tuple[str, str], CandidateFinding] = {}
        for cand in candidates:
            unique_candidates[(cand.rule_id, cand.resource_id)] = cand

        existing_findings = {
            (f.rule_id, f.resource_id): f
            for f in db.execute(
                select(Finding).where(
                    Finding.user_id == user_id,
                    Finding.account_id == scan.account_id,
                )
            ).scalars()
        }

        persisted: list[Finding] = []
        observed_keys: set[tuple[str, str]] = set()

        for key, cand in unique_candidates.items():
            observed_keys.add(key)
            existing = existing_findings.get(key)
            savings: SavingsData = cand.savings
            series_payload = [
                {
                    "date": pt.date,
                    **({"cpuPercent": pt.cpu_percent} if pt.cpu_percent is not None else {}),
                    **({"networkMbps": pt.network_mbps} if pt.network_mbps is not None else {}),
                    **({"iops": pt.iops} if pt.iops is not None else {}),
                    **({"connections": pt.connections} if pt.connections is not None else {}),
                }
                for pt in cand.utilization_series
            ]

            if existing is None:
                finding_row = Finding(
                    user_id=user_id,
                    scan_id=scan.id,
                    account_id=scan.account_id,
                    rule_id=cand.rule_id,
                    rule_name=cand.rule_name,
                    title=cand.title,
                    severity=cand.severity,
                    status="open",
                    aws_service=cand.aws_service,
                    region=cand.region,
                    resource_id=cand.resource_id,
                    resource_name=cand.resource_name,
                    resource_type=cand.resource_type,
                    detected_at=scan_now,
                    current_monthly_cost=_round_usd_decimal(cand.current_monthly_cost),
                    tags=dict(cand.tags),
                    utilization_series=series_payload,
                    savings_monthly_usd=_round_usd_decimal(savings.monthly_usd),
                    savings_formula=savings.formula,
                    savings_inputs=dict(savings.inputs),
                    price_source=savings.price_source,
                    price_retrieved_at=savings.price_retrieved_at,
                    savings_limitations=list(savings.limitations),
                    confidence=savings.confidence,
                )
                db.add(finding_row)
                db.flush()
            else:
                finding_row = existing
                previous_savings = _round_usd_decimal(float(finding_row.savings_monthly_usd))
                previous_formula = finding_row.savings_formula
                reopened = finding_row.status == "resolved"
                new_savings = _round_usd_decimal(savings.monthly_usd)

                finding_row.scan_id = scan.id
                finding_row.rule_name = cand.rule_name
                finding_row.title = cand.title
                finding_row.severity = cand.severity
                # Re-open if previously resolved; preserve accepted / ignored triage choices
                if reopened:
                    finding_row.status = "open"
                finding_row.region = cand.region
                finding_row.resource_name = cand.resource_name
                finding_row.resource_type = cand.resource_type
                finding_row.current_monthly_cost = _round_usd_decimal(cand.current_monthly_cost)
                finding_row.tags = dict(cand.tags)
                finding_row.utilization_series = series_payload
                finding_row.savings_monthly_usd = new_savings
                finding_row.savings_formula = savings.formula
                finding_row.savings_inputs = dict(savings.inputs)
                finding_row.price_source = savings.price_source
                finding_row.price_retrieved_at = savings.price_retrieved_at
                finding_row.savings_limitations = list(savings.limitations)
                finding_row.confidence = savings.confidence
                if reopened or previous_savings != new_savings or previous_formula != savings.formula:
                    finding_row.explanation_json = None

                # Replace stale evidence rows cleanly on repeat scan
                for old_ev in list(finding_row.evidence_rows):
                    db.delete(old_ev)
                db.flush()

            for ev in cand.evidence:
                db.add(
                    FindingEvidence(
                        finding_id=finding_row.id,
                        metric=ev.metric,
                        value=ev.value,
                        observed_at=ev.observed_at,
                        threshold=ev.threshold,
                        window=ev.window,
                        source=ev.source,
                    )
                )

            db.add(
                ScanFindingSnapshot(
                    scan_id=scan.id,
                    finding_id=finding_row.id,
                    rule_id=finding_row.rule_id,
                    resource_id=finding_row.resource_id,
                    status_at_scan=finding_row.status,
                    savings_monthly_usd=finding_row.savings_monthly_usd,
                )
            )
            persisted.append(finding_row)

        # Transition open findings in scanned regions that disappeared to 'resolved' (preserve history!)
        region_set = set(scanned_regions)
        for key, existing in existing_findings.items():
            if key not in observed_keys and existing.region in region_set and existing.status == "open":
                existing.status = "resolved"

        db.flush()
        return persisted

    def compare_scans(
        self,
        *,
        db: Session,
        user_id: uuid.UUID,
        base_scan_id: uuid.UUID,
        target_scan_id: uuid.UUID,
    ) -> ScanComparison:
        base_scan = db.execute(
            select(Scan).where(Scan.id == base_scan_id, Scan.user_id == user_id)
        ).scalar_one_or_none()
        target_scan = db.execute(
            select(Scan).where(Scan.id == target_scan_id, Scan.user_id == user_id)
        ).scalar_one_or_none()
        if base_scan is None or target_scan is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or both scan IDs were not found.",
            )

        base_snaps = list(
            db.execute(
                select(ScanFindingSnapshot).where(ScanFindingSnapshot.scan_id == base_scan.id)
            ).scalars()
        )
        target_snaps = list(
            db.execute(
                select(ScanFindingSnapshot).where(ScanFindingSnapshot.scan_id == target_scan.id)
            ).scalars()
        )

        base_ids = {s.finding_id for s in base_snaps}
        target_ids = {s.finding_id for s in target_snaps}

        all_ids = list(base_ids | target_ids)
        findings_map: dict[uuid.UUID, FindingSchema] = {}
        if all_ids:
            finding_rows = ScanRepository(db).get_findings_by_ids(user_id, all_ids)
            findings_map = {fid: finding_to_schema(row) for fid, row in finding_rows.items()}

        new_findings = [
            findings_map[fid] for fid in target_ids - base_ids if fid in findings_map
        ]
        resolved_findings = [
            findings_map[fid] for fid in base_ids - target_ids if fid in findings_map
        ]
        unchanged_findings = [
            findings_map[fid] for fid in base_ids & target_ids if fid in findings_map
        ]

        return ScanComparison(
            baseScanId=str(base_scan.id),
            targetScanId=str(target_scan.id),
            newFindings=new_findings,
            resolvedFindings=resolved_findings,
            unchangedFindings=unchanged_findings,
        )

    def update_finding_status(
        self,
        *,
        db: Session,
        user: User,
        finding_id: uuid.UUID,
        new_status: FindingStatus,
    ) -> FindingSchema:
        finding = db.execute(
            select(Finding).where(Finding.id == finding_id, Finding.user_id == user.id)
        ).scalar_one_or_none()
        if finding is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Finding not found.",
            )
        old_status = finding.status
        finding.status = new_status
        db.add(
            AnalysisHistory(
                user_id=user.id,
                account_id=finding.account_id,
                actor=user.full_name,
                category="finding",
                action=f"Changed finding status from {old_status} to {new_status}",
                target=finding.resource_id,
                metadata_json={"findingId": str(finding.id), "ruleId": finding.rule_id},
            )
        )
        db.commit()
        db.refresh(finding)
        return finding_to_schema(finding)
