from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.aws.client import AwsClientError
from app.core.logging import get_structured_logger
from app.models.tables import PricingRecord
from app.pricing.catalog import AwsPricingCatalogClient

logger = get_structured_logger("finsight.pricing")

DEFAULT_PRICING_TTL_HOURS = 24


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def ebs_storage_sku(volume_type: str) -> str:
    return f"ebs:volume:{volume_type.lower()}:gb_month"


def ebs_iops_sku(volume_type: str) -> str:
    return f"ebs:volume:{volume_type.lower()}:iops_month"


def eip_idle_sku() -> str:
    return "vpc:eip:idle_hour"


def ec2_instance_sku(instance_type: str, operating_system: str) -> str:
    return f"ec2:instance:{instance_type.lower()}:{operating_system.lower()}:hour"


def rds_instance_sku(db_class: str, engine: str, deployment_option: str) -> str:
    dep_key = deployment_option.strip().lower().replace(" ", "_")
    return f"rds:instance:{db_class.lower()}:{engine.lower()}:{dep_key}:hour"


class PricingService:
    """PostgreSQL-cached pricing lookup service backed by AWS Price List Query API."""

    def __init__(
        self,
        db: Session,
        *,
        catalog: AwsPricingCatalogClient | None = None,
        ttl_hours: int = DEFAULT_PRICING_TTL_HOURS,
    ) -> None:
        self._db = db
        self._catalog = catalog
        self._ttl = timedelta(hours=ttl_hours)

    def get_fresh_record(
        self,
        *,
        service: str,
        region: str,
        sku_key: str,
        now: datetime | None = None,
    ) -> PricingRecord | None:
        ref_now = _ensure_utc(now or datetime.now(timezone.utc))
        row = self._db.execute(
            select(PricingRecord).where(
                PricingRecord.service == service,
                PricingRecord.region == region,
                PricingRecord.sku_key == sku_key,
            )
        ).scalar_one_or_none()
        if row is None or not row.is_verified:
            return None
        retrieved_at = _ensure_utc(row.retrieved_at)
        if ref_now - retrieved_at > self._ttl:
            return None
        return row

    def upsert_record(
        self,
        *,
        service: str,
        region: str,
        sku_key: str,
        unit: str,
        price_usd: Decimal,
        price_source: str,
        retrieved_at: datetime | None = None,
        is_verified: bool = True,
    ) -> PricingRecord:
        ts = _ensure_utc(retrieved_at or datetime.now(timezone.utc))
        existing = self._db.execute(
            select(PricingRecord).where(
                PricingRecord.service == service,
                PricingRecord.region == region,
                PricingRecord.sku_key == sku_key,
            )
        ).scalar_one_or_none()
        if existing is None:
            existing = PricingRecord(
                service=service,
                region=region,
                sku_key=sku_key,
                unit=unit,
                price_usd=price_usd,
                price_source=price_source,
                is_verified=is_verified,
                retrieved_at=ts,
            )
            self._db.add(existing)
        else:
            existing.unit = unit
            existing.price_usd = price_usd
            existing.price_source = price_source
            existing.is_verified = is_verified
            existing.retrieved_at = ts
        self._db.flush()
        return existing

    def resolve_ebs_storage_rate(
        self, *, region: str, volume_type: str, now: datetime | None = None
    ) -> PricingRecord | None:
        sku = ebs_storage_sku(volume_type)
        cached = self.get_fresh_record(service="EBS", region=region, sku_key=sku, now=now)
        if cached is not None:
            return cached
        if self._catalog is None:
            return None
        try:
            fetched = self._catalog.fetch_ebs_storage_rate(region=region, volume_type=volume_type)
        except AwsClientError as exc:
            logger.warning("Pricing lookup failed", extra={"audit_data": {"sku": sku, "error": str(exc)}})
            return None
        if fetched is None:
            return None
        price, unit, source = fetched
        return self.upsert_record(
            service="EBS",
            region=region,
            sku_key=sku,
            unit=unit,
            price_usd=price,
            price_source=source,
            retrieved_at=now,
        )

    def resolve_ebs_iops_rate(
        self, *, region: str, volume_type: str, now: datetime | None = None
    ) -> PricingRecord | None:
        sku = ebs_iops_sku(volume_type)
        cached = self.get_fresh_record(service="EBS", region=region, sku_key=sku, now=now)
        if cached is not None:
            return cached
        if self._catalog is None:
            return None
        try:
            fetched = self._catalog.fetch_ebs_iops_rate(region=region, volume_type=volume_type)
        except AwsClientError as exc:
            logger.warning("Pricing lookup failed", extra={"audit_data": {"sku": sku, "error": str(exc)}})
            return None
        if fetched is None:
            return None
        price, unit, source = fetched
        return self.upsert_record(
            service="EBS",
            region=region,
            sku_key=sku,
            unit=unit,
            price_usd=price,
            price_source=source,
            retrieved_at=now,
        )

    def resolve_eip_idle_rate(
        self, *, region: str, now: datetime | None = None
    ) -> PricingRecord | None:
        sku = eip_idle_sku()
        cached = self.get_fresh_record(service="VPC", region=region, sku_key=sku, now=now)
        if cached is not None:
            return cached
        if self._catalog is None:
            return None
        try:
            fetched = self._catalog.fetch_eip_idle_hourly_rate(region=region)
        except AwsClientError as exc:
            logger.warning("Pricing lookup failed", extra={"audit_data": {"sku": sku, "error": str(exc)}})
            return None
        if fetched is None:
            return None
        price, unit, source = fetched
        return self.upsert_record(
            service="VPC",
            region=region,
            sku_key=sku,
            unit=unit,
            price_usd=price,
            price_source=source,
            retrieved_at=now,
        )

    def resolve_ec2_hourly_rate(
        self,
        *,
        region: str,
        instance_type: str,
        operating_system: str,
        now: datetime | None = None,
    ) -> PricingRecord | None:
        sku = ec2_instance_sku(instance_type, operating_system)
        cached = self.get_fresh_record(service="EC2", region=region, sku_key=sku, now=now)
        if cached is not None:
            return cached
        if self._catalog is None:
            return None
        try:
            fetched = self._catalog.fetch_ec2_hourly_rate(
                region=region,
                instance_type=instance_type,
                operating_system=operating_system,
            )
        except AwsClientError as exc:
            logger.warning("Pricing lookup failed", extra={"audit_data": {"sku": sku, "error": str(exc)}})
            return None
        if fetched is None:
            return None
        price, unit, source = fetched
        return self.upsert_record(
            service="EC2",
            region=region,
            sku_key=sku,
            unit=unit,
            price_usd=price,
            price_source=source,
            retrieved_at=now,
        )

    def resolve_rds_hourly_rate(
        self,
        *,
        region: str,
        db_instance_class: str,
        database_engine: str,
        deployment_option: str,
        now: datetime | None = None,
    ) -> PricingRecord | None:
        sku = rds_instance_sku(db_instance_class, database_engine, deployment_option)
        cached = self.get_fresh_record(service="RDS", region=region, sku_key=sku, now=now)
        if cached is not None:
            return cached
        if self._catalog is None:
            return None
        try:
            fetched = self._catalog.fetch_rds_hourly_rate(
                region=region,
                db_instance_class=db_instance_class,
                database_engine=database_engine,
                deployment_option=deployment_option,
            )
        except AwsClientError as exc:
            logger.warning("Pricing lookup failed", extra={"audit_data": {"sku": sku, "error": str(exc)}})
            return None
        if fetched is None:
            return None
        price, unit, source = fetched
        return self.upsert_record(
            service="RDS",
            region=region,
            sku_key=sku,
            unit=unit,
            price_usd=price,
            price_source=source,
            retrieved_at=now,
        )
