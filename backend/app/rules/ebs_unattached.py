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


def evaluate_ebs_unattached(
    inventory: ScanInventory,
    config: RuleRuleConfig,
) -> list[CandidateFinding]:
    if not config.enabled:
        return []

    min_days = int(config.thresholds.get("min_unattached_days", 7))
    findings: list[CandidateFinding] = []
    scan_now = ensure_utc(inventory.scan_now)
    assert scan_now is not None

    for vol in inventory.ebs_volumes:
        if is_excluded_by_tag(vol.tags):
            continue
        if vol.state != "available" or len(vol.attachments) > 0:
            continue

        create_time = ensure_utc(vol.create_time)
        if create_time is None:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="ebs_unattached",
                    resource_id=vol.volume_id,
                    region=vol.region,
                    reason="Missing CreateTime metadata",
                )
            )
            continue

        age_days = max(0, (scan_now - create_time).days)
        if age_days < min_days:
            continue

        iops_label = f" · {vol.iops} IOPS" if vol.iops else ""
        findings.append(
            CandidateFinding(
                rule_id="ebs_unattached",
                rule_name=config.name,
                title=f"Unattached {vol.size_gb} GiB {vol.volume_type} EBS volume ({age_days}d)",
                severity=config.default_severity,
                aws_service="EBS",
                region=vol.region,
                resource_id=vol.volume_id,
                resource_name=vol.tags.get("Name"),
                resource_type=f"{vol.volume_type} ({vol.size_gb} GiB{iops_label})",
                tags=dict(vol.tags),
                evidence=[
                    EvidenceData(
                        metric="Volume Attachment State",
                        value=f"available ({age_days} days since creation)",
                        observed_at=scan_now,
                        threshold=f"State = available >= {min_days} days",
                        window=f"{age_days} days",
                        source="AWS EC2 DescribeVolumes",
                    ),
                    EvidenceData(
                        metric="Provisioned Capacity",
                        value=f"{vol.size_gb} GiB ({vol.volume_type}){iops_label}",
                        observed_at=scan_now,
                        threshold="0 active EC2 attachments",
                        window="Point-in-time",
                        source="AWS EC2 DescribeVolumes",
                    ),
                ],
                utilization_series=[],
                savings=unavailable_savings_estimate(
                    reason="Regional EBS pricing lookup required via Pricing service.",
                    inputs={
                        "volumeId": vol.volume_id,
                        "volumeType": vol.volume_type,
                        "sizeGb": vol.size_gb,
                        "iops": vol.iops or 0,
                        "region": vol.region,
                    },
                    retrieved_at=scan_now,
                ),
            )
        )
    return findings
