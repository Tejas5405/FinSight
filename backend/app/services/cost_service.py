from collections import defaultdict
from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.aws.client import (
    AssumedSessionContext,
    BOTO_RETRY_CONFIG,
    AwsClientError,
    ReadOnlyAwsSessionFactory,
    classify_client_error,
)
from app.core.config import Settings, get_settings
from app.models.tables import CostSnapshot, User
from app.schemas.finsight import (
    CostChange,
    CostSummary,
    DailyCost,
    MonthlySpendPoint,
    PeriodTotals,
    ServiceSpendSummary,
)
from app.services.scan_service import ScanOrchestrator

# Cost Explorer bills ~$0.01 per GetCostAndUsage request. Cache aggressively.
COST_CACHE_TTL = timedelta(hours=24)
# Manual ?refresh=true is allowed, but not more often than this cooldown.
COST_REFRESH_COOLDOWN = timedelta(hours=6)

SERVICE_NORMALIZATION_MAP: dict[str, str] = {
    "Amazon Elastic Compute Cloud - Compute": "EC2",
    "EC2 - Other": "EBS / Network",
    "Amazon Relational Database Service": "RDS",
    "Amazon Simple Storage Service": "S3",
    "Amazon Virtual Private Cloud": "VPC",
    "Amazon CloudWatch": "CloudWatch",
    "AWS Key Management Service": "KMS",
    "Amazon ElastiCache": "ElastiCache",
}


