from app.rules.base import (
    CandidateFinding,
    EvidenceData,
    RuleRuleConfig,
    ScanInventory,
    ensure_utc,
    is_excluded_by_tag,
    unavailable_savings_estimate,
)


def evaluate_eip_unassociated(
    inventory: ScanInventory,
    config: RuleRuleConfig,
) -> list[CandidateFinding]:
    if not config.enabled:
        return []

    scan_now = ensure_utc(inventory.scan_now)
    assert scan_now is not None
    findings: list[CandidateFinding] = []

    for eip in inventory.elastic_ips:
        if is_excluded_by_tag(eip.tags):
            continue
        if eip.association_id or eip.instance_id or eip.network_interface_id:
            continue

        resource_id = eip.allocation_id or eip.public_ip
        findings.append(
            CandidateFinding(
                rule_id="eip_unassociated",
                rule_name=config.name,
                title=f"Unassociated Elastic IP {eip.public_ip} in {eip.region}",
                severity=config.default_severity,
                aws_service="VPC",
                region=eip.region,
                resource_id=resource_id,
                resource_name=eip.tags.get("Name") or eip.public_ip,
                resource_type=f"{eip.domain.upper()} Elastic IPv4",
                tags=dict(eip.tags),
                evidence=[
                    EvidenceData(
                        metric="ENI / Instance Association",
                        value="Unassociated (AssociationId = null)",
                        observed_at=scan_now,
                        threshold="Associated ENI or EC2 Instance",
                        window="Point-in-time",
                        source="AWS EC2 DescribeAddresses",
                    ),
                    EvidenceData(
                        metric="Allocation Metadata",
                        value=f"PublicIp {eip.public_ip} ({resource_id})",
                        observed_at=scan_now,
                        threshold="Active attachment",
                        window="Point-in-time",
                        source="AWS EC2 DescribeAddresses",
                    ),
                ],
                utilization_series=[],
                savings=unavailable_savings_estimate(
                    reason="Verified VPC Public IPv4 hourly rate lookup required via Pricing service.",
                    inputs={
                        "allocationId": resource_id,
                        "publicIp": eip.public_ip,
                        "domain": eip.domain,
                        "region": eip.region,
                        "hoursPerMonth": int(config.thresholds.get("hours_per_month", 730)),
                    },
                    retrieved_at=scan_now,
                ),
            )
        )
    return findings
