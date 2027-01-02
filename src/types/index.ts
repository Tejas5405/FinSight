export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type FindingStatus = 'open' | 'accepted' | 'ignored' | 'resolved';

export type RuleId =
  | 'ebs_unattached'
  | 'eip_unassociated'
  | 'ec2_idle'
  | 'ec2_stopped_with_volumes'
  | 'snapshot_old'
  | 'rds_idle';

export type AwsService = 'EC2' | 'EBS' | 'VPC' | 'RDS' | 'S3';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface SavingsEstimate {
  monthlyUsd: number;
  formula: string;
  inputs: Record<string, string | number>;
  priceSource: string;
  priceRetrievedAt: string;
  limitations: string[];
  confidence: ConfidenceLevel;
}

export interface Evidence {
  metric: string;
  value: string;
  observedAt: string;
  threshold?: string | null;
  window?: string | null;
  source?: string | null;
}

export interface UtilizationPoint {
  date: string;
  cpuPercent?: number | null;
  networkMbps?: number | null;
  iops?: number | null;
  connections?: number | null;
}

export interface FindingExplanation {
  text: string;
  generatedAt: string;
  model: string;
  whyDetected?: string | null;
  operationalContext?: string | null;
  caveats?: string | null;
}

export interface Finding {
  id: string;
  scanId: string;
  accountId: string;
  ruleId: RuleId;
  ruleName: string;
  title: string;
  severity: Severity;
  status: FindingStatus;
  awsService: AwsService;
  region: string;
  resourceId: string;
  resourceName?: string | null;
  resourceType: string;
  detectedAt: string;
  currentMonthlyCost: number;
  tags: Record<string, string>;
  evidence: Evidence[];
  utilizationSeries: UtilizationPoint[];
  savings: SavingsEstimate;
  explanation?: FindingExplanation | null;
}

export type ScanStage =
  | 'discovering'
  | 'collecting_metrics'
  | 'evaluating_rules'
  | 'calculating_savings';

export interface ScanProgress {
  stage: ScanStage;
  percent: number;
}

export type ScanStatus = 'running' | 'completed' | 'failed';

export interface Scan {
  id: string;
  accountId: string;
  startedAt: string;
  finishedAt?: string | null;
  durationSeconds?: number | null;
  status: ScanStatus;
  progress?: ScanProgress | null;
  error?: string | null;
  triggeredBy: string;
  regions: string[];
  resourcesScanned: number;
  findingsCount: number;
  totalMonthlySavingsUsd: number;
}

export interface ScanComparison {
  baseScanId: string;
  targetScanId: string;
  newFindings: Finding[];
  resolvedFindings: Finding[];
  unchangedFindings: Finding[];
}

export interface DailyCost {
  date: string;
  service: string;
  usd: number | null;
}

export interface ServiceSpendSummary {
  service: string;
  usd: number;
  previousUsd: number;
  changePercent: number;
  sharePercent: number;
  topResources: {
    resourceId: string;
    region: string;
    monthlyCost: number;
    usageType: string;
  }[];
}

export interface PeriodTotals {
  periodStart: string;
  periodEnd: string;
  totalUsd: number;
  byService: ServiceSpendSummary[];
}

export interface MonthlySpendPoint {
  month: string;
  spend: number;
  projected?: number | null;
}

export interface CostSummary extends PeriodTotals {
  accountId: string;
  range: '7d' | '30d' | '90d';
  daily: DailyCost[];
  previous?: PeriodTotals | null;
  dataFreshAt: string;
  monthlyTrend: MonthlySpendPoint[];
  isMockData: boolean;
}

export interface CostChange {
  service: string;
  deltaUsd: number;
}

export interface RemediationStep {
  description: string;
  command: string;
  kind: 'aws-cli' | 'terraform';
}

export type RemediationApproval = 'not_reviewed' | 'approved' | 'rejected';

export interface RemediationPlan {
  findingId: string;
  accountId: string;
  title: string;
  awsService: AwsService;
  resourceId: string;
  region: string;
  severity: Severity;
  monthlySavingsUsd: number;
  problemDescription: string;
  proposedAction: string;
  steps: RemediationStep[];
  risks: string[];
  rollbackNotes: string;
  approval: RemediationApproval;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
}

export type FindingSortField = 'savings' | 'severity' | 'detectedAt';
export type SortDirection = 'asc' | 'desc';

