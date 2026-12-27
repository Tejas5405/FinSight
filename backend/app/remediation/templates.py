from dataclasses import dataclass
import re

from app.models.tables import Finding
from app.schemas.finsight import RemediationStep

SAFE_AWS_ID_RE = re.compile(r"^[A-Za-z0-9._:/-]{1,128}$")
SAFE_REGION_RE = re.compile(r"^[a-z]{2}-[a-z]+-\d{1,2}$")


def _safe_id(value: str, fallback: str = "<resource-id>") -> str:
    cleaned = value.strip()
    return cleaned if SAFE_AWS_ID_RE.match(cleaned) else fallback


def _safe_region(value: str) -> str:
    cleaned = value.strip()
    return cleaned if SAFE_REGION_RE.match(cleaned) else "us-east-1"


def _safe_type_token(value: object, fallback: str = "<target-type>") -> str:
    if not isinstance(value, str):
        return fallback
    cleaned = value.strip()
    return cleaned if re.match(r"^[A-Za-z0-9._-]{1,40}$", cleaned) else fallback


@dataclass(frozen=True)
class RemediationTemplatePayload:
    problem_description: str
    proposed_action: str
    steps: list[RemediationStep]
    risks: list[str]
    rollback_notes: str


def build_deterministic_remediation(finding: Finding) -> RemediationTemplatePayload:
    """Generates read-only advisory remediation steps deterministically without LLM involvement."""
    res_id = _safe_id(finding.resource_id)
    region = _safe_region(finding.region)
    inputs = dict(finding.savings_inputs or {})
    rule_id = finding.rule_id

    if rule_id == "ebs_unattached":
        return RemediationTemplatePayload(
            problem_description=(
                f"EBS volume {res_id} ({finding.resource_type}) in {region} is in the 'available' "
                "state with zero active EC2 attachments while continuing to incur block storage charges."
            ),
            proposed_action=(
                f"Archive volume {res_id} to an EBS snapshot for retention safety, confirm no cluster "
                "or CSI recovery workflow references it, and manually delete the unattached volume."
            ),
            steps=[
                RemediationStep(
                    description="Create a backup snapshot before deleting the volume",
                    command=(
                        f"aws ec2 create-snapshot --region {region} --volume-id {res_id} "
                        f"--description \"FinSight pre-removal archive for {res_id}\""
                    ),
                    kind="aws-cli",
                ),
                RemediationStep(
                    description="Wait for snapshot completion, then delete the unattached EBS volume",
                    command=f"aws ec2 delete-volume --region {region} --volume-id {res_id}",
                    kind="aws-cli",
                ),
                RemediationStep(
                    description="Remove or decommission the volume block in Terraform if managed via IaC",
                    command=(
                        f"# Verify Terraform state before removing resource \"aws_ebs_volume\" for {res_id}\n"
                        f"terraform state rm aws_ebs_volume.orphan_{res_id.replace('-', '_')}"
                    ),
                    kind="terraform",
                ),
            ],
            risks=[
                "Deleting an EBS volume without a verified snapshot permanently destroys stored data.",
                "Kubernetes CSI or stateful ASG recovery scripts may expect retained volumes by tag or ID.",
            ],
            rollback_notes=(
                "Restore a new EBS volume from the archive snapshot using "
                f"`aws ec2 create-volume --region {region} --availability-zone <az> --snapshot-id <snap-id>`."
            ),
        )

    if rule_id == "eip_unassociated":
        return RemediationTemplatePayload(
            problem_description=(
                f"Elastic IP allocation {res_id} in {region} has no associated EC2 instance or ENI "
                "and incurs AWS hourly idle Public IPv4 charges."
            ),
            proposed_action=(
                f"Verify DNS A-records and external partner IP allowlists do not rely on {res_id}, "
                "then manually release the unassociated Elastic IP allocation."
            ),
            steps=[
                RemediationStep(
                    description="Inspect allocation metadata and tags before release",
                    command=f"aws ec2 describe-addresses --region {region} --allocation-ids {res_id}",
                    kind="aws-cli",
                ),
                RemediationStep(
                    description="Release the unassociated Elastic IPv4 address",
                    command=f"aws ec2 release-address --region {region} --allocation-id {res_id}",
                    kind="aws-cli",
                ),
                RemediationStep(
                    description="Remove unused aws_eip resource definition in Terraform",
                    command=(
                        f"# Audit DNS and firewall allowlists, then remove aws_eip matching {res_id}\n"
                        "terraform plan -target=aws_eip.unused"
                    ),
                    kind="terraform",
                ),
            ],
            risks=[
                "Once released, the specific public IPv4 address may not be re-allocatable.",
                "External third-party webhook allowlists or stale DNS A-records could break if still referenced.",
            ],
            rollback_notes=(
                "Re-associate a new Elastic IP via `aws ec2 allocate-address` or attempt recovery via "
                "`aws ec2 allocate-address --address <ip>` immediately if still unallocated."
            ),
        )

    if rule_id == "ec2_idle":
        target_type = _safe_type_token(inputs.get("targetType"), fallback="<validated-smaller-type>")
        return RemediationTemplatePayload(
            problem_description=(
                f"EC2 instance {res_id} ({finding.resource_type}) in {region} exhibits sustained low "
                "CloudWatch CPU (Avg & p95) and low network utilization across the evaluation window."
            ),
            proposed_action=(
                f"Confirm workload memory and cron schedules with the owning team, then stop or resize "
                f"{res_id} (e.g., to {target_type}) during an approved maintenance window."
            ),
            steps=[
                RemediationStep(
                    description="Capture a safety AMI before stopping or modifying the instance",
                    command=(
                        f"aws ec2 create-image --region {region} --instance-id {res_id} "
                        f"--name \"finsight-pre-resize-{res_id}\" --no-reboot"
                    ),
                    kind="aws-cli",
                ),
                RemediationStep(
                    description="Stop the idle instance safely prior to resizing or decommissioning",
                    command=f"aws ec2 stop-instances --region {region} --instance-ids {res_id}",
                    kind="aws-cli",
                ),
                RemediationStep(
                    description="Update instance_type in Terraform after confirming RAM headroom",
                    command=(
                        f"resource \"aws_instance\" \"workload\" {{\n"
                        f"  # Update {res_id} after memory validation\n"
                        f"  instance_type = \"{target_type}\"\n"
                        f"}}"
                    ),
                    kind="terraform",
                ),
            ],
            risks=[
                "Host CloudWatch telemetry excludes OS RAM usage unless CloudWatch Agent is installed.",
                "Scheduled end-of-month batch jobs or passive failover roles may appear idle between runs.",
            ],
            rollback_notes=(
                f"Modify instance type back to `{finding.resource_type}` while stopped and run "
                f"`aws ec2 start-instances --region {region} --instance-ids {res_id}`."
            ),
        )

    if rule_id == "ec2_stopped_with_volumes":
        return RemediationTemplatePayload(
            problem_description=(
                f"EC2 instance {res_id} in {region} is stopped ($0.00/mo EC2 compute) while retaining "
                "attached EBS volumes that continue incurring monthly block storage charges."
            ),
            proposed_action=(
                f"Verify whether stopped instance {res_id} is still needed for rapid restart; if obsolete, "
                "create an archival AMI and decommission the instance and attached volumes."
            ),
            steps=[
                RemediationStep(
                    description="Archive stopped instance state to an AMI before cleanup",
                    command=(
                        f"aws ec2 create-image --region {region} --instance-id {res_id} "
                        f"--name \"finsight-stopped-archive-{res_id}\""
                    ),
                    kind="aws-cli",
                ),
                RemediationStep(
                    description="Terminate obsolete instance once AMI status is 'available'",
                    command=f"aws ec2 terminate-instances --region {region} --instance-ids {res_id}",
                    kind="aws-cli",
                ),
            ],
            risks=[
                "Archiving to an AMI retains incremental snapshot charges (~$0.05/GB-month for stored blocks).",
                "EBS volumes with DeleteOnTermination=false remain unattached until explicitly deleted.",
            ],
            rollback_notes=(
                "Launch a replacement EC2 instance from the created archival AMI if workload recovery is needed."
            ),
        )

    if rule_id == "snapshot_old":
        return RemediationTemplatePayload(
            problem_description=(
                f"EBS snapshot {res_id} in {region} exceeds the configured 90-day retention policy "
                "and is not actively backing a registered AMI or AWS Backup lifecycle plan."
            ),
            proposed_action=(
                f"Confirm audit/compliance retention requirements with data owners before manually "
                f"deleting snapshot {res_id}."
            ),
            steps=[
                RemediationStep(
                    description="Confirm no registered AMI references this snapshot",
                    command=(
                        f"aws ec2 describe-images --region {region} --owners self "
                        f"--filters \"Name=block-device-mapping.snapshot-id,Values={res_id}\""
                    ),
                    kind="aws-cli",
                ),
                RemediationStep(
                    description="Delete the expired snapshot after retention sign-off",
                    command=f"aws ec2 delete-snapshot --region {region} --snapshot-id {res_id}",
                    kind="aws-cli",
                ),
            ],
            risks=[
                "EBS snapshots are incremental; blocks shared with newer snapshots remain billed in the chain.",
                "Deleting an archival snapshot cannot be undone and may violate SOC2/HIPAA retention rules.",
            ],
            rollback_notes=(
                "Deleted snapshots cannot be restored by AWS; verify compliance sign-off prior to deletion."
            ),
        )

    # rds_idle
    target_class = _safe_type_token(inputs.get("targetClass"), fallback="<validated-smaller-db-class>")
    return RemediationTemplatePayload(
        problem_description=(
            f"RDS instance {res_id} ({finding.resource_type}) in {region} shows sustained low CPU "
            "and minimal database connections across the 14-day CloudWatch window."
        ),
        proposed_action=(
            f"Take a manual DB snapshot of {res_id}, confirm application connection pools and failover needs, "
            f"and schedule an instance-class modification (e.g., to {target_class}) during maintenance."
        ),
        steps=[
            RemediationStep(
                description="Take a manual pre-change DB snapshot",
                command=(
                    f"aws rds create-db-snapshot --region {region} --db-instance-identifier {res_id} "
                    f"--db-snapshot-identifier \"finsight-pre-resize-{res_id[:40]}\""
                ),
                kind="aws-cli",
            ),
            RemediationStep(
                description="Modify DB instance class during the next maintenance window",
                command=(
                    f"aws rds modify-db-instance --region {region} --db-instance-identifier {res_id} "
                    f"--db-instance-class {target_class} --no-apply-immediately"
                ),
                kind="aws-cli",
            ),
            RemediationStep(
                description="Align instance_class in Terraform IaC configuration",
                command=(
                    f"resource \"aws_db_instance\" \"database\" {{\n"
                    f"  identifier     = \"{res_id}\"\n"
                    f"  instance_class = \"{target_class}\"\n"
                    f"}}"
                ),
                kind="terraform",
            ),
        ],
        risks=[
            "Modifying an RDS instance class causes brief failover/restart unavailability.",
            "Standby/admin databases or month-end reporting jobs may have burst traffic outside the 14d window.",
        ],
        rollback_notes=(
            f"Modify DB instance class back to previous tier or restore from manual snapshot "
            f"`finsight-pre-resize-{res_id[:40]}`."
        ),
    )
