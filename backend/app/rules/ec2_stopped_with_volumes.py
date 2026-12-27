import json

from app.rules.base import (
    CandidateFinding,
    EvaluationSkip,
    EvidenceData,
    RuleRuleConfig,
    ScanInventory,
    ensure_utc,
    is_excluded_by_tag,
    parse_ec2_stopped_since,
    unavailable_savings_estimate,
)


def evaluate_ec2_stopped_with_volumes(
    inventory: ScanInventory,
    config: RuleRuleConfig,
) -> list[CandidateFinding]:
    if not config.enabled:
        return []

    min_stopped_days = int(config.thresholds.get("min_stopped_days", 7))
    scan_now = ensure_utc(inventory.scan_now)
    assert scan_now is not None

    volumes_by_id = {(v.region, v.volume_id): v for v in inventory.ebs_volumes}
    findings: list[CandidateFinding] = []

    for inst in inventory.ec2_instances:
        if is_excluded_by_tag(inst.tags):
            continue
        if inst.state != "stopped":
            continue
        if not inst.attached_volume_ids:
            continue

        stopped_since = parse_ec2_stopped_since(inst.state_transition_reason)
        if stopped_since is None:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="ec2_stopped_with_volumes",
                    resource_id=inst.instance_id,
                    region=inst.region,
                    reason="StateTransitionReason missing parseable stop timestamp",
                )
            )
            continue

        stopped_days = max(0, (scan_now - stopped_since).days)
        if stopped_days < min_stopped_days:
            continue

        attached_vols = [
            volumes_by_id[(inst.region, vol_id)]
            for vol_id in inst.attached_volume_ids
            if (inst.region, vol_id) in volumes_by_id
        ]
        if not attached_vols:
            continue

        total_gb = sum(v.size_gb for v in attached_vols)
        if total_gb <= 0:
            continue

        vol_specs = [
            {
                "volumeId": v.volume_id,
                "volumeType": v.volume_type,
                "sizeGb": v.size_gb,
                "iops": v.iops or 0,
            }
            for v in attached_vols
        ]
        types_summary = ", ".join(sorted({v.volume_type for v in attached_vols}))

        findings.append(
            CandidateFinding(
                rule_id="ec2_stopped_with_volumes",
                rule_name=config.name,
                title=(
                    f"Stopped EC2 instance {inst.instance_id} retaining "
                    f"{total_gb} GiB attached EBS ({stopped_days}d)"
                ),
                severity=config.default_severity,
                aws_service="EC2",
                region=inst.region,
                resource_id=inst.instance_id,
                resource_name=inst.tags.get("Name"),
                resource_type=f"{inst.instance_type} (stopped, {total_gb} GiB {types_summary})",
                tags=dict(inst.tags),
                evidence=[
                    EvidenceData(
                        metric="EC2 Compute State",
                        value=f"stopped ({stopped_days} days; $0.00/mo EC2 compute)",
                        observed_at=scan_now,
                        threshold=f"stopped >= {min_stopped_days} days",
                        window=f"{stopped_days} days",
                        source="AWS EC2 DescribeInstances",
                    ),
                    EvidenceData(
                        metric="Attached EBS Footprint",
                        value=f"{total_gb} GiB across {len(attached_vols)} volume(s)",
                        observed_at=scan_now,
                        threshold="> 0 GiB retained while stopped",
                        window="Point-in-time",
                        source="AWS EC2 DescribeVolumes",
                    ),
                ],
                utilization_series=[],
                savings=unavailable_savings_estimate(
                    reason="Regional EBS storage lookup required to quantify ongoing attached volume expenditure.",
                    inputs={
                        "instanceId": inst.instance_id,
                        "attachedEbsGb": total_gb,
                        "volumeCount": len(attached_vols),
                        "computeMonthlyUsd": 0,
                        "region": inst.region,
                        "volumesJson": json.dumps(vol_specs, sort_keys=True),
                    },
                    retrieved_at=scan_now,
                    extra_limitations=[
                        "Stopped EC2 compute already incurs $0.00/mo; this reports continuing EBS storage expenditure.",
                        "Realizing storage reduction requires human confirmation before snapshotting/terminating volumes.",
                    ],
                ),
            )
        )
    return findings
