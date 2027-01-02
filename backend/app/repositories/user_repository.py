from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.tables import AnalysisHistory, DetectionRule, User

DEFAULT_RULE_DEFINITIONS: list[dict[str, Any]] = [
    {
        "rule_id": "ebs_unattached",
        "name": "Unattached EBS Volume",
        "aws_service": "EBS",
        "description": "Detects EBS volumes in the available state with zero attached instances.",
        "default_severity": "medium",
        "lookback_days": 14,
        "threshold_label": "State = available >= 7 days",
        "thresholds_json": {"min_unattached_days": 7},
        "formula_description": "(Size GiB * Regional GB-Mo Rate) + Provisioned IOPS Cost",
    },
    {
        "rule_id": "eip_unassociated",
        "name": "Unassociated Elastic IP",
        "aws_service": "VPC",
        "description": "Detects Elastic IPv4 addresses without an associated ENI or EC2 instance.",
        "default_severity": "medium",
        "lookback_days": 7,
        "threshold_label": "AssociationId = null",
        "thresholds_json": {"hours_per_month": 730},
        "formula_description": "Verified Public IPv4 Hourly Rate * 730 hours",
    },
    {
        "rule_id": "ec2_idle",
        "name": "Idle EC2 Instance",
        "aws_service": "EC2",
        "description": "Evaluates CloudWatch Avg/p95 CPU, network utilization, and metric coverage over 14 days.",
        "default_severity": "high",
        "lookback_days": 14,
        "threshold_label": "Avg CPU < 5.0% · p95 CPU < 20.0% · Coverage >= 70%",
        "thresholds_json": {
            "max_avg_cpu_percent": 5.0,
            "max_p95_cpu_percent": 20.0,
            "max_network_mbps": 2.0,
            "min_coverage_ratio": 0.7,
        },
        "formula_description": "Compatible Target Delta * 730 hours (when defensible)",
    },
    {
        "rule_id": "ec2_stopped_with_volumes",
        "name": "Stopped EC2 With Attached Volumes",
        "aws_service": "EC2",
        "description": "Detects stopped EC2 instances retaining attached EBS volumes and reports ongoing storage exposure.",
        "default_severity": "medium",
        "lookback_days": 30,
        "threshold_label": "State = stopped >= 7 days · Attached EBS > 0 GiB",
        "thresholds_json": {"min_stopped_days": 7},
        "formula_description": "$0.00 compute + Sum(Attached EBS GiB * Regional Rate)",
    },
    {
        "rule_id": "snapshot_old",
        "name": "Aged EBS Snapshot (>90d)",
        "aws_service": "EBS",
        "description": "Flags EBS snapshots older than the 90-day retention policy for human review.",
        "default_severity": "low",
        "lookback_days": 90,
        "threshold_label": "Age > 90 days",
        "thresholds_json": {"retention_days": 90},
        "formula_description": "Unavailable unless verified incremental CUR billing attribution exists",
    },
    {
        "rule_id": "rds_idle",
        "name": "Idle RDS Database",
        "aws_service": "RDS",
        "description": "Evaluates RDS CPU, DatabaseConnections, and metric coverage over 14 days.",
        "default_severity": "high",
        "lookback_days": 14,
        "threshold_label": "Avg CPU < 10.0% · Max Connections < 5 · Coverage >= 70%",
        "thresholds_json": {
            "max_avg_cpu_percent": 10.0,
            "max_connections": 5,
            "min_coverage_ratio": 0.7,
        },
        "formula_description": "(Current Hourly - Compatible Target Hourly) * 730 hours",
    },
]


class UserRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get_by_email(self, email: str) -> User | None:
        stmt = select(User).where(User.email == email.lower().strip())
        return self.db.execute(stmt).scalar_one_or_none()

    def get_by_google_sub(self, google_sub: str) -> User | None:
        stmt = select(User).where(User.google_sub == google_sub)
        return self.db.execute(stmt).scalar_one_or_none()

    def get_by_id(self, user_id: uuid.UUID) -> User | None:
        return self.db.get(User, user_id)

    def create_user(
        self,
        *,
        email: str,
        hashed_password: str | None,
        full_name: str,
        role: str = "Cloud FinOps Engineer",
        timezone: str = "UTC",
        google_sub: str | None = None,
    ) -> User:
        user = User(
            email=email.lower().strip(),
            hashed_password=hashed_password,
            google_sub=google_sub,
            full_name=full_name.strip(),
            role=role.strip(),
            timezone=timezone.strip(),
        )
        self.db.add(user)
        self.db.flush()
        self.ensure_default_rules(user)
        self.db.add(
            AnalysisHistory(
                user_id=user.id,
                actor=user.full_name,
                category="auth",
                action="User account provisioned",
                target=user.email,
                metadata_json={"role": user.role},
            )
        )
        self.db.commit()
        self.db.refresh(user)
        return user

    def ensure_default_rules(self, user: User) -> list[DetectionRule]:
        existing = {
            r.rule_id: r
            for r in self.db.execute(
                select(DetectionRule).where(DetectionRule.user_id == user.id)
            ).scalars()
        }
        created_or_existing: list[DetectionRule] = []
        for rule_def in DEFAULT_RULE_DEFINITIONS:
            rule = existing.get(rule_def["rule_id"])
            if rule is None:
                rule = DetectionRule(user_id=user.id, **rule_def)
                self.db.add(rule)
            created_or_existing.append(rule)
        self.db.flush()
        return created_or_existing

    def record_login(self, user: User) -> None:
        self.db.add(
            AnalysisHistory(
                user_id=user.id,
                actor=user.full_name,
                category="auth",
                action="User authenticated via JWT cookie",
                target=user.email,
                metadata_json={},
            )
        )
        self.db.commit()
