import type {
  AssistantAnswer,
  AssistantContext,
  AuthUser,
  AwsAccount,
  AwsConnectionVerificationResponse,
  AwsVerifyRequest,
  CostChange,
  CostSummary,
  DetectionRuleConfig,
  Finding,
  FindingExplanation,
  FindingQuery,
  FindingsSummary,
  FindingStatus,
  LoginResult,
  NotificationItem,
  OverviewSummary,
  Paged,
  RemediationApproval,
  RemediationPlan,
  RuleId,
  Scan,
  ScanComparison,
  SettingsState,
} from '../types';

export class FinSightApiError extends Error {
  readonly code: string;
  readonly where: string;
  readonly recovery: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    code = 'API_ERROR',
    retryable = true,
    where = 'FinSight API',
    recovery = 'Retry the request or verify your active account scope.'
  ) {
    super(message);
    this.name = 'FinSightApiError';
    this.code = code;
    this.where = where;
    this.recovery = recovery;
    this.retryable = retryable;
  }
}

export interface FinSightApi {
  me(): Promise<AuthUser | null>;
  login(email: string, password: string, totpCode?: string): Promise<LoginResult>;
  loginWithGoogle?(credential: string): Promise<LoginResult>;
  getAuthConfig?(): Promise<{ google_enabled: boolean }>;
  register?(input: {
    fullName: string;
    email: string;
    password: string;
    role: string;
  }): Promise<LoginResult>;
  completeMfaLogin?(mfaToken: string, totpCode: string): Promise<LoginResult>;
  requestPasswordReset?(email: string): Promise<{ detail: string; devResetToken?: string | null }>;
  confirmPasswordReset?(token: string, password: string): Promise<{ detail: string }>;
  changePassword?(currentPassword: string, newPassword: string): Promise<LoginResult>;
  exportAccount?(): Promise<Record<string, unknown>>;
  deleteAccount?(password: string, confirmEmail?: string): Promise<{ detail: string }>;
  enrollMfa?(): Promise<{ secret: string; otpauthUrl: string; mfaEnabled: boolean }>;
  verifyMfa?(totpCode: string): Promise<{ mfaEnabled: boolean }>;
  disableMfa?(password: string, totpCode: string): Promise<{ mfaEnabled: boolean }>;
  logout?(): Promise<void>;
  listFindings(q: FindingQuery): Promise<Paged<Finding>>;
  getFindingsSummary?(q: Omit<FindingQuery, 'page' | 'pageSize' | 'sort'>): Promise<FindingsSummary>;
  getFinding(id: string): Promise<Finding | null>;
  updateFindingStatus(id: string, status: FindingStatus): Promise<Finding>;
  listScans(accountId?: string): Promise<Scan[]>;
  startScan(accountId?: string, regions?: string[]): Promise<Scan>;
  getScan(id: string): Promise<Scan | null>;
  compareScans(a: string, b: string): Promise<ScanComparison>;
  getCostSummary(
    range: '7d' | '30d' | '90d',
    accountId?: string,
    options?: { refresh?: boolean }
  ): Promise<CostSummary>;
  getCostChanges(
    range: '7d' | '30d' | '90d',
    accountId?: string,
    options?: { refresh?: boolean }
  ): Promise<CostChange[]>;
  getRemediationPlan(findingId: string): Promise<RemediationPlan | null>;
  listRemediationPlans(accountId?: string): Promise<RemediationPlan[]>;
  reviewPlan(findingId: string, decision: RemediationApproval): Promise<RemediationPlan>;
  listRules(): Promise<DetectionRuleConfig[]>;
  setRuleEnabled(id: RuleId, enabled: boolean): Promise<DetectionRuleConfig>;
  explainFinding(findingId: string): Promise<FindingExplanation>;

  // Workspace support methods
  getAccounts(): Promise<AwsAccount[]>;
  verifyAwsConnection(input?: AwsVerifyRequest): Promise<AwsConnectionVerificationResponse>;
  getOverview(accountId: string, region?: string): Promise<OverviewSummary>;
  getNotifications(): Promise<NotificationItem[]>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
  getSettings(): Promise<SettingsState>;
  updateSettings(patch: Partial<SettingsState>): Promise<SettingsState>;
  askAssistant(question: string, context: AssistantContext): Promise<AssistantAnswer>;
  setSimulatedErrorMode?(enabled: boolean): void;
  getSimulatedErrorMode?(): boolean;
  resetDemoData?(): Promise<void>;
}
