from dataclasses import dataclass, field
from datetime import datetime, timezone
import re
from typing import Any

from app.schemas.finsight import AwsService, ConfidenceLevel, RuleId, Severity

STATE_TRANSITION_DATE_RE = re.compile(
    r"\((\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\s+[A-Za-z0-9_+:-]+)?\)"
)


def ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_tags(raw_tags: list[dict[str, Any]] | dict[str, str] | None) -> dict[str, str]:
    if not raw_tags:
        return {}
    if isinstance(raw_tags, dict):
        return {str(k): str(v) for k, v in raw_tags.items() if k is not None}
    tags: dict[str, str] = {}
    for item in raw_tags:
        key = item.get("Key")
        val = item.get("Value")
        if key is not None:
            tags[str(key)] = "" if val is None else str(val)
    return tags


def is_excluded_by_tag(tags: dict[str, str]) -> bool:
    for key, val in tags.items():
        if key.strip().lower() in {"finsight:ignore", "finsightignore"}:
            return val.strip().lower() in {"true", "1", "yes"}
    return False


def parse_ec2_stopped_since(state_transition_reason: str | None) -> datetime | None:
    if not state_transition_reason:
        return None
    match = STATE_TRANSITION_DATE_RE.search(state_transition_reason)
    if not match:
        return None
    try:
        parsed = datetime.strptime(match.group(1), "%Y-%m-%d %H:%M:%S")
        return parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


@dataclass(frozen=True)
class EbsVolumeResource:
    volume_id: str
    region: str
    volume_type: str
    size_gb: int
    iops: int | None
    state: str
    create_time: datetime | None
    attachments: tuple[dict[str, Any], ...] = ()
    tags: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class ElasticIpResource:
    allocation_id: str
    public_ip: str
    region: str
    domain: str
    association_id: str | None = None
    instance_id: str | None = None
    network_interface_id: str | None = None
    tags: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Ec2InstanceResource:
    instance_id: str
    region: str
    instance_type: str
    state: str
    launch_time: datetime | None = None
    platform_details: str = "Linux/UNIX"
    instance_lifecycle: str | None = None
    state_transition_reason: str | None = None
    attached_volume_ids: tuple[str, ...] = ()
    tags: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class EbsSnapshotResource:
    snapshot_id: str
    region: str
    volume_id: str
    volume_size_gb: int
    start_time: datetime | None
    state: str
    owner_id: str = ""
    description: str = ""
    storage_tier: str = "standard"
    is_ami_backed: bool = False
    tags: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class RdsInstanceResource:
    db_instance_identifier: str
    region: str
    db_instance_class: str
    engine: str
    engine_version: str
    db_instance_status: str
    multi_az: bool
    allocated_storage_gb: int
    read_replica_source_db_identifier: str | None = None
    tags: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class UtilizationPointData:
    date: str
    cpu_percent: float | None = None
    network_mbps: float | None = None
    iops: int | None = None
    connections: int | None = None


@dataclass(frozen=True)
class Ec2MetricSummary:
    instance_id: str
    region: str
    lookback_days: int
    expected_buckets: int
    observed_cpu_buckets: int
    avg_cpu_percent: float | None
    p95_cpu_percent: float | None
    avg_network_mbps: float | None
    observed_at: datetime
    series: tuple[UtilizationPointData, ...] = ()

    @property
    def coverage_ratio(self) -> float:
        if self.expected_buckets <= 0:
            return 0.0
        return self.observed_cpu_buckets / self.expected_buckets


@dataclass(frozen=True)
class RdsMetricSummary:
    db_instance_identifier: str
    region: str
    lookback_days: int
    expected_buckets: int
    observed_cpu_buckets: int
    observed_connections_buckets: int
    avg_cpu_percent: float | None
    max_connections: int | None
    observed_at: datetime
    series: tuple[UtilizationPointData, ...] = ()

    @property
    def cpu_coverage_ratio(self) -> float:
        if self.expected_buckets <= 0:
            return 0.0
        return self.observed_cpu_buckets / self.expected_buckets

    @property
    def connections_coverage_ratio(self) -> float:
        if self.expected_buckets <= 0:
            return 0.0
        return self.observed_connections_buckets / self.expected_buckets


@dataclass(frozen=True)
class EvidenceData:
    metric: str
    value: str
    observed_at: datetime
    threshold: str | None = None
    window: str | None = None
    source: str | None = None


@dataclass(frozen=True)
class SavingsData:
    monthly_usd: float
    formula: str
    inputs: dict[str, str | int | float]
    price_source: str
    price_retrieved_at: datetime
    limitations: list[str]
    confidence: ConfidenceLevel


@dataclass(frozen=True)
class CandidateFinding:
    rule_id: RuleId
    rule_name: str
    title: str
    severity: Severity
    aws_service: AwsService
    region: str
    resource_id: str
    resource_name: str | None
    resource_type: str
    tags: dict[str, str]
    evidence: list[EvidenceData]
    utilization_series: list[UtilizationPointData]
    savings: SavingsData
    current_monthly_cost: float = 0.0


@dataclass(frozen=True)
class RuleRuleConfig:
    rule_id: RuleId
    name: str
    enabled: bool
    default_severity: Severity
    lookback_days: int
    thresholds: dict[str, Any] = field(default_factory=dict)


@dataclass
class EvaluationSkip:
    rule_id: RuleId
    resource_id: str
    region: str
    reason: str


@dataclass
class ScanInventory:
    account_id: str
    regions: list[str]
    scan_now: datetime
    ec2_instances: list[Ec2InstanceResource] = field(default_factory=list)
    ebs_volumes: list[EbsVolumeResource] = field(default_factory=list)
    elastic_ips: list[ElasticIpResource] = field(default_factory=list)
    ebs_snapshots: list[EbsSnapshotResource] = field(default_factory=list)
    rds_instances: list[RdsInstanceResource] = field(default_factory=list)
    ec2_metrics: dict[tuple[str, str], Ec2MetricSummary] = field(default_factory=dict)
    rds_metrics: dict[tuple[str, str], RdsMetricSummary] = field(default_factory=dict)
    skips: list[EvaluationSkip] = field(default_factory=list)
    region_errors: dict[str, list[str]] = field(default_factory=dict)
    metric_errors: list[str] = field(default_factory=list)

    @property
    def successful_regions(self) -> list[str]:
        return [r for r in self.regions if r not in self.region_errors]

    @property
    def total_resources_count(self) -> int:
        return (
            len(self.ec2_instances)
            + len(self.ebs_volumes)
            + len(self.elastic_ips)
            + len(self.ebs_snapshots)
            + len(self.rds_instances)
        )


def unavailable_savings_estimate(
    *,
    reason: str,
    inputs: dict[str, str | int | float],
    retrieved_at: datetime,
    extra_limitations: list[str] | None = None,
) -> SavingsData:
    limitations = [reason]
    if extra_limitations:
        limitations.extend(extra_limitations)
    return SavingsData(
        monthly_usd=0.0,
        formula=f"Unavailable — {reason}",
        inputs=inputs,
        price_source="unavailable",
        price_retrieved_at=retrieved_at,
        limitations=limitations,
        confidence="low",
    )
