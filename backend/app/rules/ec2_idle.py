from app.rules.base import (
    CandidateFinding,
    EvaluationSkip,
    EvidenceData,
    RuleRuleConfig,
    ScanInventory,
    ensure_utc,
    is_excluded_by_tag,
    unavailable_savings_estimate,
)


def evaluate_ec2_idle(
    inventory: ScanInventory,
    config: RuleRuleConfig,
) -> list[CandidateFinding]:
    if not config.enabled:
        return []

    max_avg_cpu = float(config.thresholds.get("max_avg_cpu_percent", 5.0))
    max_p95_cpu = float(config.thresholds.get("max_p95_cpu_percent", 20.0))
    max_network_mbps = float(config.thresholds.get("max_network_mbps", 2.0))
    min_coverage_ratio = float(config.thresholds.get("min_coverage_ratio", 0.70))
    min_uptime_days = int(config.thresholds.get("min_uptime_days", 7))

    scan_now = ensure_utc(inventory.scan_now)
    assert scan_now is not None
    findings: list[CandidateFinding] = []

    for inst in inventory.ec2_instances:
        if is_excluded_by_tag(inst.tags):
            continue
        if inst.tags.get("finsight:ephemeral", "").strip().lower() in {"true", "1", "yes"}:
            continue
        if inst.instance_lifecycle == "spot":
            continue
        if inst.state != "running":
            continue

        launch_time = ensure_utc(inst.launch_time)
        if launch_time is not None and (scan_now - launch_time).days < min_uptime_days:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="ec2_idle",
                    resource_id=inst.instance_id,
                    region=inst.region,
                    reason=f"Instance uptime < {min_uptime_days} days steady-state window",
                )
            )
            continue

        summary = inventory.ec2_metrics.get((inst.region, inst.instance_id))
        if summary is None:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="ec2_idle",
                    resource_id=inst.instance_id,
                    region=inst.region,
                    reason="Missing CloudWatch metrics",
                )
            )
            continue

        if summary.coverage_ratio < min_coverage_ratio:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="ec2_idle",
                    resource_id=inst.instance_id,
                    region=inst.region,
                    reason=(
                        f"Insufficient metric coverage ({summary.observed_cpu_buckets}/"
                        f"{summary.expected_buckets} buckets < {int(min_coverage_ratio * 100)}%)"
                    ),
                )
            )
            continue

        if (
            summary.avg_cpu_percent is None
            or summary.p95_cpu_percent is None
            or summary.avg_network_mbps is None
        ):
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="ec2_idle",
                    resource_id=inst.instance_id,
                    region=inst.region,
                    reason="Missing required CloudWatch CPU (Avg/p95) or Network datapoints",
                )
            )
            continue

        if not (
            summary.avg_cpu_percent < max_avg_cpu
            and summary.p95_cpu_percent < max_p95_cpu
            and summary.avg_network_mbps < max_network_mbps
        ):
            continue

        findings.append(
            CandidateFinding(
                rule_id="ec2_idle",
                rule_name=config.name,
                title=(
                    f"Idle {inst.instance_type} EC2 instance averaging "
                    f"{summary.avg_cpu_percent:.1f}% CPU over {summary.lookback_days}d"
                ),
                severity=config.default_severity,
                aws_service="EC2",
                region=inst.region,
                resource_id=inst.instance_id,
                resource_name=inst.tags.get("Name"),
                resource_type=inst.instance_type,
                tags=dict(inst.tags),
                evidence=[
                    EvidenceData(
                        metric="CPUUtilization (Avg)",
                        value=f"{summary.avg_cpu_percent:.1f}%",
                        observed_at=summary.observed_at,
                        threshold=f"< {max_avg_cpu:.1f}%",
                        window=f"{summary.lookback_days} days",
                        source="AWS CloudWatch AWS/EC2",
                    ),
                    EvidenceData(
                        metric="CPUUtilization (p95)",
                        value=f"{summary.p95_cpu_percent:.1f}%",
                        observed_at=summary.observed_at,
                        threshold=f"< {max_p95_cpu:.1f}%",
                        window=f"{summary.lookback_days} days",
                        source="AWS CloudWatch AWS/EC2",
                    ),
                    EvidenceData(
                        metric="NetworkIn + NetworkOut",
                        value=f"{summary.avg_network_mbps:.2f} Mbps",
                        observed_at=summary.observed_at,
                        threshold=f"< {max_network_mbps:.1f} Mbps",
                        window=f"{summary.lookback_days} days",
                        source="AWS CloudWatch AWS/EC2",
                    ),
                    EvidenceData(
                        metric="Metric Coverage",
                        value=f"{summary.observed_cpu_buckets}/{summary.expected_buckets} days",
                        observed_at=summary.observed_at,
                        threshold=f">= {int(min_coverage_ratio * 100)}% coverage",
                        window=f"{summary.lookback_days} days",
                        source="AWS CloudWatch AWS/EC2",
                    ),
                ],
                utilization_series=list(summary.series),
                savings=unavailable_savings_estimate(
                    reason="Compatible target rightsizing rate lookup required via Pricing service.",
                    inputs={
                        "instanceId": inst.instance_id,
                        "instanceType": inst.instance_type,
                        "platformDetails": inst.platform_details,
                        "region": inst.region,
                        "hoursPerMonth": 730,
                    },
                    retrieved_at=scan_now,
                    extra_limitations=[
                        "CloudWatch host telemetry does not include OS memory without CloudWatch Agent.",
                        "Do not terminate solely from CPU metrics; confirm workload schedule or rightsizing target.",
                    ],
                ),
            )
        )
    return findings