export interface FindingQuery {
  accountId?: string;
  search?: string;
  severity?: Severity | 'all';
  status?: FindingStatus | 'all';
  service?: AwsService | 'all';
  region?: string | 'all';
  ruleId?: RuleId | 'all';
  sort?: {
    field: FindingSortField;
    dir: SortDirection;
  };
  page: number;
  pageSize: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface FindingsSummary {
  total: number;
  openCount: number;
  acceptedCount: number;
  openAcceptedCount: number;
  potentialMonthlySavings: number;
  regions: string[];
}

export interface LoginResult {
  accessToken?: string | null;
  user?: AuthUser | null;
  mfaRequired?: boolean;
  mfaToken?: string | null;
}

export interface UserSettingsPrefs {
  timezone: string;
  defaultRegionFilter: string;
  requireApprovalBeforeComplete: boolean;
  compactTables: boolean;
  criticalFindingsAlert: boolean;
  weeklySavingsDigest: boolean;
  scanCompletionAlert: boolean;
  mfaEnabled: boolean;
}

export interface AwsAccount {
  id: string;
  accountId: string;
  name: string;
  environment: 'Production' | 'Staging' | 'Shared Services';
  primaryRegion: string;
  status: 'connected' | 'sandbox-role' | 'mock-dataset';
}

export interface ActivityEvent {
  id: string;
  accountId: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  category: 'scan' | 'finding' | 'remediation' | 'rule';
}

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  severity: Severity | 'info';
  read: boolean;
  linkTo: string;
}

export interface DetectionRuleConfig {
  id: RuleId;
  name: string;
  awsService: AwsService;
  description: string;
  enabled: boolean;
  defaultSeverity: Severity;
  lookbackDays: number;
  thresholdLabel: string;
  formulaDescription: string;
}

export interface SettingsState {
  profile: {
    fullName: string;
    email: string;
    role: string;
    timezone: string;
  };
  preferences: {
    defaultCurrency: 'USD';
    defaultRegionFilter: string;
    requireApprovalBeforeComplete: boolean;
    compactTables: boolean;
  };
  notifications: {
    criticalFindingsAlert: boolean;
    weeklySavingsDigest: boolean;
    scanCompletionAlert: boolean;
    slackWebhookConfigured: boolean;
  };
  awsIntegration: {
    connectionStatus: string;
    roleArn: string;
    externalId: string;
    readOnlyPolicyPreview: string;
  };
  security: {
    mfaEnforced: boolean;
    sessionTimeoutMinutes: number;
    readOnlyModeLocked: true;
    auditRetentionDays: number;
  };
}

export interface OverviewSummary {
  accountId: string;
  potentialMonthlySavings: number;
  openFindingsCount: number;
  criticalFindingsCount: number;
  resourcesScanned: number;
  lastScanAt: string;
  savingsByRule: { ruleId: RuleId; ruleName: string; savings: number; count: number }[];
  findingsBySeverity: { severity: Severity; label: string; count: number }[];
  spendingByService: { service: string; spend: number }[];
  dailyCostTrend: { date: string; spend: number | null }[];
  topOpportunities: Finding[];
  recentScans: Scan[];
  recentFindings: Finding[];
  recentActivity: ActivityEvent[];
}

export interface AssistantContext {
  findingId?: string | null;
  service?: string | null;
  range?: { start: string; end: string } | null;
}

export interface AssistantAnswer {
  text: string;
  evidence: Evidence[];
  generatedAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  mode: 'demo' | 'authenticated';
  hasPassword?: boolean;
}

export interface AwsVerifyRequest {
  regions?: string[];
  probeServices?: boolean;
  includeCostExplorer?: boolean;
}

export type ConnectionCheckStatus = 'passed' | 'warning' | 'failed' | 'skipped';
export type ConnectionOverallStatus = 'verified' | 'degraded' | 'failed' | 'unconfigured';

export interface AwsConnectionCheckItem {
  name: string;
  status: ConnectionCheckStatus;
  detail: string;
}

export interface AwsConnectionVerificationResponse {
  status: ConnectionOverallStatus;
  roleArnConfigured: boolean;
  roleArnValid: boolean;
  externalIdConfigured: boolean;
  accountIdMasked: string | null;
  accountIdentityMatched: boolean;
  temporaryCredentialsAvailable: boolean;
  credentialsExpireAt: string | null;
  primaryRegion: string;
  availableRegions: string[];
  unavailableRegions: string[];
  checks: AwsConnectionCheckItem[];
  checkedAt: string;
  errorCode: string | null;
  summary: string;
}

