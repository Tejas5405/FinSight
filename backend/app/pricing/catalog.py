from decimal import Decimal
import json
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from app.aws.client import AssumedSessionContext, BOTO_RETRY_CONFIG, AwsClientError, classify_client_error

# Documented AWS Price List API region-code -> location string mapping
REGION_TO_AWS_LOCATION: dict[str, str] = {
    "us-east-1": "US East (N. Virginia)",
    "us-east-2": "US East (Ohio)",
    "us-west-1": "US West (N. California)",
    "us-west-2": "US West (Oregon)",
    "ca-central-1": "Canada (Central)",
    "eu-west-1": "Europe (Ireland)",
    "eu-west-2": "Europe (London)",
    "eu-west-3": "Europe (Paris)",
    "eu-central-1": "Europe (Frankfurt)",
    "eu-north-1": "Europe (Stockholm)",
    "ap-south-1": "Asia Pacific (Mumbai)",
    "ap-southeast-1": "Asia Pacific (Singapore)",
    "ap-southeast-2": "Asia Pacific (Sydney)",
    "ap-northeast-1": "Asia Pacific (Tokyo)",
    "ap-northeast-2": "Asia Pacific (Seoul)",
    "sa-east-1": "South America (Sao Paulo)",
}

EBS_STORAGE_SOURCE = "AWS Price List Query API (AmazonEC2 Storage)"
EBS_IOPS_SOURCE = "AWS Price List Query API (AmazonEC2 Provisioned IOPS)"
VPC_EIP_SOURCE = "AWS Price List Query API (AmazonVPC Public IPv4)"
EC2_COMPUTE_SOURCE = "AWS Price List Query API (AmazonEC2 On-Demand)"
RDS_COMPUTE_SOURCE = "AWS Price List Query API (AmazonRDS On-Demand)"

RDS_ENGINE_MAP: dict[str, str] = {
    "postgres": "PostgreSQL",
    "postgresql": "PostgreSQL",
    "mysql": "MySQL",
    "mariadb": "MariaDB",
    "aurora-postgresql": "Aurora PostgreSQL",
    "aurora-mysql": "Aurora MySQL",
    "sqlserver-se": "SQL Server",
    "sqlserver-ee": "SQL Server",
    "sqlserver-ex": "SQL Server",
    "sqlserver-web": "SQL Server",
    "oracle-ee": "Oracle",
    "oracle-se2": "Oracle",
}


def normalize_ec2_os(platform_details: str) -> str:
    lowered = platform_details.strip().lower()
    if "windows" in lowered:
        return "Windows"
    if "red hat" in lowered or "rhel" in lowered:
        return "RHEL"
    if "suse" in lowered or "sles" in lowered:
        return "SUSE"
    return "Linux"


def normalize_rds_engine(engine: str) -> str | None:
    return RDS_ENGINE_MAP.get(engine.strip().lower())


def extract_ondemand_usd_price(product_payload: dict[str, Any] | str) -> tuple[Decimal, str] | None:
    """Extracts the verified On-Demand USD price & unit from an AWS Pricing API PriceList item."""
    if isinstance(product_payload, str):
        try:
            doc = json.loads(product_payload)
        except json.JSONDecodeError:
            return None
    else:
        doc = product_payload

    terms = (doc.get("terms") or {}).get("OnDemand") or {}
    for term_entry in terms.values():
        if not isinstance(term_entry, dict):
            continue
        dims = term_entry.get("priceDimensions") or {}
        for dim in dims.values():
            if not isinstance(dim, dict):
                continue
            per_unit = (dim.get("pricePerUnit") or {}).get("USD")
            if per_unit is None:
                continue
            try:
                usd = Decimal(str(per_unit))
            except Exception:
                continue
            if usd <= Decimal("0"):
                continue
            unit = str(dim.get("unit") or "Hrs")
            return usd, unit
    return None


