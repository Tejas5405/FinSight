from dataclasses import replace
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import json
from typing import Any

from sqlalchemy.orm import Session

from app.pricing.catalog import normalize_ec2_os, normalize_rds_engine
from app.pricing.sync import PricingService
from app.rules.base import CandidateFinding, SavingsData, unavailable_savings_estimate

HOURS_PER_MONTH = Decimal("730")

COMMON_PRICING_LIMITATIONS = [
    "Public On-Demand list rates do not reflect Enterprise Discount Programs (EDP), Reserved Instances (RIs), Savings Plans, or Free Tier credits.",
    "Monthly equivalents assume continuous 730 hours/month operation.",
]

# Compatible same-architecture / same-family rightsizing targets
EC2_DOWNSIZE_MAP: dict[str, str] = {
    "t3.2xlarge": "t3.xlarge",
    "t3.xlarge": "t3.large",
    "t3.large": "t3.medium",
    "t3.medium": "t3.small",
    "t3.small": "t3.micro",
    "t3a.2xlarge": "t3a.xlarge",
    "t3a.xlarge": "t3a.large",
    "t3a.large": "t3a.medium",
    "t3a.medium": "t3a.small",
    "m5.4xlarge": "m5.2xlarge",
    "m5.2xlarge": "m5.xlarge",
    "m5.xlarge": "m5.large",
    "m6i.4xlarge": "m6i.2xlarge",
    "m6i.2xlarge": "m6i.xlarge",
    "m6i.xlarge": "m6i.large",
    "c5.4xlarge": "c5.2xlarge",
    "c5.2xlarge": "c5.xlarge",
    "c5.xlarge": "c5.large",
    "c6i.4xlarge": "c6i.2xlarge",
    "c6i.2xlarge": "c6i.xlarge",
    "c6i.xlarge": "c6i.large",
    "r5.4xlarge": "r5.2xlarge",
    "r5.2xlarge": "r5.xlarge",
    "r5.xlarge": "r5.large",
    "r6i.2xlarge": "r6i.large",
    "r6i.xlarge": "r6i.large",
}

RDS_DOWNSIZE_MAP: dict[str, str] = {
    "db.t3.large": "db.t3.medium",
    "db.t3.medium": "db.t3.small",
    "db.t3.small": "db.t3.micro",
    "db.t4g.large": "db.t4g.medium",
    "db.t4g.medium": "db.t4g.small",
    "db.t4g.small": "db.t4g.micro",
    "db.m5.4xlarge": "db.m5.2xlarge",
    "db.m5.2xlarge": "db.m5.xlarge",
    "db.m5.xlarge": "db.m5.large",
    "db.m6i.4xlarge": "db.m6i.2xlarge",
    "db.m6i.2xlarge": "db.m6i.xlarge",
    "db.m6i.xlarge": "db.m6i.large",
    "db.r5.2xlarge": "db.r5.xlarge",
    "db.r5.xlarge": "db.r5.large",
    "db.r6g.2xlarge": "db.r6g.large",
    "db.r6g.xlarge": "db.r6g.large",
}


