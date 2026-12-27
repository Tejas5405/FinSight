from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json

import boto3
from botocore.stub import Stubber
from sqlalchemy.orm import Session

from app.aws.client import AssumedSessionContext
from app.pricing.calculator import (
    apply_deterministic_pricing,
    calculate_ebs_unattached_savings,
    calculate_ec2_idle_savings,
    calculate_ec2_stopped_with_volumes_savings,
    calculate_eip_unassociated_savings,
    calculate_rds_idle_savings,
    calculate_snapshot_old_savings,
)
from app.pricing.catalog import AwsPricingCatalogClient
from app.pricing.sync import (
    PricingService,
    ebs_iops_sku,
    ebs_storage_sku,
    ec2_instance_sku,
    eip_idle_sku,
    rds_instance_sku,
)
from app.rules.base import CandidateFinding, unavailable_savings_estimate

NOW = datetime(2026, 12, 26, 12, 0, 0, tzinfo=timezone.utc)


def _pricing_doc(usd_price: str, unit: str = "Hrs") -> str:
    return json.dumps(
        {
            "product": {"sku": "TESTSKU123"},
            "terms": {
                "OnDemand": {
                    "TESTSKU123.JRTCKXETXF": {
                        "priceDimensions": {
                            "TESTSKU123.JRTCKXETXF.6YS6EN2CT7": {
                                "unit": unit,
                                "pricePerUnit": {"USD": usd_price},
                            }
                        }
                    }
                }
            },
        }
    )


def _seed_pricing_records(pricing: PricingService, retrieved_at: datetime = NOW) -> None:
    fixtures = [
        ("EBS", "us-east-1", ebs_storage_sku("gp3"), "GB-Mo", Decimal("0.080000"), "Fixture EBS gp3"),
        ("EBS", "us-east-1", ebs_iops_sku("gp3"), "IOPS-Mo", Decimal("0.005000"), "Fixture EBS gp3 IOPS"),
        ("EBS", "us-east-1", ebs_storage_sku("io2"), "GB-Mo", Decimal("0.125000"), "Fixture EBS io2"),
        ("EBS", "us-east-1", ebs_iops_sku("io2"), "IOPS-Mo", Decimal("0.065000"), "Fixture EBS io2 IOPS"),
        ("VPC", "us-east-1", eip_idle_sku(), "Hrs", Decimal("0.005000"), "Fixture VPC EIP"),
        ("EC2", "us-east-1", ec2_instance_sku("m6i.2xlarge", "Linux"), "Hrs", Decimal("0.384000"), "Fixture EC2"),
        ("EC2", "us-east-1", ec2_instance_sku("m6i.xlarge", "Linux"), "Hrs", Decimal("0.192000"), "Fixture EC2"),
        ("RDS", "us-east-1", rds_instance_sku("db.r6g.2xlarge", "PostgreSQL", "Multi-AZ"), "Hrs", Decimal("1.920000"), "Fixture RDS Multi-AZ"),
        ("RDS", "us-east-1", rds_instance_sku("db.r6g.large", "PostgreSQL", "Multi-AZ"), "Hrs", Decimal("0.480000"), "Fixture RDS Multi-AZ"),
    ]
    for service, region, sku, unit, price, source in fixtures:
        pricing.upsert_record(
            service=service,
            region=region,
            sku_key=sku,
            unit=unit,
            price_usd=price,
            price_source=source,
            retrieved_at=retrieved_at,
        )