class AwsPricingCatalogClient:
    """Adapter around AWS Price List Query API (pricing:GetProducts in us-east-1)."""

    def __init__(self, context: AssumedSessionContext) -> None:
        self._ctx = context

    def _pricing_client(self) -> Any:
        # AWS Price List API endpoints exist in us-east-1 and ap-south-1
        return self._ctx.session.client(
            "pricing",
            region_name="us-east-1",
            config=BOTO_RETRY_CONFIG,
        )

    def _find_positive_ondemand_price(
        self,
        *,
        service_code: str,
        filters: list[dict[str, str]],
    ) -> tuple[Decimal, str] | None:
        client = self._pricing_client()
        try:
            paginator = client.get_paginator("get_products")
            for page in paginator.paginate(
                ServiceCode=service_code,
                Filters=filters,
                PaginationConfig={"PageSize": 20, "MaxItems": 40},
            ):
                for raw_item in page.get("PriceList", []):
                    parsed = (
                        json.loads(raw_item) if isinstance(raw_item, str) else raw_item
                    )
                    if not isinstance(parsed, dict):
                        continue
                    extracted = extract_ondemand_usd_price(parsed)
                    if extracted is not None:
                        return extracted
        except ClientError as exc:
            raise classify_client_error(exc, f"pricing:GetProducts ({service_code})") from exc
        except BotoCoreError as exc:
            raise AwsClientError(f"AWS Pricing API failure for {service_code}.") from exc
        return None

    def fetch_ebs_storage_rate(
        self, *, region: str, volume_type: str
    ) -> tuple[Decimal, str, str] | None:
        location = REGION_TO_AWS_LOCATION.get(region)
        if not location:
            return None
        extracted = self._find_positive_ondemand_price(
            service_code="AmazonEC2",
            filters=[
                {"Type": "TERM_MATCH", "Field": "location", "Value": location},
                {"Type": "TERM_MATCH", "Field": "productFamily", "Value": "Storage"},
                {"Type": "TERM_MATCH", "Field": "volumeApiName", "Value": volume_type},
            ],
        )
        if extracted is None:
            return None
        price, unit = extracted
        return price, unit, f"{EBS_STORAGE_SOURCE} ({region})"

    def fetch_ebs_iops_rate(
        self, *, region: str, volume_type: str
    ) -> tuple[Decimal, str, str] | None:
        location = REGION_TO_AWS_LOCATION.get(region)
        if not location:
            return None
        group_map = {
            "gp3": "EBS:VolumeP-IOPS.gp3",
            "io1": "EBS:VolumeP-IOPS.piops",
            "io2": "EBS:VolumeP-IOPS.piops",
        }
        group = group_map.get(volume_type)
        if not group:
            return None
        extracted = self._find_positive_ondemand_price(
            service_code="AmazonEC2",
            filters=[
                {"Type": "TERM_MATCH", "Field": "location", "Value": location},
                {"Type": "TERM_MATCH", "Field": "productFamily", "Value": "System Operation"},
                {"Type": "TERM_MATCH", "Field": "group", "Value": group},
            ],
        )
        if extracted is None:
            return None
        price, unit = extracted
        return price, unit, f"{EBS_IOPS_SOURCE} ({region})"

    def fetch_eip_idle_hourly_rate(
        self, *, region: str
    ) -> tuple[Decimal, str, str] | None:
        location = REGION_TO_AWS_LOCATION.get(region)
        if not location:
            return None
        extracted = self._find_positive_ondemand_price(
            service_code="AmazonVPC",
            filters=[
                {"Type": "TERM_MATCH", "Field": "location", "Value": location},
                {"Type": "TERM_MATCH", "Field": "group", "Value": "ElasticIP:IdleAddress"},
            ],
        )
        if extracted is None:
            return None
        price, unit = extracted
        return price, unit, f"{VPC_EIP_SOURCE} ({region})"

    def fetch_ec2_hourly_rate(
        self, *, region: str, instance_type: str, operating_system: str
    ) -> tuple[Decimal, str, str] | None:
        location = REGION_TO_AWS_LOCATION.get(region)
        if not location:
            return None
        filters = [
            {"Type": "TERM_MATCH", "Field": "location", "Value": location},
            {"Type": "TERM_MATCH", "Field": "instanceType", "Value": instance_type},
            {"Type": "TERM_MATCH", "Field": "operatingSystem", "Value": operating_system},
            {"Type": "TERM_MATCH", "Field": "tenancy", "Value": "Shared"},
            {"Type": "TERM_MATCH", "Field": "capacitystatus", "Value": "Used"},
            {"Type": "TERM_MATCH", "Field": "preInstalledSw", "Value": "NA"},
        ]
        if operating_system == "Linux":
            filters.append({"Type": "TERM_MATCH", "Field": "licenseModel", "Value": "No License required"})
        extracted = self._find_positive_ondemand_price(
            service_code="AmazonEC2",
            filters=filters,
        )
        if extracted is None:
            return None
        price, unit = extracted
        return price, unit, f"{EC2_COMPUTE_SOURCE} ({region}, {operating_system})"

    def fetch_rds_hourly_rate(
        self,
        *,
        region: str,
        db_instance_class: str,
        database_engine: str,
        deployment_option: str,
    ) -> tuple[Decimal, str, str] | None:
        location = REGION_TO_AWS_LOCATION.get(region)
        if not location:
            return None
        filters = [
            {"Type": "TERM_MATCH", "Field": "location", "Value": location},
            {"Type": "TERM_MATCH", "Field": "instanceType", "Value": db_instance_class},
            {"Type": "TERM_MATCH", "Field": "databaseEngine", "Value": database_engine},
            {"Type": "TERM_MATCH", "Field": "deploymentOption", "Value": deployment_option},
        ]
        engine_lower = database_engine.lower()
        if engine_lower in {"postgresql", "mysql", "mariadb", "aurora postgresql", "aurora mysql"}:
            filters.append({"Type": "TERM_MATCH", "Field": "licenseModel", "Value": "No license required"})
        elif "sql server" in engine_lower or "oracle" in engine_lower:
            filters.append({"Type": "TERM_MATCH", "Field": "licenseModel", "Value": "License included"})
        extracted = self._find_positive_ondemand_price(
            service_code="AmazonRDS",
            filters=filters,
        )
        if extracted is None:
            return None
        price, unit = extracted
        return price, unit, f"{RDS_COMPUTE_SOURCE} ({region}, {database_engine}, {deployment_option})"
