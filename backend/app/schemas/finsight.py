from typing import Literal

from pydantic import Field

from app.schemas.common import ContractModel, UtcDatetime

Severity = Literal["critical", "high", "medium", "low"]
FindingStatus = Literal["open", "accepted", "ignored", "resolved"]
RuleId = Literal[
    "ebs_unattached",
    "eip_unassociated",
    "ec2_idle",
    "ec2_stopped_with_volumes",
    "snapshot_old",
    "rds_idle",
]
AwsService = Literal["EC2", "EBS", "VPC", "RDS", "S3"]
ConfidenceLevel = Literal["high", "medium", "low"]
ScanStage = Literal[
    "discovering",
    "collecting_metrics",
    "evaluating_rules",
    "calculating_savings",
]
ScanStatus = Literal["running", "completed", "failed"]
RemediationApproval = Literal["not_reviewed", "approved", "rejected"]
FindingSortField = Literal["savings", "severity", "detectedAt"]
SortDirection = Literal["asc", "desc"]


class SavingsEstimate(ContractModel):
    monthlyUsd: float = Field(ge=0.0)
    formula: str
    inputs: dict[str, str | int | float] = Field(default_factory=dict)
    priceSource: str
    priceRetrievedAt: UtcDatetime
    limitations: list[str] = Field(default_factory=list)
    confidence: ConfidenceLevel


class Evidence(ContractModel):
    metric: str
    value: str
    observedAt: UtcDatetime
    threshold: str | None = None
    window: str | None = None
    source: str | None = None


class UtilizationPoint(ContractModel):
    date: str
    cpuPercent: float | None = None
    networkMbps: float | None = None
    iops: int | None = None
    connections: int | None = None


class FindingExplanation(ContractModel):
    text: str
    generatedAt: UtcDatetime
    model: str
    whyDetected: str | None = None
    operationalContext: str | None = None
    caveats: str | None = None


class Finding(ContractModel):
    id: str
    scanId: str
    accountId: str
    ruleId: RuleId
    ruleName: str
    title: str
    severity: Severity
    status: FindingStatus
    awsService: AwsService
    region: str
    resourceId: str
    resourceName: str | None = None
    resourceType: str
    detectedAt: UtcDatetime
    currentMonthlyCost: float
    tags: dict[str, str] = Field(default_factory=dict)
    evidence: list[Evidence] = Field(default_factory=list)
    utilizationSeries: list[UtilizationPoint] = Field(default_factory=list)
    savings: SavingsEstimate
    explanation: FindingExplanation | None = None


class ScanProgress(ContractModel):
    stage: ScanStage
    percent: int = Field(ge=0, le=100)


class Scan(ContractModel):
    id: str
    accountId: str
    startedAt: UtcDatetime
    finishedAt: UtcDatetime | None = None
    durationSeconds: int | None = None
    status: ScanStatus
    progress: ScanProgress | None = None
    error: str | None = None
    triggeredBy: str
    regions: list[str] = Field(default_factory=list)
    resourcesScanned: int = Field(ge=0)
    findingsCount: int = Field(ge=0)
    totalMonthlySavingsUsd: float = Field(ge=0.0)


class ScanComparison(ContractModel):
    baseScanId: str
    targetScanId: str
    newFindings: list[Finding] = Field(default_factory=list)
    resolvedFindings: list[Finding] = Field(default_factory=list)
    unchangedFindings: list[Finding] = Field(default_factory=list)


class DailyCost(ContractModel):
    date: str
    service: str
    usd: float | None = None


class TopResourceCost(ContractModel):
    resourceId: str
    region: str
    monthlyCost: float
    usageType: str


class ServiceSpendSummary(ContractModel):
    service: str
    usd: float
    previousUsd: float
    changePercent: float
    sharePercent: float
    topResources: list[TopResourceCost] = Field(default_factory=list)


class PeriodTotals(ContractModel):
    periodStart: str
    periodEnd: str
    totalUsd: float
    byService: list[ServiceSpendSummary] = Field(default_factory=list)


class MonthlySpendPoint(ContractModel):
    month: str
    spend: float
    projected: float | None = None


class CostSummary(PeriodTotals):
    accountId: str
    range: Literal["7d", "30d", "90d"]
    daily: list[DailyCost] = Field(default_factory=list)
    previous: PeriodTotals | None = None
    dataFreshAt: UtcDatetime
    monthlyTrend: list[MonthlySpendPoint] = Field(default_factory=list)
    isMockData: bool = False


class CostChange(ContractModel):
    service: str
    deltaUsd: float


class RemediationStep(ContractModel):
    description: str
    command: str
    kind: Literal["aws-cli", "terraform"]