def test_pricing_catalog_stubber_and_cache_expiration(db_session: Session) -> None:
    session = boto3.Session(
        aws_access_key_id="test",
        aws_secret_access_key="test",
        region_name="us-east-1",
    )
    pricing_client = session.client("pricing", region_name="us-east-1")

    class _FixedSession(boto3.Session):
        def client(self, service_name: str, **kwargs):  # type: ignore[override]
            if service_name == "pricing":
                return pricing_client
            return super().client(service_name, **kwargs)

    ctx = AssumedSessionContext(
        session=_FixedSession(aws_access_key_id="test", aws_secret_access_key="test"),
        account_id="123456789012",
        default_region="us-east-1",
    )
    catalog = AwsPricingCatalogClient(ctx)
    svc = PricingService(db_session, catalog=catalog, ttl_hours=24)

    with Stubber(pricing_client) as stub:
        stub.add_response("get_products", {"PriceList": [_pricing_doc("0.0800", "GB-Mo")]})
        rec = svc.resolve_ebs_storage_rate(region="us-east-1", volume_type="gp3", now=NOW)
        assert rec is not None
        assert rec.price_usd == Decimal("0.0800")

        # Immediate second lookup uses DB cache without hitting stubbed Pricing API
        rec_cached = svc.resolve_ebs_storage_rate(region="us-east-1", volume_type="gp3", now=NOW + timedelta(hours=2))
        assert rec_cached is not None and rec_cached.id == rec.id

        # Expired lookup (>24h) hits Pricing API again to refresh
        stub.add_response("get_products", {"PriceList": [_pricing_doc("0.0820", "GB-Mo")]})
        rec_refreshed = svc.resolve_ebs_storage_rate(
            region="us-east-1",
            volume_type="gp3",
            now=NOW + timedelta(hours=25),
        )
        assert rec_refreshed is not None
        assert rec_refreshed.price_usd == Decimal("0.0820")

    # Unsupported region returns None -> triggers unavailable estimate cleanly
    assert catalog.fetch_ebs_storage_rate(region="ap-unknown-99", volume_type="gp3") is None

    # Free-tier $0.00 dimensions/products are skipped until a positive On-Demand USD price is found
    zero_tier_then_paid_doc = json.dumps(
        {
            "product": {"sku": "EIPFREE"},
            "terms": {
                "OnDemand": {
                    "EIPFREE.TERM": {
                        "priceDimensions": {
                            "FREE": {"unit": "Hrs", "pricePerUnit": {"USD": "0.0000"}},
                            "PAID": {"unit": "Hrs", "pricePerUnit": {"USD": "0.0050"}},
                        }
                    }
                }
            },
        }
    )
    placeholder_zero_only_doc = _pricing_doc("0.0000", "Hrs")
    with Stubber(pricing_client) as stub:
        stub.add_response(
            "get_products",
            {"PriceList": [placeholder_zero_only_doc, zero_tier_then_paid_doc]},
        )
        eip_rate = catalog.fetch_eip_idle_hourly_rate(region="us-east-1")
        assert eip_rate is not None
        assert eip_rate[0] == Decimal("0.0050")

        stub.add_response("get_products", {"PriceList": [_pricing_doc("0.3840", "Hrs")]})
        ec2_rate = catalog.fetch_ec2_hourly_rate(
            region="us-east-1", instance_type="m6i.2xlarge", operating_system="Linux"
        )
        assert ec2_rate is not None and ec2_rate[0] == Decimal("0.3840")

        stub.add_response("get_products", {"PriceList": [_pricing_doc("1.9200", "Hrs")]})
        rds_rate = catalog.fetch_rds_hourly_rate(
            region="us-east-1",
            db_instance_class="db.r6g.2xlarge",
            database_engine="PostgreSQL",
            deployment_option="Multi-AZ",
        )
        assert rds_rate is not None and rds_rate[0] == Decimal("1.9200")