def _round_usd(value: Decimal) -> float:
    return float(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_ce_service(raw_name: str) -> str:
    cleaned = raw_name.strip()
    return SERVICE_NORMALIZATION_MAP.get(cleaned, cleaned or "Other")


def _parse_range_days(range_key: str) -> int:
    mapping = {"7d": 7, "30d": 30, "90d": 90}
    if range_key not in mapping:
        raise ValueError(f"Unsupported cost range '{range_key}'. Expected 7d, 30d, or 90d.")
    return mapping[range_key]


class CostExplorerClient:
    """Read-only AWS Cost Explorer adapter (always queried in us-east-1)."""

    def __init__(self, context: AssumedSessionContext) -> None:
        self._ctx = context

    def _ce_client(self) -> Any:
        return self._ctx.session.client("ce", region_name="us-east-1", config=BOTO_RETRY_CONFIG)

    def fetch_daily_service_costs(
        self,
        *,
        start_inclusive: date,
        end_exclusive: date,
    ) -> list[dict[str, Any]]:
        ce = self._ce_client()
        results: list[dict[str, Any]] = []
        next_token: str | None = None
        try:
            while True:
                kwargs: dict[str, Any] = {
                    "TimePeriod": {
                        "Start": start_inclusive.isoformat(),
                        "End": end_exclusive.isoformat(),
                    },
                    "Granularity": "DAILY",
                    "Metrics": ["UnblendedCost"],
                    "GroupBy": [{"Type": "DIMENSION", "Key": "SERVICE"}],
                }
                if next_token:
                    kwargs["NextPageToken"] = next_token
                resp = ce.get_cost_and_usage(**kwargs)
                results.extend(resp.get("ResultsByTime", []))
                next_token = resp.get("NextPageToken")
                if not next_token:
                    break
        except ClientError as exc:
            raise classify_client_error(exc, "ce:GetCostAndUsage (DAILY)") from exc
        except BotoCoreError as exc:
            raise AwsClientError("AWS Cost Explorer request failed.") from exc
        return results

    def fetch_monthly_trend(
        self,
        *,
        end_exclusive: date,
        months: int = 6,
    ) -> list[MonthlySpendPoint]:
        ce = self._ce_client()
        month_anchor = end_exclusive.replace(day=1)
        total_months = month_anchor.year * 12 + (month_anchor.month - 1) - max(0, months - 1)
        start_year, start_month_zero = divmod(total_months, 12)
        start_month = date(start_year, start_month_zero + 1, 1)
        try:
            resp = ce.get_cost_and_usage(
                TimePeriod={
                    "Start": start_month.isoformat(),
                    "End": end_exclusive.isoformat(),
                },
                Granularity="MONTHLY",
                Metrics=["UnblendedCost"],
            )
        except (ClientError, BotoCoreError):
            return []

        points: list[MonthlySpendPoint] = []
        for entry in resp.get("ResultsByTime", []):
            start_str = str((entry.get("TimePeriod") or {}).get("Start", ""))[:7]
            amount_raw = ((entry.get("Total") or {}).get("UnblendedCost") or {}).get("Amount")
            if not start_str or amount_raw is None:
                continue
            points.append(
                MonthlySpendPoint(
                    month=start_str,
                    spend=_round_usd(Decimal(str(amount_raw))),
                )
            )
        return points


class CostIntelligenceService:
    """Retrieves, caches, and diffs AWS Cost Explorer spend without per-resource attribution."""

    def __init__(
        self,
        *,
        settings: Settings | None = None,
        session_factory_provider: Callable[[Settings], ReadOnlyAwsSessionFactory] | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._session_factory_provider = session_factory_provider or (
            lambda cfg: ReadOnlyAwsSessionFactory(cfg)
        )

    def get_cost_summary(
        self,
        *,
        db: Session,
        user: User,
        range_key: str = "30d",
        account_id: str | None = None,
        refresh: bool = False,
        now: datetime | None = None,
    ) -> CostSummary:
        days = _parse_range_days(range_key)
        ref_now = _ensure_utc(now or datetime.now(timezone.utc))
        _ = account_id  # MVP uses the server-configured sandbox IAM role account.
        target_account = ScanOrchestrator(settings=self._settings).resolve_sandbox_account_id()

        snapshot = db.execute(
            select(CostSnapshot).where(
                CostSnapshot.user_id == user.id,
                CostSnapshot.account_id == target_account,
                CostSnapshot.range_key == range_key,
            )
        ).scalar_one_or_none()

        if snapshot is not None:
            fresh_at = _ensure_utc(snapshot.data_fresh_at)
            age = ref_now - fresh_at
            if refresh:
                # Explicit refresh still respects a cooldown so page spam cannot burn CE quota.
                if age < COST_REFRESH_COOLDOWN:
                    return self._snapshot_to_summary(snapshot)
            elif age < COST_CACHE_TTL:
                return self._snapshot_to_summary(snapshot)

        aws_ctx = self._session_factory_provider(self._settings).assume_readonly_session()
        ce_client = CostExplorerClient(aws_ctx)

        today_utc = ref_now.date()
        end_exclusive = today_utc + timedelta(days=1)
        curr_start = end_exclusive - timedelta(days=days)
        prev_end_exclusive = curr_start
        prev_start = prev_end_exclusive - timedelta(days=days)

        curr_results = ce_client.fetch_daily_service_costs(
            start_inclusive=curr_start,
            end_exclusive=end_exclusive,
        )
        prev_results = ce_client.fetch_daily_service_costs(
            start_inclusive=prev_start,
            end_exclusive=prev_end_exclusive,
        )
        monthly_trend = ce_client.fetch_monthly_trend(end_exclusive=end_exclusive, months=6)

        resolved_account = aws_ctx.account_id or target_account
        curr_service_totals, curr_daily, curr_total_dec = self._aggregate_results(
            curr_results,
            start_inclusive=curr_start,
            days=days,
            preserve_missing_dates=True,
        )
        prev_service_totals, _, prev_total_dec = self._aggregate_results(
            prev_results,
            start_inclusive=prev_start,
            days=days,
            preserve_missing_dates=False,
        )

        by_service = self._build_service_summaries(
            current_totals=curr_service_totals,
            previous_totals=prev_service_totals,
            total_current=curr_total_dec,
        )
        prev_by_service = self._build_service_summaries(
            current_totals=prev_service_totals,
            previous_totals={},
            total_current=prev_total_dec,
        )

        period_start_str = curr_start.isoformat()
        period_end_str = (end_exclusive - timedelta(days=1)).isoformat()
        previous_period = PeriodTotals(
            periodStart=prev_start.isoformat(),
            periodEnd=(prev_end_exclusive - timedelta(days=1)).isoformat(),
            totalUsd=_round_usd(prev_total_dec),
            byService=prev_by_service,
        )

        summary = CostSummary(
            accountId=resolved_account,
            range=range_key,  # type: ignore[arg-type]
            periodStart=period_start_str,
            periodEnd=period_end_str,
            totalUsd=_round_usd(curr_total_dec),
            byService=by_service,
            daily=curr_daily,
            previous=previous_period,
            dataFreshAt=ref_now,
            monthlyTrend=monthly_trend,
            isMockData=False,
        )
        self._save_snapshot(db=db, user=user, account_id=resolved_account, summary=summary)
        return summary

    def get_cost_changes(
        self,
        *,
        db: Session,
        user: User,
        range_key: str = "30d",
        account_id: str | None = None,
        refresh: bool = False,
        now: datetime | None = None,
    ) -> list[CostChange]:
        summary = self.get_cost_summary(
            db=db,
            user=user,
            range_key=range_key,
            account_id=account_id,
            refresh=refresh,
            now=now,
        )
        prev_map = (
            {item.service: item.usd for item in summary.previous.byService}
            if summary.previous
            else {}
        )
        curr_map = {item.service: item.usd for item in summary.byService}
        all_services = set(curr_map) | set(prev_map)
        changes = [
            CostChange(
                service=svc,
                deltaUsd=_round_usd(
                    Decimal(str(curr_map.get(svc, 0.0))) - Decimal(str(prev_map.get(svc, 0.0)))
                ),
            )
            for svc in all_services
        ]
        changes.sort(key=lambda item: abs(item.deltaUsd), reverse=True)
        return changes

    def _aggregate_results(
        self,
        results_by_time: list[dict[str, Any]],
        *,
        start_inclusive: date,
        days: int,
        preserve_missing_dates: bool,
    ) -> tuple[dict[str, Decimal], list[DailyCost], Decimal]:
        service_totals: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
        daily_rows_by_date: dict[str, list[DailyCost]] = defaultdict(list)
        total_dec = Decimal("0.00")

        for bucket in results_by_time:
            day_str = str((bucket.get("TimePeriod") or {}).get("Start", ""))
            if not day_str:
                continue

            groups = bucket.get("Groups") or []
            if groups:
                day_service_sums: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
                for group in groups:
                    keys = group.get("Keys") or []
                    raw_svc = str(keys[0]) if keys else "Other"
                    norm_svc = normalize_ce_service(raw_svc)
                    amount_str = str(
                        ((group.get("Metrics") or {}).get("UnblendedCost") or {}).get("Amount", "0")
                    )
                    amount = Decimal(amount_str)
                    day_service_sums[norm_svc] += amount
                    service_totals[norm_svc] += amount
                    total_dec += amount

                for svc, amt in sorted(day_service_sums.items()):
                    daily_rows_by_date[day_str].append(
                        DailyCost(date=day_str, service=svc, usd=_round_usd(amt))
                    )
            else:
                total_amount_raw = (
                    (bucket.get("Total") or {}).get("UnblendedCost") or {}
                ).get("Amount")
                if total_amount_raw is not None:
                    amt = Decimal(str(total_amount_raw))
                    total_dec += amt
                    service_totals["Unattributed"] += amt
                    daily_rows_by_date[day_str].append(
                        DailyCost(date=day_str, service="Unattributed", usd=_round_usd(amt))
                    )

        daily_output: list[DailyCost] = []
        if preserve_missing_dates:
            for offset in range(days):
                cal_date = (start_inclusive + timedelta(days=offset)).isoformat()
                if cal_date in daily_rows_by_date:
                    daily_output.extend(daily_rows_by_date[cal_date])
                else:
                    # Missing calendar date preserves null rather than fabricating $0
                    daily_output.append(DailyCost(date=cal_date, service="Unavailable", usd=None))
        else:
            for cal_date in sorted(daily_rows_by_date):
                daily_output.extend(daily_rows_by_date[cal_date])

        return dict(service_totals), daily_output, total_dec

    def _build_service_summaries(
        self,
        *,
        current_totals: dict[str, Decimal],
        previous_totals: dict[str, Decimal],
        total_current: Decimal,
    ) -> list[ServiceSpendSummary]:
        all_services = sorted(
            set(current_totals) | set(previous_totals),
            key=lambda s: current_totals.get(s, Decimal("0")),
            reverse=True,
        )
        summaries: list[ServiceSpendSummary] = []
        for svc in all_services:
            curr_dec = current_totals.get(svc, Decimal("0.00"))
            prev_dec = previous_totals.get(svc, Decimal("0.00"))
            curr_usd = _round_usd(curr_dec)
            prev_usd = _round_usd(prev_dec)

            if prev_dec > Decimal("0"):
                change_pct = round(float(((curr_dec - prev_dec) / prev_dec) * Decimal("100")), 1)
            elif curr_dec > Decimal("0"):
                change_pct = 100.0
            else:
                change_pct = 0.0

            share_pct = (
                round(float((curr_dec / total_current) * Decimal("100")), 1)
                if total_current > Decimal("0")
                else 0.0
            )
            summaries.append(
                ServiceSpendSummary(
                    service=svc,
                    usd=curr_usd,
                    previousUsd=prev_usd,
                    changePercent=change_pct,
                    sharePercent=share_pct,
                    topResources=[],  # Strictly no fabricated per-resource attribution without CUR
                )
            )
        return summaries

    def _save_snapshot(
        self,
        *,
        db: Session,
        user: User,
        account_id: str,
        summary: CostSummary,
    ) -> None:
        existing = db.execute(
            select(CostSnapshot).where(
                CostSnapshot.user_id == user.id,
                CostSnapshot.account_id == account_id,
                CostSnapshot.range_key == summary.range,
            )
        ).scalar_one_or_none()
        payload = summary.model_dump(mode="json")
        if existing is None:
            existing = CostSnapshot(
                user_id=user.id,
                account_id=account_id,
                range_key=summary.range,
                period_start=summary.periodStart,
                period_end=summary.periodEnd,
                total_usd=Decimal(str(summary.totalUsd)),
                by_service_json=payload["byService"],
                daily_json=payload["daily"],
                previous_json=payload["previous"],
                monthly_trend_json=payload["monthlyTrend"],
                data_fresh_at=summary.dataFreshAt,
            )
            db.add(existing)
        else:
            existing.period_start = summary.periodStart
            existing.period_end = summary.periodEnd
            existing.total_usd = Decimal(str(summary.totalUsd))
            existing.by_service_json = payload["byService"]
            existing.daily_json = payload["daily"]
            existing.previous_json = payload["previous"]
            existing.monthly_trend_json = payload["monthlyTrend"]
            existing.data_fresh_at = summary.dataFreshAt
        db.commit()

    def _snapshot_to_summary(self, snapshot: CostSnapshot) -> CostSummary:
        return CostSummary(
            accountId=snapshot.account_id,
            range=snapshot.range_key,  # type: ignore[arg-type]
            periodStart=snapshot.period_start,
            periodEnd=snapshot.period_end,
            totalUsd=float(snapshot.total_usd),
            byService=[ServiceSpendSummary(**item) for item in (snapshot.by_service_json or [])],
            daily=[DailyCost(**item) for item in (snapshot.daily_json or [])],
            previous=(
                PeriodTotals(**snapshot.previous_json) if snapshot.previous_json else None
            ),
            dataFreshAt=_ensure_utc(snapshot.data_fresh_at),
            monthlyTrend=[
                MonthlySpendPoint(**pt) for pt in (snapshot.monthly_trend_json or [])
            ],
            isMockData=False,
        )
