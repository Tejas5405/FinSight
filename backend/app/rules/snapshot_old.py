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


def _is_lifecycle_managed(tags: dict[str, str]) -> bool:
    lowered = {k.lower(): v for k, v in tags.items()}
    return (
        "aws:backup:source-resource" in lowered
        or "aws:dlm:lifecycle-schedule-name" in lowered
        or lowered.get("dlm:managed", "").lower() == "true"
    )


def evaluate_snapshot_old(
    inventory: ScanInventory,
    config: RuleRuleConfig,
) -> list[CandidateFinding]:
    if not config.enabled:
        return []

    retention_days = int(config.thresholds.get("retention_days", 90))
    scan_now = ensure_utc(inventory.scan_now)
    assert scan_now is not None
    findings: list[CandidateFinding] = []

    for snap in inventory.ebs_snapshots:
        if is_excluded_by_tag(snap.tags):
            continue
        if snap.state != "completed":
            continue
        if snap.is_ami_backed or _is_lifecycle_managed(snap.tags):
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="snapshot_old",
                    resource_id=snap.snapshot_id,
                    region=snap.region,
                    reason="Excluded (AMI-backed or AWS Backup/DLM lifecycle-managed snapshot)",
                )
            )
            continue

        start_time = ensure_utc(snap.start_time)
        if start_time is None:
            inventory.skips.append(
                EvaluationSkip(
                    rule_id="snapshot_old",
                    resource_id=snap.snapshot_id,
                    region=snap.region,
                    reason="Missing StartTime metadata",
                )
            )
            continue

        age_days = max(0, (scan_now - start_time).days)
        if age_days <= retention_days:
            continue

        findings.append(
            CandidateFinding(
                rule_id="snapshot_old",
                rule_name=config.name,
                title=f"Aged EBS snapshot {snap.snapshot_id} ({age_days} days old)",
                severity=config.default_severity,
                aws_service="EBS",
                region=snap.region,
                resource_id=snap.snapshot_id,
                resource_name=snap.tags.get("Name") or (snap.description[:80] if snap.description else None),
                resource_type=f"EBS Snapshot ({snap.volume_size_gb} GiB source volume)",
                tags=dict(snap.tags),
                evidence=[
                    EvidenceData(
                        metric="Snapshot Age",
                        value=f"{age_days} days (created {start_time.date().isoformat()})",
                        observed_at=scan_now,
                        threshold=f"> {retention_days} days",
                        window=f"{age_days} days",
                        source="AWS EC2 DescribeSnapshots",
                    ),
                    EvidenceData(
                        metric="Source Volume Reference",
                        value=f"{snap.volume_id or 'unknown'} ({snap.volume_size_gb} GiB source logical size)",
                        observed_at=scan_now,
                        threshold="Human retention review",
                        window="Point-in-time",
                        source="AWS EC2 DescribeSnapshots",
                    ),
                ],
                utilization_series=[],
                savings=unavailable_savings_estimate(
                    reason=(
                        "AWS EBS snapshots are billed incrementally for changed blocks; "
                        "DescribeSnapshots exposes source VolumeSize only. Individual snapshot "
                        "cost cannot be attributed without resource-level Cost and Usage Report (CUR) data."
                    ),
                    inputs={
                        "snapshotId": snap.snapshot_id,
                        "sourceVolumeSizeGb": snap.volume_size_gb,
                        "ageDays": age_days,
                        "storageTier": snap.storage_tier,
                        "region": snap.region,
                    },
                    retrieved_at=scan_now,
                ),
            )
        )
    return findings
