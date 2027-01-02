from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
import uuid

from sqlalchemy import Select, case, desc, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.tables import (
    AnalysisHistory,
    CostSnapshot,
    DetectionRule,
    Finding,
    Scan,
    ScanFindingSnapshot,
)
from app.schemas.common import Paged
from app.schemas.finsight import (
    ActivityEventSchema,
    AwsService,
    DetectionRuleConfig,
    Evidence,
    Finding as FindingSchema,
    FindingExplanation,
    FindingSortField,
    FindingStatus,
    FindingsSummary,
    OverviewDailyTrend,
    OverviewRuleSavings,
    OverviewServiceSpend,
    OverviewSeverityCount,
    OverviewSummary,
    RuleId,
    SavingsEstimate,
    Scan as ScanSchema,
    ScanProgress,
    Severity,
    SortDirection,
    UtilizationPoint,
)


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def scan_to_schema(scan: Scan) -> ScanSchema:
    progress: ScanProgress | None = None
    if scan.progress_stage is not None and scan.progress_percent is not None:
        progress = ScanProgress(
            stage=scan.progress_stage,  # type: ignore[arg-type]
            percent=scan.progress_percent,
        )
    return ScanSchema(
        id=str(scan.id),
        accountId=scan.account_id,
        startedAt=_as_utc(scan.started_at),
        finishedAt=_as_utc(scan.finished_at) if scan.finished_at else None,
        durationSeconds=scan.duration_seconds,
        status=scan.status,  # type: ignore[arg-type]
        progress=progress,
        error=scan.error,
        triggeredBy=scan.triggered_by,
        regions=list(scan.regions or []),
        resourcesScanned=scan.resources_scanned,
        findingsCount=scan.findings_count,
        totalMonthlySavingsUsd=float(scan.total_monthly_savings_usd),
    )


def finding_to_schema(finding: Finding) -> FindingSchema:
    evidence_list = [
        Evidence(
            metric=ev.metric,
            value=ev.value,
            observedAt=_as_utc(ev.observed_at),
            threshold=ev.threshold,
            window=ev.window,
            source=ev.source,
        )
        for ev in finding.evidence_rows
    ]
    series = [UtilizationPoint(**pt) for pt in (finding.utilization_series or [])]
    savings = SavingsEstimate(
        monthlyUsd=float(finding.savings_monthly_usd),
        formula=finding.savings_formula,
        inputs=dict(finding.savings_inputs or {}),
        priceSource=finding.price_source,
        priceRetrievedAt=_as_utc(finding.price_retrieved_at),
        limitations=list(finding.savings_limitations or []),
        confidence=finding.confidence,  # type: ignore[arg-type]
    )
    explanation: FindingExplanation | None = None
    if isinstance(finding.explanation_json, dict):
        explanation = FindingExplanation(**finding.explanation_json)

    return FindingSchema(
        id=str(finding.id),
        scanId=str(finding.scan_id),
        accountId=finding.account_id,
        ruleId=finding.rule_id,  # type: ignore[arg-type]
        ruleName=finding.rule_name,
        title=finding.title,
        severity=finding.severity,  # type: ignore[arg-type]
        status=finding.status,  # type: ignore[arg-type]
        awsService=finding.aws_service,  # type: ignore[arg-type]
        region=finding.region,
        resourceId=finding.resource_id,
        resourceName=finding.resource_name,
        resourceType=finding.resource_type,
        detectedAt=_as_utc(finding.detected_at),
        currentMonthlyCost=float(finding.current_monthly_cost),
        tags=dict(finding.tags or {}),
        evidence=evidence_list,
        utilizationSeries=series,
        savings=savings,
        explanation=explanation,
    )


def rule_to_schema(rule: DetectionRule) -> DetectionRuleConfig:
    return DetectionRuleConfig(
        id=rule.rule_id,  # type: ignore[arg-type]
        name=rule.name,
        awsService=rule.aws_service,  # type: ignore[arg-type]
        description=rule.description,
        enabled=rule.enabled,
        defaultSeverity=rule.default_severity,  # type: ignore[arg-type]
        lookbackDays=rule.lookback_days,
        thresholdLabel=rule.threshold_label,
        formulaDescription=rule.formula_description,
    )


class ScanRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_scans(
        self,
        user_id: uuid.UUID,
        account_id: str | None = None,
        page: int = 1,
        page_size: int = 100,
    ) -> list[Scan]:
        stmt = select(Scan).where(Scan.user_id == user_id)
        if account_id:
            stmt = stmt.where(Scan.account_id == account_id)
        capped = max(1, min(page_size, 100))
        stmt = (
            stmt.order_by(desc(Scan.started_at))
            .offset((max(page, 1) - 1) * capped)
            .limit(capped)
        )
        return list(self.db.execute(stmt).scalars())

    def get_scan(self, user_id: uuid.UUID, scan_id: uuid.UUID) -> Scan | None:
        stmt = select(Scan).where(Scan.id == scan_id, Scan.user_id == user_id)
        return self.db.execute(stmt).scalar_one_or_none()

    def get_running_scan(self, user_id: uuid.UUID, account_id: str) -> Scan | None:
        stmt = select(Scan).where(
            Scan.user_id == user_id,
            Scan.account_id == account_id,
            Scan.status == "running",
        )
        return self.db.execute(stmt).scalar_one_or_none()

    def list_rules(self, user_id: uuid.UUID) -> list[DetectionRule]:
        stmt = (
            select(DetectionRule)
            .where(DetectionRule.user_id == user_id)
            .order_by(DetectionRule.rule_id)
        )
        return list(self.db.execute(stmt).scalars())

    def get_rule(self, user_id: uuid.UUID, rule_id: str) -> DetectionRule | None:
        stmt = select(DetectionRule).where(
            DetectionRule.user_id == user_id,
            DetectionRule.rule_id == rule_id,
        )
        return self.db.execute(stmt).scalar_one_or_none()

    def list_findings(
        self,
        *,
        user_id: uuid.UUID,
        account_id: str | None = None,
        search: str | None = None,
        severity: Severity | None = None,
        status: FindingStatus | None = None,
        service: AwsService | None = None,
        region: str | None = None,
        rule_id: RuleId | None = None,
        sort_field: FindingSortField = "savings",
        sort_dir: SortDirection = "desc",
        page: int = 1,
        page_size: int = 25,
    ) -> Paged[FindingSchema]:
        filters = self._finding_filters(
            user_id=user_id,
            account_id=account_id,
            search=search,
            severity=severity,
            status=status,
            service=service,
            region=region,
            rule_id=rule_id,
        )

        count_stmt = select(func.count(Finding.id)).where(*filters)
        total = int(self.db.execute(count_stmt).scalar_one())

        severity_rank = case(
            (Finding.severity == "critical", 4),
            (Finding.severity == "high", 3),
            (Finding.severity == "medium", 2),
            (Finding.severity == "low", 1),
            else_=0,
        )
        sort_col_map: dict[FindingSortField, Any] = {
            "savings": Finding.savings_monthly_usd,
            "severity": severity_rank,
            "detectedAt": Finding.detected_at,
        }
        order_expr = sort_col_map[sort_field]
        order_clause = desc(order_expr) if sort_dir == "desc" else order_expr.asc()

        stmt: Select[tuple[Finding]] = (
            select(Finding)
            .options(selectinload(Finding.evidence_rows))
            .where(*filters)
            .order_by(order_clause, Finding.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = list(self.db.execute(stmt).scalars())
        return Paged(
            items=[finding_to_schema(row) for row in rows],
            total=total,
            page=page,
            pageSize=page_size,
        )

    def _finding_filters(
        self,
        *,
        user_id: uuid.UUID,
        account_id: str | None = None,
        search: str | None = None,
        severity: Severity | None = None,
        status: FindingStatus | None = None,
        service: AwsService | None = None,
        region: str | None = None,
        rule_id: RuleId | None = None,
    ) -> list[Any]:
        filters: list[Any] = [Finding.user_id == user_id]
        if account_id:
            filters.append(Finding.account_id == account_id)
        if severity:
            filters.append(Finding.severity == severity)
        if status:
            filters.append(Finding.status == status)
        if service:
            filters.append(Finding.aws_service == service)
        if region and region != "all":
            filters.append(Finding.region == region)
        if rule_id:
            filters.append(Finding.rule_id == rule_id)
        if search and search.strip():
            escaped = (
                search.strip()
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_")
            )
            pattern = f"%{escaped}%"
            filters.append(
                or_(
                    Finding.title.ilike(pattern, escape="\\"),
                    Finding.resource_id.ilike(pattern, escape="\\"),
                    Finding.resource_name.ilike(pattern, escape="\\"),
                    Finding.resource_type.ilike(pattern, escape="\\"),
                    Finding.rule_name.ilike(pattern, escape="\\"),
                    Finding.region.ilike(pattern, escape="\\"),
                )
            )
        return filters

    def summarize_findings(
        self,
        *,
        user_id: uuid.UUID,
        account_id: str | None = None,
        search: str | None = None,
        severity: Severity | None = None,
        status: FindingStatus | None = None,
        service: AwsService | None = None,
        region: str | None = None,
        rule_id: RuleId | None = None,
    ) -> FindingsSummary:
        filters = self._finding_filters(
            user_id=user_id,
            account_id=account_id,
            search=search,
            severity=severity,
            status=status,
            service=service,
            region=region,
            rule_id=rule_id,
        )
        totals = self.db.execute(
            select(
                func.count(Finding.id),
                func.coalesce(
                    func.sum(case((Finding.status == "open", 1), else_=0)),
                    0,
                ),
                func.coalesce(
                    func.sum(case((Finding.status == "accepted", 1), else_=0)),
                    0,
                ),
                func.coalesce(
                    func.sum(
                        case(
                            (Finding.status.in_(("open", "accepted")), Finding.savings_monthly_usd),
                            else_=0,
                        )
                    ),
                    0,
                ),
            ).where(*filters)
        ).one()
        region_rows = self.db.execute(
            select(Finding.region).where(*filters).distinct().order_by(Finding.region)
        ).scalars()
        open_count = int(totals[1] or 0)
        accepted_count = int(totals[2] or 0)
        return FindingsSummary(
            total=int(totals[0] or 0),
            openCount=open_count,
            acceptedCount=accepted_count,
            openAcceptedCount=open_count + accepted_count,
            potentialMonthlySavings=round(float(totals[3] or 0), 2),
            regions=[region for region in region_rows if region],
        )

    def get_finding(self, user_id: uuid.UUID, finding_id: uuid.UUID) -> Finding | None:
        stmt = (
            select(Finding)
            .options(selectinload(Finding.evidence_rows))
            .where(Finding.id == finding_id, Finding.user_id == user_id)
        )
        return self.db.execute(stmt).scalar_one_or_none()

    def get_findings_by_ids(self, user_id: uuid.UUID, finding_ids: list[uuid.UUID]) -> dict[uuid.UUID, Finding]:
        if not finding_ids:
            return {}
        stmt = (
            select(Finding)
            .options(selectinload(Finding.evidence_rows))
            .where(Finding.user_id == user_id, Finding.id.in_(finding_ids))
        )
        rows = self.db.execute(stmt).scalars()
        return {row.id: row for row in rows}

    def get_scan_snapshots(self, scan_id: uuid.UUID) -> list[ScanFindingSnapshot]:
        stmt = select(ScanFindingSnapshot).where(ScanFindingSnapshot.scan_id == scan_id)
        return list(self.db.execute(stmt).scalars())

    def _overview_savings_by_rule(
        self, actionable_findings: list[Finding]
    ) -> list[OverviewRuleSavings]:
        rule_totals: dict[str, dict[str, Any]] = {}
        for finding in actionable_findings:
            entry = rule_totals.setdefault(
                finding.rule_id,
                {
                    "ruleId": finding.rule_id,
                    "ruleName": finding.rule_name,
                    "savings": Decimal("0.00"),
                    "count": 0,
                },
            )
            entry["savings"] += finding.savings_monthly_usd
            entry["count"] += 1
        return [
            OverviewRuleSavings(
                ruleId=val["ruleId"],
                ruleName=val["ruleName"],
                savings=float(val["savings"]),
                count=val["count"],
            )
            for val in sorted(rule_totals.values(), key=lambda x: x["savings"], reverse=True)
        ]

    def _overview_findings_by_severity(
        self, actionable_findings: list[Finding]
    ) -> list[OverviewSeverityCount]:
        severity_order: list[tuple[Severity, str]] = [
            ("critical", "Critical"),
            ("high", "High"),
            ("medium", "Medium"),
            ("low", "Low"),
        ]
        return [
            OverviewSeverityCount(
                severity=sev,
                label=label,
                count=sum(1 for finding in actionable_findings if finding.severity == sev),
            )
            for sev, label in severity_order
        ]

    def _overview_cost_charts(
        self, user_id: uuid.UUID, account_id: str
    ) -> tuple[list[OverviewServiceSpend], list[OverviewDailyTrend]]:
        cost_snapshot = self.db.execute(
            select(CostSnapshot).where(
                CostSnapshot.user_id == user_id,
                CostSnapshot.account_id == account_id,
                CostSnapshot.range_key == "30d",
            )
        ).scalar_one_or_none()
        if cost_snapshot is None:
            return [], []

        spending_by_service = [
            OverviewServiceSpend(
                service=str(item.get("service", "Other")),
                spend=float(item.get("usd", 0.0)),
            )
            for item in (cost_snapshot.by_service_json or [])
        ]
        daily_totals: dict[str, float | None] = {}
        for row in cost_snapshot.daily_json or []:
            dt = str(row.get("date", ""))
            usd = row.get("usd")
            if usd is None:
                daily_totals.setdefault(dt, None)
            else:
                prev = daily_totals.get(dt)
                daily_totals[dt] = round((prev or 0.0) + float(usd), 2)
        daily_cost_trend = [
            OverviewDailyTrend(date=dt, spend=val) for dt, val in sorted(daily_totals.items())
        ]
        return spending_by_service, daily_cost_trend

    def _overview_recent_activity(
        self, user_id: uuid.UUID, account_id: str
    ) -> list[ActivityEventSchema]:
        valid_categories = {"scan", "finding", "remediation", "rule"}
        history_rows = list(
            self.db.execute(
                select(AnalysisHistory)
                .where(
                    AnalysisHistory.user_id == user_id,
                    (AnalysisHistory.account_id == account_id)
                    | (AnalysisHistory.account_id.is_(None)),
                    AnalysisHistory.category.in_(valid_categories),
                )
                .order_by(desc(AnalysisHistory.created_at))
                .limit(10)
            ).scalars()
        )
        return [
            ActivityEventSchema(
                id=str(ev.id),
                accountId=ev.account_id or account_id,
                timestamp=_as_utc(ev.created_at),
                actor=ev.actor,
                action=ev.action,
                target=ev.target,
                category=ev.category,  # type: ignore[arg-type]
            )
            for ev in history_rows
        ]

    def build_overview(
        self,
        user_id: uuid.UUID,
        account_id: str,
        region: str | None = None,
    ) -> OverviewSummary:
        stmt = (
            select(Finding)
            .options(selectinload(Finding.evidence_rows))
            .where(Finding.user_id == user_id, Finding.account_id == account_id)
            .order_by(desc(Finding.savings_monthly_usd), desc(Finding.detected_at))
        )
        if region and region != "all":
            stmt = stmt.where(Finding.region == region)
        findings = list(self.db.execute(stmt).scalars())
        scans = self.list_scans(user_id=user_id, account_id=account_id)[:5]
        open_findings = [f for f in findings if f.status == "open"]
        actionable_findings = [f for f in findings if f.status in {"open", "accepted"}]

        completed_scan = next((s for s in scans if s.status == "completed"), None)
        resources_scanned = completed_scan.resources_scanned if completed_scan else 0
        last_scan_at = (
            _as_utc(completed_scan.finished_at or completed_scan.started_at)
            .isoformat()
            .replace("+00:00", "Z")
            if completed_scan
            else ""
        )
        spending_by_service, daily_cost_trend = self._overview_cost_charts(user_id, account_id)

        return OverviewSummary(
            accountId=account_id,
            potentialMonthlySavings=round(
                sum(float(f.savings_monthly_usd) for f in actionable_findings), 2
            ),
            openFindingsCount=len(open_findings),
            criticalFindingsCount=sum(1 for f in open_findings if f.severity == "critical"),
            resourcesScanned=resources_scanned,
            lastScanAt=last_scan_at,
            savingsByRule=self._overview_savings_by_rule(actionable_findings),
            findingsBySeverity=self._overview_findings_by_severity(actionable_findings),
            spendingByService=spending_by_service,
            dailyCostTrend=daily_cost_trend,
            topOpportunities=[finding_to_schema(f) for f in open_findings[:5]],
            recentScans=[scan_to_schema(s) for s in scans],
            recentFindings=[
                finding_to_schema(f)
                for f in sorted(findings, key=lambda x: _as_utc(x.detected_at), reverse=True)[:5]
            ],
            recentActivity=self._overview_recent_activity(user_id, account_id),
        )
