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


def evaluate_rds_idle(
    inventory: ScanInventory,
    config: RuleRuleConfig,
) -> list[CandidateFinding]:
    if not config.enabled:
        return []

    max_avg_cpu = float(config.thresholds.get("max_avg_cpu_percent", 10.0))
    max_connections = int(config.thresholds.get("max_connections", 5))
    min_coverage_ratio = float(config.thresholds.get("min_coverage_ratio", 0.70))

    scan_now = ensure_utc(inventory.scan_now)
    assert scan_now is not None
    findings: list[CandidateFinding] = []

    for db in inventory.rds_instances:
        if is_excluded_by_tag(db.tags):
            continue
        if db.db_instance_status != "available":
            continue
        if db.read_replica_source_db_identifier:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="rds_idle",
                    resource_id=db.db_instance_identifier,
                    region=db.region,
                    reason="Read replica excluded from idle primary downsizing",
                )
            )
            continue

        summary = inventory.rds_metrics.get((db.region, db.db_instance_identifier))
        if summary is None:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="rds_idle",
                    resource_id=db.db_instance_identifier,
                    region=db.region,
                    reason="Missing CloudWatch RDS metrics",
                )
            )
            continue

        if (
            summary.cpu_coverage_ratio < min_coverage_ratio
            or summary.connections_coverage_ratio < min_coverage_ratio
        ):
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="rds_idle",
                    resource_id=db.db_instance_identifier,
                    region=db.region,
                    reason=(
                        f"Insufficient RDS metric coverage (CPU {summary.observed_cpu_buckets}/"
                        f"{summary.expected_buckets}, Conn {summary.observed_connections_buckets}/"
                        f"{summary.expected_buckets})"
                    ),
                )
            )
            continue

        if summary.avg_cpu_percent is None or summary.max_connections is None:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="rds_idle",
                    resource_id=db.db_instance_identifier,
                    region=db.region,
                    reason="Missing CPUUtilization or DatabaseConnections datapoints",
                )
            )
            continue

        if not (
            summary.avg_cpu_percent < max_avg_cpu
            and summary.max_connections < max_connections
        ):
            continue

        az_label = "Multi-AZ" if db.multi_az else "Single-AZ"
        findings.append(
            CandidateFinding(
                rule_id="rds_idle",
                rule_name=config.name,
                title=(
                    f"Idle {az_label} RDS {db.db_instance_class} ({db.engine}) "
                    f"with <= {summary.max_connections} peak connections"
                ),
                severity=config.default_severity,
                aws_service="RDS",
                region=db.region,
                resource_id=db.db_instance_identifier,
                resource_name=db.tags.get("Name") or db.db_instance_identifier,
                resource_type=f"{db.db_instance_class} ({az_label}, {db.engine})",
                tags=dict(db.tags),
                evidence=[
                    EvidenceData(
                        metric="CPUUtilization (Avg)",
                        value=f"{summary.avg_cpu_percent:.1f}%",
                        observed_at=summary.observed_at,
                        threshold=f"< {max_avg_cpu:.1f}%",
                        window=f"{summary.lookback_days} days",
                        source="AWS CloudWatch AWS/RDS",
                    ),
                    EvidenceData(
                        metric="DatabaseConnections (Max)",
                        value=f"{summary.max_connections} peak connections",
                        observed_at=summary.observed_at,
                        threshold=f"< {max_connections} connections",
                        window=f"{summary.lookback_days} days",
                        source="AWS CloudWatch AWS/RDS",
                    ),
                    EvidenceData(
                        metric="Metric Coverage",
                        value=(
                            f"CPU {summary.observed_cpu_buckets}/{summary.expected_buckets}d · "
                            f"Conn {summary.observed_connections_buckets}/{summary.expected_buckets}d"
                        ),
                        observed_at=summary.observed_at,
                        threshold=f">= {int(min_coverage_ratio * 100)}% coverage",
                        window=f"{summary.lookback_days} days",
                        source="AWS CloudWatch AWS/RDS",
                    ),
                ],
                utilization_series=list(summary.series),
                savings=unavailable_savings_estimate(
                    reason="Compatible RDS target instance class pricing lookup required via Pricing service.",
                    inputs={
                        "dbInstanceIdentifier": db.db_instance_identifier,
                        "dbInstanceClass": db.db_instance_class,
                        "engine": db.engine,
                        "multiAz": "true" if db.multi_az else "false",
                        "region": db.region,
                        "hoursPerMonth": 730,
                    },
                    retrieved_at=scan_now,
                    extra_limitations=[
                        "Verify periodic batch jobs or failover standbys before modifying or stopping DB instances.",
                    ],
                ),
            )
        )
    return findings