def round_usd(value: Decimal) -> float:
    return float(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _utc_or_now(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_ebs_volume_monthly_cost(
    *,
    pricing: PricingService,
    region: str,
    volume_type: str,
    size_gb: int,
    iops: int,
    now: datetime,
) -> tuple[Decimal, str, dict[str, str | int | float], str, datetime] | None:
    """Computes EBS storage + provisioned IOPS monthly USD using cached AWS rates."""
    storage_rec = pricing.resolve_ebs_storage_rate(region=region, volume_type=volume_type, now=now)
    if storage_rec is None:
        return None

    gb_rate = Decimal(str(storage_rec.price_usd))
    base_cost = Decimal(size_gb) * gb_rate

    billable_iops = 0
    vtype_lower = volume_type.lower()
    if vtype_lower == "gp3":
        billable_iops = max(0, int(iops) - 3000)
    elif vtype_lower in {"io1", "io2"}:
        billable_iops = max(0, int(iops))

    iops_cost = Decimal("0")
    iops_rate_val = 0.0
    if billable_iops > 0:
        iops_rec = pricing.resolve_ebs_iops_rate(region=region, volume_type=vtype_lower, now=now)
        if iops_rec is None:
            return None
        iops_rate = Decimal(str(iops_rec.price_usd))
        iops_rate_val = float(iops_rate)
        iops_cost = Decimal(billable_iops) * iops_rate

    total = (base_cost + iops_cost).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if billable_iops > 0:
        formula = (
            f"({size_gb} GiB × ${gb_rate:.4f}/GB-mo) + "
            f"({billable_iops} billable IOPS × ${iops_rate_val:.4f}/IOPS-mo) = ${total:.2f}/mo"
        )
    else:
        formula = f"{size_gb} GiB × ${gb_rate:.4f}/GB-mo ({vtype_lower} {region}) = ${total:.2f}/mo"

    inputs: dict[str, str | int | float] = {
        "region": region,
        "volumeType": vtype_lower,
        "sizeGb": size_gb,
        "ratePerGbUsd": float(gb_rate),
        "billableExtraIops": billable_iops,
        "iopsRateUsd": iops_rate_val,
    }
    retrieved = _utc_or_now(storage_rec.retrieved_at)
    return total, formula, inputs, storage_rec.price_source, retrieved


def calculate_ebs_unattached_savings(
    *,
    pricing: PricingService,
    inputs: dict[str, Any],
    now: datetime,
) -> tuple[SavingsData, float]:
    region = str(inputs.get("region", ""))
    volume_type = str(inputs.get("volumeType", ""))
    size_gb = int(inputs.get("sizeGb", 0))
    iops = int(inputs.get("iops", 0))

    computed = compute_ebs_volume_monthly_cost(
        pricing=pricing,
        region=region,
        volume_type=volume_type,
        size_gb=size_gb,
        iops=iops,
        now=now,
    )
    if computed is None:
        return (
            unavailable_savings_estimate(
                reason=f"Verified AWS Pricing record unavailable for EBS {volume_type} in {region}.",
                inputs=dict(inputs),
                retrieved_at=now,
            ),
            0.0,
        )

    total_dec, formula, calc_inputs, price_source, retrieved = computed
    usd = float(total_dec)
    limitations = [
        *COMMON_PRICING_LIMITATIONS,
        "Snapshot before deleting an unattached volume if rollback retention is required.",
    ]
    if str(calc_inputs.get("volumeType", "")).lower() == "gp3":
        limitations.append(
            "Provisioned gp3 throughput above the 125 MB/s baseline is not collected from DescribeVolumes and is excluded."
        )
    return (
        SavingsData(
            monthly_usd=usd,
            formula=formula,
            inputs=calc_inputs,
            price_source=price_source,
            price_retrieved_at=retrieved,
            limitations=limitations,
            confidence="high",
        ),
        usd,
    )


def calculate_eip_unassociated_savings(
    *,
    pricing: PricingService,
    inputs: dict[str, Any],
    now: datetime,
) -> tuple[SavingsData, float]:
    region = str(inputs.get("region", ""))
    hours = int(inputs.get("hoursPerMonth", int(HOURS_PER_MONTH)))
    rec = pricing.resolve_eip_idle_rate(region=region, now=now)
    if rec is None:
        return (
            unavailable_savings_estimate(
                reason=f"Verified AWS Public IPv4 idle hourly rate unavailable in {region}.",
                inputs=dict(inputs),
                retrieved_at=now,
            ),
            0.0,
        )

    hourly = Decimal(str(rec.price_usd))
    total_dec = (hourly * Decimal(hours)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    usd = float(total_dec)
    return (
        SavingsData(
            monthly_usd=usd,
            formula=f"${hourly:.4f}/hr (VPC Public IPv4 idle rate) × {hours} hrs/mo = ${total_dec:.2f}/mo",
            inputs={
                "region": region,
                "hourlyRateUsd": float(hourly),
                "hoursPerMonth": hours,
            },
            price_source=rec.price_source,
            price_retrieved_at=_utc_or_now(rec.retrieved_at),
            limitations=[
                *COMMON_PRICING_LIMITATIONS,
                "Confirm DNS records and partner IP allowlists do not depend on this Elastic IP before release.",
            ],
            confidence="high",
        ),
        usd,
    )


def calculate_ec2_idle_savings(
    *,
    pricing: PricingService,
    inputs: dict[str, Any],
    now: datetime,
) -> tuple[SavingsData, float]:
    region = str(inputs.get("region", ""))
    instance_type = str(inputs.get("instanceType", ""))
    platform = str(inputs.get("platformDetails", "Linux/UNIX"))
    os_name = normalize_ec2_os(platform)
    hours = int(inputs.get("hoursPerMonth", int(HOURS_PER_MONTH)))

    current_rec = pricing.resolve_ec2_hourly_rate(
        region=region,
        instance_type=instance_type,
        operating_system=os_name,
        now=now,
    )
    current_monthly = (
        round_usd(Decimal(str(current_rec.price_usd)) * Decimal(hours))
        if current_rec is not None
        else 0.0
    )

    target_type = EC2_DOWNSIZE_MAP.get(instance_type)
    if not target_type:
        return (
            unavailable_savings_estimate(
                reason=f"No compatible smaller rightsizing target mapped for {instance_type}.",
                inputs={**dict(inputs), "operatingSystem": os_name},
                retrieved_at=now,
                extra_limitations=COMMON_PRICING_LIMITATIONS,
            ),
            current_monthly,
        )

    target_rec = pricing.resolve_ec2_hourly_rate(
        region=region,
        instance_type=target_type,
        operating_system=os_name,
        now=now,
    )
    if current_rec is None or target_rec is None:
        return (
            unavailable_savings_estimate(
                reason=(
                    f"Verified On-Demand pricing unavailable for {instance_type} -> {target_type} "
                    f"({os_name}) in {region}."
                ),
                inputs={**dict(inputs), "targetType": target_type, "operatingSystem": os_name},
                retrieved_at=now,
                extra_limitations=COMMON_PRICING_LIMITATIONS,
            ),
            current_monthly,
        )

    current_hr = Decimal(str(current_rec.price_usd))
    target_hr = Decimal(str(target_rec.price_usd))
    if current_hr <= target_hr:
        return (
            unavailable_savings_estimate(
                reason=f"Target {target_type} does not reduce hourly cost below {instance_type}.",
                inputs=dict(inputs),
                retrieved_at=now,
            ),
            current_monthly,
        )

    delta_dec = ((current_hr - target_hr) * Decimal(hours)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return (
        SavingsData(
            monthly_usd=float(delta_dec),
            formula=(
                f"(${current_hr:.4f}/hr {instance_type} − ${target_hr:.4f}/hr {target_type}) "
                f"× {hours} hrs/mo = ${delta_dec:.2f}/mo"
            ),
            inputs={
                "region": region,
                "currentType": instance_type,
                "targetType": target_type,
                "operatingSystem": os_name,
                "currentHrUsd": float(current_hr),
                "targetHrUsd": float(target_hr),
                "hoursPerMonth": hours,
            },
            price_source=current_rec.price_source,
            price_retrieved_at=_utc_or_now(current_rec.retrieved_at),
            limitations=[
                *COMMON_PRICING_LIMITATIONS,
                "Host CloudWatch metrics exclude RAM utilization; confirm application memory footprint before resizing.",
            ],
            confidence="medium",
        ),
        current_monthly,
    )


def calculate_ec2_stopped_with_volumes_savings(
    *,
    pricing: PricingService,
    inputs: dict[str, Any],
    now: datetime,
) -> tuple[SavingsData, float]:
    region = str(inputs.get("region", ""))
    raw_vols = str(inputs.get("volumesJson", "[]"))
    try:
        vol_specs = json.loads(raw_vols)
    except json.JSONDecodeError:
        vol_specs = []

    if not isinstance(vol_specs, list) or not vol_specs:
        return (
            unavailable_savings_estimate(
                reason="Attached volume specifications unavailable for pricing calculation.",
                inputs=dict(inputs),
                retrieved_at=now,
            ),
            0.0,
        )

    total_dec = Decimal("0.00")
    total_gb = 0
    sources: list[str] = []
    earliest_retrieved: datetime | None = None

    for spec in vol_specs:
        vtype = str(spec.get("volumeType", ""))
        size_gb = int(spec.get("sizeGb", 0))
        iops = int(spec.get("iops", 0))
        computed = compute_ebs_volume_monthly_cost(
            pricing=pricing,
            region=region,
            volume_type=vtype,
            size_gb=size_gb,
            iops=iops,
            now=now,
        )
        if computed is None:
            return (
                unavailable_savings_estimate(
                    reason=f"Verified AWS EBS pricing unavailable for attached {vtype} volume in {region}.",
                    inputs=dict(inputs),
                    retrieved_at=now,
                ),
                0.0,
            )
        vol_cost, _, _, src, ret = computed
        total_dec += vol_cost
        total_gb += size_gb
        sources.append(src)
        if earliest_retrieved is None or ret < earliest_retrieved:
            earliest_retrieved = ret

    usd = round_usd(total_dec)
    return (
        SavingsData(
            monthly_usd=usd,
            formula=(
                f"$0.00/mo stopped EC2 compute + ${usd:.2f}/mo ongoing EBS storage "
                f"({total_gb} GiB across {len(vol_specs)} attached volume(s))"
            ),
            inputs={
                "region": region,
                "attachedEbsGb": total_gb,
                "volumeCount": len(vol_specs),
                "computeMonthlyUsd": 0,
            },
            price_source=sources[0],
            price_retrieved_at=earliest_retrieved or now,
            limitations=[
                "Stopped EC2 compute is already $0.00/mo; figure reflects ongoing attached EBS storage expenditure.",
                "Savings are only realized after human verification, snapshotting if needed, and volume deletion.",
                *COMMON_PRICING_LIMITATIONS,
            ],
            confidence="medium",
        ),
        usd,
    )


def calculate_snapshot_old_savings(
    *,
    inputs: dict[str, Any],
    now: datetime,
) -> tuple[SavingsData, float]:
    # Strictly forbid VolumeSize * $0.05 fabrication; incremental CUR data is required for attribution.
    return (
        unavailable_savings_estimate(
            reason=(
                "AWS EBS snapshots are billed incrementally for changed blocks; "
                "DescribeSnapshots exposes source VolumeSize only. Individual snapshot cost "
                "cannot be attributed without resource-level Cost and Usage Report (CUR) data."
            ),
            inputs={k: v for k, v in inputs.items() if isinstance(v, (str, int, float))},
            retrieved_at=now,
        ),
        0.0,
    )


def calculate_rds_idle_savings(
    *,
    pricing: PricingService,
    inputs: dict[str, Any],
    now: datetime,
) -> tuple[SavingsData, float]:
    region = str(inputs.get("region", ""))
    db_class = str(inputs.get("dbInstanceClass", ""))
    raw_engine = str(inputs.get("engine", ""))
    multi_az = str(inputs.get("multiAz", "false")).lower() == "true"
    hours = int(inputs.get("hoursPerMonth", int(HOURS_PER_MONTH)))

    engine = normalize_rds_engine(raw_engine)
    if engine is None:
        return (
            unavailable_savings_estimate(
                reason=f"Unsupported RDS pricing engine mapping for '{raw_engine}'.",
                inputs=dict(inputs),
                retrieved_at=now,
            ),
            0.0,
        )

    deployment_option = "Multi-AZ" if multi_az else "Single-AZ"
    current_rec = pricing.resolve_rds_hourly_rate(
        region=region,
        db_instance_class=db_class,
        database_engine=engine,
        deployment_option=deployment_option,
        now=now,
    )
    current_monthly = (
        round_usd(Decimal(str(current_rec.price_usd)) * Decimal(hours))
        if current_rec is not None
        else 0.0
    )

    target_class = RDS_DOWNSIZE_MAP.get(db_class)
    if not target_class:
        return (
            unavailable_savings_estimate(
                reason=f"No compatible smaller RDS class mapped for {db_class}.",
                inputs={**dict(inputs), "deploymentOption": deployment_option},
                retrieved_at=now,
                extra_limitations=COMMON_PRICING_LIMITATIONS,
            ),
            current_monthly,
        )

    target_rec = pricing.resolve_rds_hourly_rate(
        region=region,
        db_instance_class=target_class,
        database_engine=engine,
        deployment_option=deployment_option,
        now=now,
    )
    if current_rec is None or target_rec is None:
        return (
            unavailable_savings_estimate(
                reason=(
                    f"Verified RDS {deployment_option} pricing unavailable for "
                    f"{db_class} -> {target_class} ({engine}) in {region}."
                ),
                inputs={**dict(inputs), "targetClass": target_class, "deploymentOption": deployment_option},
                retrieved_at=now,
                extra_limitations=COMMON_PRICING_LIMITATIONS,
            ),
            current_monthly,
        )

    current_hr = Decimal(str(current_rec.price_usd))
    target_hr = Decimal(str(target_rec.price_usd))
    if current_hr <= target_hr:
        return (
            unavailable_savings_estimate(
                reason=f"Target {target_class} does not reduce hourly RDS cost below {db_class}.",
                inputs=dict(inputs),
                retrieved_at=now,
            ),
            current_monthly,
        )

    # AWS Pricing API RDS Multi-AZ rates already reflect 2x standby deployment; never double-multiply!
    delta_dec = ((current_hr - target_hr) * Decimal(hours)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return (
        SavingsData(
            monthly_usd=float(delta_dec),
            formula=(
                f"(${current_hr:.4f}/hr {db_class} − ${target_hr:.4f}/hr {target_class} "
                f"{deployment_option}) × {hours} hrs/mo = ${delta_dec:.2f}/mo"
            ),
            inputs={
                "region": region,
                "currentClass": db_class,
                "targetClass": target_class,
                "engine": engine,
                "deploymentOption": deployment_option,
                "currentHrUsd": float(current_hr),
                "targetHrUsd": float(target_hr),
                "hoursPerMonth": hours,
            },
            price_source=current_rec.price_source,
            price_retrieved_at=_utc_or_now(current_rec.retrieved_at),
            limitations=[
                "Allocated RDS EBS storage and backup retention charges remain billed at existing rates.",
                *COMMON_PRICING_LIMITATIONS,
            ],
            confidence="medium",
        ),
        current_monthly,
    )


def apply_deterministic_pricing(
    db: Session,
    candidates: list[CandidateFinding],
    scan_now: datetime,
    *,
    pricing_service: PricingService | None = None,
) -> list[CandidateFinding]:
    """Enriches CandidateFindings with deterministic USD SavingsEstimates without double-counting."""
    pricing = pricing_service or PricingService(db)
    enriched: list[CandidateFinding] = []

    for cand in candidates:
        inputs = dict(cand.savings.inputs)
        if cand.rule_id == "ebs_unattached":
            savings, current_cost = calculate_ebs_unattached_savings(
                pricing=pricing, inputs=inputs, now=scan_now
            )
        elif cand.rule_id == "eip_unassociated":
            savings, current_cost = calculate_eip_unassociated_savings(
                pricing=pricing, inputs=inputs, now=scan_now
            )
        elif cand.rule_id == "ec2_idle":
            savings, current_cost = calculate_ec2_idle_savings(
                pricing=pricing, inputs=inputs, now=scan_now
            )
        elif cand.rule_id == "ec2_stopped_with_volumes":
            savings, current_cost = calculate_ec2_stopped_with_volumes_savings(
                pricing=pricing, inputs=inputs, now=scan_now
            )
        elif cand.rule_id == "snapshot_old":
            savings, current_cost = calculate_snapshot_old_savings(
                inputs=inputs, now=scan_now
            )
        elif cand.rule_id == "rds_idle":
            savings, current_cost = calculate_rds_idle_savings(
                pricing=pricing, inputs=inputs, now=scan_now
            )
        else:
            savings, current_cost = cand.savings, cand.current_monthly_cost

        enriched.append(
            replace(
                cand,
                savings=savings,
                current_monthly_cost=current_cost,
            )
        )
    return enriched