class RemediationPlan(ContractModel):
    findingId: str
    accountId: str
    title: str
    awsService: AwsService
    resourceId: str
    region: str
    severity: Severity
    monthlySavingsUsd: float
    problemDescription: str
    proposedAction: str
    steps: list[RemediationStep] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)
    rollbackNotes: str
    approval: RemediationApproval
    reviewedAt: UtcDatetime | None = None
    reviewedBy: str | None = None


class DetectionRuleConfig(ContractModel):
    id: RuleId
    name: str
    awsService: AwsService
    description: str
    enabled: bool
    defaultSeverity: Severity
    lookbackDays: int
    thresholdLabel: str
    formulaDescription: str


class AssistantRange(ContractModel):
    start: str
    end: str


class AssistantContext(ContractModel):
    findingId: str | None = None
    service: str | None = None
    range: AssistantRange | None = None


class AssistantAnswer(ContractModel):
    text: str
    evidence: list[Evidence] = Field(default_factory=list)
    generatedAt: UtcDatetime


class StartScanRequest(ContractModel):
    accountId: str | None = None
    regions: list[str] | None = None


class UpdateFindingStatusRequest(ContractModel):
    status: FindingStatus


class FindingsSummary(ContractModel):
    total: int = Field(ge=0)
    openCount: int = Field(ge=0)
    acceptedCount: int = Field(ge=0)
    openAcceptedCount: int = Field(ge=0)
    potentialMonthlySavings: float = Field(ge=0.0)
    regions: list[str] = Field(default_factory=list)


class UpdateRuleRequest(ContractModel):
    enabled: bool
    lookbackDays: int | None = Field(default=None, ge=1, le=365)


class AwsAccountSchema(ContractModel):
    id: str
    accountId: str
    name: str
    environment: Literal["Production", "Staging", "Shared Services"]
    primaryRegion: str
    status: Literal["connected", "sandbox-role", "mock-dataset"]


class ActivityEventSchema(ContractModel):
    id: str
    accountId: str
    timestamp: UtcDatetime
    actor: str
    action: str
    target: str
    category: Literal["scan", "finding", "remediation", "rule"]


class OverviewRuleSavings(ContractModel):
    ruleId: RuleId
    ruleName: str
    savings: float
    count: int


class OverviewSeverityCount(ContractModel):
    severity: Severity
    label: str
    count: int


class OverviewServiceSpend(ContractModel):
    service: str
    spend: float


class OverviewDailyTrend(ContractModel):
    date: str
    spend: float | None = None


class OverviewSummary(ContractModel):
    accountId: str
    potentialMonthlySavings: float
    openFindingsCount: int
    criticalFindingsCount: int
    resourcesScanned: int
    lastScanAt: str
    savingsByRule: list[OverviewRuleSavings] = Field(default_factory=list)
    findingsBySeverity: list[OverviewSeverityCount] = Field(default_factory=list)
    spendingByService: list[OverviewServiceSpend] = Field(default_factory=list)
    dailyCostTrend: list[OverviewDailyTrend] = Field(default_factory=list)
    topOpportunities: list[Finding] = Field(default_factory=list)
    recentScans: list[Scan] = Field(default_factory=list)
    recentFindings: list[Finding] = Field(default_factory=list)
    recentActivity: list[ActivityEventSchema] = Field(default_factory=list)


class ExplainFindingRequest(ContractModel):
    findingId: str


class AskAssistantRequest(ContractModel):
    question: str = Field(min_length=1, max_length=1500)
    context: AssistantContext = Field(default_factory=AssistantContext)


class ReviewRemediationRequest(ContractModel):
    decision: RemediationApproval


class AwsVerifyRequest(ContractModel):
    regions: list[str] | None = Field(default=None, max_length=32)
    probeServices: bool = False
    includeCostExplorer: bool = False


ConnectionCheckStatus = Literal["passed", "warning", "failed", "skipped"]
ConnectionOverallStatus = Literal["verified", "degraded", "failed", "unconfigured"]


class AwsConnectionCheckItem(ContractModel):
    name: str
    status: ConnectionCheckStatus
    detail: str


class AwsConnectionVerificationResponse(ContractModel):
    status: ConnectionOverallStatus
    roleArnConfigured: bool
    roleArnValid: bool
    externalIdConfigured: bool
    accountIdMasked: str | None = None
    accountIdentityMatched: bool
    temporaryCredentialsAvailable: bool
    credentialsExpireAt: UtcDatetime | None = None
    primaryRegion: str
    availableRegions: list[str] = Field(default_factory=list)
    unavailableRegions: list[str] = Field(default_factory=list)
    checks: list[AwsConnectionCheckItem] = Field(default_factory=list)
    checkedAt: UtcDatetime
    errorCode: str | None = None
    summary: str