def test_deterministic_savings_calculators_and_unavailable_fallbacks(db_session: Session) -> None:
    pricing = PricingService(db_session)
    _seed_pricing_records(pricing)

    # 1. EBS gp3 within 3000 free IOPS vs above 3000 IOPS + io2 full IOPS
    gp3_base, _ = calculate_ebs_unattached_savings(
        pricing=pricing,
        inputs={"region": "us-east-1", "volumeType": "gp3", "sizeGb": 500, "iops": 3000},
        now=NOW,
    )
    assert gp3_base.monthly_usd == 40.00
    assert gp3_base.inputs["billableExtraIops"] == 0

    gp3_extra, _ = calculate_ebs_unattached_savings(
        pricing=pricing,
        inputs={"region": "us-east-1", "volumeType": "gp3", "sizeGb": 500, "iops": 5000},
        now=NOW,
    )
    assert gp3_extra.monthly_usd == 50.00  # 40 + (2000 * 0.005)

    io2_full, _ = calculate_ebs_unattached_savings(
        pricing=pricing,
        inputs={"region": "us-east-1", "volumeType": "io2", "sizeGb": 2048, "iops": 4000},
        now=NOW,
    )
    assert io2_full.monthly_usd == 516.00  # (2048 * 0.125) + (4000 * 0.065) = 256 + 260

    # Missing region returns unavailable rather than hardcoded price
    ebs_missing, _ = calculate_ebs_unattached_savings(
        pricing=pricing,
        inputs={"region": "eu-west-1", "volumeType": "gp3", "sizeGb": 100, "iops": 3000},
        now=NOW,
    )
    assert ebs_missing.price_source == "unavailable"
    assert ebs_missing.monthly_usd == 0.0

    # 2. EIP unassociated: verified lookup vs missing region unavailable (no hardcoded $3.65)
    eip_ok, _ = calculate_eip_unassociated_savings(
        pricing=pricing,
        inputs={"region": "us-east-1", "hoursPerMonth": 730},
        now=NOW,
    )
    assert eip_ok.monthly_usd == 3.65
    eip_missing, _ = calculate_eip_unassociated_savings(
        pricing=pricing,
        inputs={"region": "eu-west-1", "hoursPerMonth": 730},
        now=NOW,
    )
    assert eip_missing.price_source == "unavailable"
    assert eip_missing.monthly_usd == 0.0

    # 3. EC2 idle rightsizing vs unmapped family fallback
    ec2_ok, current_cost = calculate_ec2_idle_savings(
        pricing=pricing,
        inputs={
            "region": "us-east-1",
            "instanceType": "m6i.2xlarge",
            "platformDetails": "Linux/UNIX",
            "hoursPerMonth": 730,
        },
        now=NOW,
    )
    assert ec2_ok.monthly_usd == 140.16  # (0.384 - 0.192) * 730
    assert current_cost == 280.32

    ec2_unmapped, _ = calculate_ec2_idle_savings(
        pricing=pricing,
        inputs={"region": "us-east-1", "instanceType": "x2idn.32xlarge", "platformDetails": "Linux/UNIX"},
        now=NOW,
    )
    assert ec2_unmapped.price_source == "unavailable"

    # 4. Stopped EC2 separates $0 compute from ongoing EBS storage expenditure
    stopped_ok, _ = calculate_ec2_stopped_with_volumes_savings(
        pricing=pricing,
        inputs={
            "region": "us-east-1",
            "volumesJson": json.dumps([{"volumeType": "gp3", "sizeGb": 1200, "iops": 3000}]),
        },
        now=NOW,
    )
    assert stopped_ok.monthly_usd == 96.00
    assert stopped_ok.inputs["computeMonthlyUsd"] == 0

    # 5. Snapshot old NEVER computes VolumeSize * 0.05
    snap_res, _ = calculate_snapshot_old_savings(
        inputs={"snapshotId": "snap-1", "sourceVolumeSizeGb": 2800, "region": "us-east-1"},
        now=NOW,
    )
    assert snap_res.monthly_usd == 0.0
    assert snap_res.price_source == "unavailable"

    # 6. RDS idle Multi-AZ computes (1.92 - 0.48) * 730 without double-multiplying Multi-AZ
    rds_ok, rds_current = calculate_rds_idle_savings(
        pricing=pricing,
        inputs={
            "region": "us-east-1",
            "dbInstanceClass": "db.r6g.2xlarge",
            "engine": "postgres",
            "multiAz": "true",
            "hoursPerMonth": 730,
        },
        now=NOW,
    )
    assert rds_ok.monthly_usd == 1051.20
    assert rds_current == 1401.60


