from app.rules.base import CandidateFinding, RuleRuleConfig, ScanInventory
from app.rules.ebs_unattached import evaluate_ebs_unattached
from app.rules.ec2_idle import evaluate_ec2_idle
from app.rules.ec2_stopped_with_volumes import evaluate_ec2_stopped_with_volumes
from app.rules.eip_unassociated import evaluate_eip_unassociated
from app.rules.rds_idle import evaluate_rds_idle
from app.rules.snapshot_old import evaluate_snapshot_old

RULE_EVALUATORS = {
    "ebs_unattached": evaluate_ebs_unattached,
    "eip_unassociated": evaluate_eip_unassociated,
    "ec2_idle": evaluate_ec2_idle,
    "ec2_stopped_with_volumes": evaluate_ec2_stopped_with_volumes,
    "snapshot_old": evaluate_snapshot_old,
    "rds_idle": evaluate_rds_idle,
}


def evaluate_all_rules(
    inventory: ScanInventory,
    rule_configs: dict[str, RuleRuleConfig],
) -> list[CandidateFinding]:
    findings: list[CandidateFinding] = []
    for rule_id, evaluator in RULE_EVALUATORS.items():
        cfg = rule_configs.get(rule_id)
        if cfg is None or not cfg.enabled:
            continue
        findings.extend(evaluator(inventory, cfg))
    return findings
