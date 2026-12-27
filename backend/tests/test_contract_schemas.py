from datetime import datetime, timezone
import json

from app.schemas import (
    AssistantAnswer,
    AssistantContext,
    AuthUser,
    CostChange,
    CostSummary,
    DailyCost,
    DetectionRuleConfig,
    Evidence,
    Finding,
    FindingExplanation,
    MonthlySpendPoint,
    Paged,
    PeriodTotals,
    RemediationPlan,
    RemediationStep,
    SavingsEstimate,
    Scan,
    ScanComparison,
    ScanProgress,
    ServiceSpendSummary,
    UtilizationPoint,
)


def test_contract_v2_dates_enums_optionals_null_costs_and_savings_serialization() -> None:
    naive_dt = datetime(2026, 12, 26, 15, 30, 0)
    utc_dt = datetime(2026, 12, 26, 15, 35, 0, tzinfo=timezone.utc)

    unavailable_savings = SavingsEstimate(
        monthlyUsd=0,
        formula="Unavailable — incremental snapshot billing attribution requires CUR.",
        inputs={"volumeSizeGb": 250, "region": "us-east-1"},
        priceSource="unavailable",
        priceRetrievedAt=naive_dt,
        limitations=[
            "EBS snapshots are billed incrementally for changed blocks; VolumeSize reflects source volume capacity."
        ],
        confidence="low",
    )

    finding = Finding(
        id="fnd-1",
        scanId="scn-1",
        accountId="sandbox-default",
        ruleId="snapshot_old",
        ruleName="Aged EBS Snapshot (>90d)",
        title="Aged snapshot snap-0abc123 (125 days)",
        severity="low",
        status="open",
        awsService="EBS",
        region="us-east-1",
        resourceId="snap-0abc123",
        resourceName=None,
        resourceType="EBS Snapshot · 250 GiB",
        detectedAt=naive_dt,
        currentMonthlyCost=0.0,
        tags={"env": "prod"},
        evidence=[
            Evidence(
                metric="Snapshot Age",
                value="125 days",
                observedAt=utc_dt,
                threshold="> 90 days",
                window="Point-in-time",
                source="AWS EC2 DescribeSnapshots",
            )
        ],
        utilizationSeries=[UtilizationPoint(date="12-26", cpuPercent=None, iops=None)],
        savings=unavailable_savings,
        explanation=FindingExplanation(
            text="Snapshot exceeds 90-day retention.",
            generatedAt=utc_dt,
            model="gemini-2.5-flash",
        ),
    )

    paged = Paged[Finding](items=[finding], total=1, page=1, pageSize=25)
    paged_json = json.loads(paged.model_dump_json())

    assert paged_json["items"][0]["detectedAt"] == "2026-12-26T15:30:00Z"
    assert paged_json["items"][0]["resourceName"] is None
    assert paged_json["items"][0]["awsService"] == "EBS"
    assert paged_json["items"][0]["savings"]["monthlyUsd"] == 0.0
    assert paged_json["items"][0]["savings"]["priceSource"] == "unavailable"
    assert paged_json["items"][0]["savings"]["confidence"] == "low"
    assert paged_json["items"][0]["savings"]["priceRetrievedAt"] == "2026-12-26T15:30:00Z"
    assert len(paged_json["items"][0]["savings"]["limitations"]) == 1

    # CostSummary strictly preserves null DailyCost.usd distinct from 0.0
    cost_summary = CostSummary(
        accountId="sandbox-default",
        range="30d",
        periodStart="2026-11-27",
        periodEnd="2026-12-26",
        totalUsd=1420.50,
        byService=[
            ServiceSpendSummary(
                service="EC2",
                usd=900.00,
                previousUsd=800.00,
                changePercent=12.5,
                sharePercent=63.4,
                topResources=[],
            )
        ],
        daily=[
            DailyCost(date="2026-12-24", service="EC2", usd=0.0),
            DailyCost(date="2026-12-25", service="EC2", usd=None),
        ],
        previous=PeriodTotals(
            periodStart="2026-10-28",
            periodEnd="2026-11-26",
            totalUsd=1250.00,
            byService=[],
        ),
        dataFreshAt=utc_dt,
        monthlyTrend=[MonthlySpendPoint(month="2026-12", spend=1420.50)],
        isMockData=False,
    )
    cost_json = json.loads(cost_summary.model_dump_json())
    assert cost_json["daily"][0]["usd"] == 0.0
    assert cost_json["daily"][1]["usd"] is None
    assert cost_json["dataFreshAt"] == "2026-12-26T15:35:00Z"
    assert cost_json["byService"][0]["topResources"] == []

    # Scan, ScanComparison, CostChange, RemediationPlan, DetectionRuleConfig, Assistant & AuthUser
    scan = Scan(
        id="scn-1",
        accountId="sandbox-default",
        startedAt=utc_dt,
        finishedAt=None,
        durationSeconds=None,
        status="running",
        progress=ScanProgress(stage="collecting_metrics", percent=45),
        error=None,
        triggeredBy="Elena Vance",
        regions=["us-east-1"],
        resourcesScanned=42,
        findingsCount=3,
        totalMonthlySavingsUsd=124.50,
    )
    assert json.loads(scan.model_dump_json())["progress"] == {
        "stage": "collecting_metrics",
        "percent": 45,
    }

    comp = ScanComparison(baseScanId="scn-0", targetScanId="scn-1", newFindings=[finding])
    assert len(json.loads(comp.model_dump_json())["newFindings"]) == 1

    change = CostChange(service="EC2", deltaUsd=100.0)
    assert json.loads(change.model_dump_json()) == {"service": "EC2", "deltaUsd": 100.0}

    rem = RemediationPlan(
        findingId="fnd-1",
        accountId="sandbox-default",
        title="Aged snapshot",
        awsService="EBS",
        resourceId="snap-0abc123",
        region="us-east-1",
        severity="low",
        monthlySavingsUsd=0.0,
        problemDescription="Snapshot older than 90 days.",
        proposedAction="Review AMI references manually.",
        steps=[
            RemediationStep(
                description="Inspect AMI references",
                command="aws ec2 describe-images --owners self",
                kind="aws-cli",
            )
        ],
        risks=["Snapshot may back a golden AMI."],
        rollbackNotes="Enable EBS Recycle Bin before deleting.",
        approval="not_reviewed",
        reviewedAt=None,
        reviewedBy=None,
    )
    assert json.loads(rem.model_dump_json())["approval"] == "not_reviewed"

    rule_cfg = DetectionRuleConfig(
        id="eip_unassociated",
        name="Unassociated Elastic IP",
        awsService="VPC",
        description="Detects unassociated Elastic IPs.",
        enabled=True,
        defaultSeverity="medium",
        lookbackDays=7,
        thresholdLabel="AssociationId = null",
        formulaDescription="Verified Public IPv4 Hourly Rate * 730h",
    )
    assert json.loads(rule_cfg.model_dump_json())["awsService"] == "VPC"

    ctx = AssistantContext(findingId="fnd-1", service="EBS")
    ans = AssistantAnswer(text="Flagged due to 125d age.", evidence=[], generatedAt=utc_dt)
    assert json.loads(ctx.model_dump_json())["findingId"] == "fnd-1"
    assert json.loads(ans.model_dump_json())["evidence"] == []

    auth_user = AuthUser(
        id="u-1",
        email="dev@finsight.dev",
        fullName="Elena Vance",
        role="Staff FinOps Engineer",
        mode="authenticated",
    )
    assert json.loads(auth_user.model_dump_json())["mode"] == "authenticated"