def test_apply_deterministic_pricing_pipeline(db_session: Session) -> None:
    pricing = PricingService(db_session)
    _seed_pricing_records(pricing)

    candidate = CandidateFinding(
        rule_id="eip_unassociated",
        rule_name="Unassociated Elastic IP",
        title="Unassociated EIP",
        severity="medium",
        aws_service="VPC",
        region="us-east-1",
        resource_id="eipalloc-123",
        resource_name="idle-ip",
        resource_type="VPC Elastic IPv4",
        tags={},
        evidence=[],
        utilization_series=[],
        savings=unavailable_savings_estimate(
            reason="pending",
            inputs={"region": "us-east-1", "hoursPerMonth": 730},
            retrieved_at=NOW,
        ),
    )
    enriched = apply_deterministic_pricing(db_session, [candidate], NOW, pricing_service=pricing)
    assert len(enriched) == 1
    assert enriched[0].savings.monthly_usd == 3.65
    assert enriched[0].savings.price_source == "Fixture VPC EIP"


def test_c6i_4xlarge_stepdown_and_rds_license_model_filter() -> None:
    from app.pricing.calculator import EC2_DOWNSIZE_MAP

    assert EC2_DOWNSIZE_MAP["c6i.4xlarge"] == "c6i.2xlarge"

    session = boto3.Session(
        aws_access_key_id="test",
        aws_secret_access_key="test",
        region_name="us-east-1",
    )
    pricing_client = session.client("pricing", region_name="us-east-1")

    class _FixedSession(boto3.Session):
        def client(self, service_name: str, **kwargs):  # type: ignore[override]
            if service_name == "pricing":
                return pricing_client
            return super().client(service_name, **kwargs)

    ctx = AssumedSessionContext(
        session=_FixedSession(aws_access_key_id="test", aws_secret_access_key="test"),
        account_id="123456789012",
        default_region="us-east-1",
    )
    catalog = AwsPricingCatalogClient(ctx)

    with Stubber(pricing_client) as stub:
        stub.add_response(
            "get_products",
            {"PriceList": [_pricing_doc("1.9200", "Hrs")]},
            expected_params={
                "ServiceCode": "AmazonRDS",
                "Filters": [
                    {"Type": "TERM_MATCH", "Field": "location", "Value": "US East (N. Virginia)"},
                    {"Type": "TERM_MATCH", "Field": "instanceType", "Value": "db.r6g.2xlarge"},
                    {"Type": "TERM_MATCH", "Field": "databaseEngine", "Value": "PostgreSQL"},
                    {"Type": "TERM_MATCH", "Field": "deploymentOption", "Value": "Multi-AZ"},
                    {"Type": "TERM_MATCH", "Field": "licenseModel", "Value": "No license required"},
                ],
                "MaxResults": 20,
            },
        )
        pg_rate = catalog.fetch_rds_hourly_rate(
            region="us-east-1",
            db_instance_class="db.r6g.2xlarge",
            database_engine="PostgreSQL",
            deployment_option="Multi-AZ",
        )
        assert pg_rate is not None and pg_rate[0] == Decimal("1.9200")

        stub.add_response(
            "get_products",
            {"PriceList": [_pricing_doc("2.5000", "Hrs")]},
            expected_params={
                "ServiceCode": "AmazonRDS",
                "Filters": [
                    {"Type": "TERM_MATCH", "Field": "location", "Value": "US East (N. Virginia)"},
                    {"Type": "TERM_MATCH", "Field": "instanceType", "Value": "db.r5.xlarge"},
                    {"Type": "TERM_MATCH", "Field": "databaseEngine", "Value": "SQL Server SE"},
                    {"Type": "TERM_MATCH", "Field": "deploymentOption", "Value": "Single-AZ"},
                    {"Type": "TERM_MATCH", "Field": "licenseModel", "Value": "License included"},
                ],
                "MaxResults": 20,
            },
        )
        sql_rate = catalog.fetch_rds_hourly_rate(
            region="us-east-1",
            db_instance_class="db.r5.xlarge",
            database_engine="SQL Server SE",
            deployment_option="Single-AZ",
        )
        assert sql_rate is not None and sql_rate[0] == Decimal("2.5000")

