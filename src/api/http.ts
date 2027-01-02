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
  UserSettingsPrefs,
} from '../types';
import { FinSightApiError, type FinSightApi } from './client';
import { READ_ONLY_IAM_POLICY } from '../lib/iamPolicy';

interface BackendErrorPayload {
  detail?: string;
  code?: string;
  where?: string;
  retryable?: boolean;
}

export interface HttpClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export function resolveApiBaseUrl(override?: string): string {
  const raw =
    override ??
    ((typeof import.meta !== 'undefined' &&
      (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL) ||
      (typeof import.meta !== 'undefined' &&
        (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_FINSIGHT_API_URL) ||
      '');
  return raw.trim().replace(/\/+$/, '');
}

function defaultRecoveryForStatus(status: number, path: string): string {
  if (status === 401) {
    return 'Sign in again with a valid account to refresh your HTTP-only session cookie.';
  }
  if (status === 403) {
    return 'Verify your account permissions or contact a FinSight workspace administrator.';
  }
  if (status === 404) {
    return `Verify the requested resource exists (${path}) or refresh your active scan.`;
  }
  if (status === 409) {
    return 'A scan is already running for this account. Wait for it to finish before starting another.';
  }
  if (status === 422 || status === 400) {
    return 'Check the submitted parameters and retry.';
  }
  if (status === 429) {
    return 'Rate limit reached. Wait a few seconds before retrying.';
  }
  if (status >= 500) {
    return 'Inspect backend API logs and upstream AWS/AI connectivity, then retry.';
  }
  return 'Retry the request or verify backend API connectivity.';
}

function assertRecord(value: unknown, label: string, path: string): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new FinSightApiError(
      `Invalid ${label} response payload from backend API.`,
      'INVALID_RESPONSE',
      true,
      path,
      'Verify backend API version matches frontend contract.'
    );
  }
}

function assertArray<T>(value: unknown, label: string, path: string): T[] {
  if (!Array.isArray(value)) {
    throw new FinSightApiError(
      `Expected an array for ${label} response.`,
      'INVALID_RESPONSE',
      true,
      path,
      'Verify backend API version matches frontend contract.'
    );
  }
  return value as T[];
}

export class HttpFinSightApi implements FinSightApi {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly readNotifications = new Set<string>();

  constructor(options: HttpClientOptions = {}) {
    this.baseUrl = resolveApiBaseUrl(options.baseUrl);
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchFn =
      options.fetchFn ??
      ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  }

  private buildUrl(path: string, query?: Record<string, string | number | boolean | undefined | null>): string {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const urlPath = `${this.baseUrl}${cleanPath}`;
    if (!query) return urlPath;

    const params = new URLSearchParams();
    for (const [key, val] of Object.entries(query)) {
      if (val === undefined || val === null || val === '') continue;
      params.set(key, String(val));
    }
    const qs = params.toString();
    return qs ? `${urlPath}?${qs}` : urlPath;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    options: {
      query?: Record<string, string | number | boolean | undefined | null>;
      body?: unknown;
      timeoutMs?: number;
      allowNotFound?: boolean;
    } = {}
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = options.timeoutMs ?? this.timeoutMs;
    const timer = globalThis.setTimeout(() => controller.abort(), timeout);
    const url = this.buildUrl(path, options.query);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const response = await this.fetchFn(url, {
        method,
        headers,
        credentials: 'include',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      if (options.allowNotFound && response.status === 404) {
        return null as T;
      }

      if (response.status === 204) {
        return undefined as T;
      }

      const contentType = response.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');

      if (!response.ok) {
        let parsedErr: BackendErrorPayload | null = null;
        if (isJson) {
          parsedErr = (await response.json().catch(() => null)) as BackendErrorPayload | null;
        }
        const message =
          parsedErr?.detail ||
          `Request failed with HTTP ${response.status} ${response.statusText || ''}`.trim();
        const code = parsedErr?.code || `HTTP_${response.status}`;
        const where = parsedErr?.where || path;
        const retryable =
          typeof parsedErr?.retryable === 'boolean'
            ? parsedErr.retryable
            : response.status >= 500 || response.status === 429;
        throw new FinSightApiError(
          message,
          code,
          retryable,
          where,
          defaultRecoveryForStatus(response.status, path)
        );
      }

      if (!isJson) {
        throw new FinSightApiError(
          'Unexpected non-JSON response received from FinSight API.',
          'INVALID_CONTENT_TYPE',
          true,
          path,
          'Verify the API base URL and backend reverse proxy configuration.'
        );
      }

      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof FinSightApiError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new FinSightApiError(
          `Request to ${path} timed out after ${Math.round(timeout / 1000)}s.`,
          'REQUEST_TIMEOUT',
          true,
          path,
          'If hosted on a free-tier service, the backend may be waking from sleep. Wait 30–60 seconds and retry.'
        );
      }
      throw new FinSightApiError(
        err instanceof Error ? err.message : 'Unable to reach FinSight backend API.',
        'NETWORK_ERROR',
        true,
        path,
        'Ensure the FinSight FastAPI server is awake and running, and confirm CORS/proxy settings allow this origin.'
      );
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  async me(): Promise<AuthUser | null> {
    try {
      const data = await this.request<AuthUser>('GET', '/api/me');
      assertRecord(data, 'AuthUser', '/api/me');
      return data;
    } catch (err) {
      if (err instanceof FinSightApiError && (err.code === 'UNAUTHORIZED' || err.code === 'HTTP_401')) {
        return null;
      }
      throw err;
    }
  }

  async getAuthConfig(): Promise<{ google_enabled: boolean }> {
    const data = await this.request<{ google_enabled: boolean }>('GET', '/api/auth/config');
    assertRecord(data, 'AuthConfig', '/api/auth/config');
    return { google_enabled: data.google_enabled === true };
  }

  async loginWithGoogle(credential: string): Promise<LoginResult> {
    const data = await this.request<LoginResult>('POST', '/api/auth/google', {
      body: { credential },
    });
    assertRecord(data, 'LoginResponse', '/api/auth/google');
    if (!data.mfaRequired) {
      assertRecord(data.user, 'AuthUser', '/api/auth/google');
    }
    return data;
  }

  async login(email: string, password: string, totpCode?: string): Promise<LoginResult> {
    const data = await this.request<LoginResult>('POST', '/api/auth/login', {
      body: { email, password, ...(totpCode ? { totpCode } : {}) },
    });
    assertRecord(data, 'LoginResponse', '/api/auth/login');
    if (!data.mfaRequired) {
      assertRecord(data.user, 'AuthUser', '/api/auth/login');
    }
    return data;
  }

  async register(input: {
    fullName: string;
    email: string;
    password: string;
    role: string;
  }): Promise<LoginResult> {
    const data = await this.request<LoginResult>('POST', '/api/auth/register', {
      body: input,
    });
    assertRecord(data, 'LoginResponse', '/api/auth/register');
    if (data.user) {
      assertRecord(data.user, 'AuthUser', '/api/auth/register');
    }
    return data;
  }

  async completeMfaLogin(mfaToken: string, totpCode: string): Promise<LoginResult> {
    const data = await this.request<LoginResult>('POST', '/api/auth/mfa/login', {
      body: { mfaToken, totpCode },
    });
    assertRecord(data, 'LoginResponse', '/api/auth/mfa/login');
    assertRecord(data.user, 'AuthUser', '/api/auth/mfa/login');
    return data;
  }

  async requestPasswordReset(email: string): Promise<{ detail: string; devResetToken?: string | null }> {
    const data = await this.request<{ detail: string; devResetToken?: string | null }>(
      'POST',
      '/api/auth/password-reset/request',
      { body: { email } }
    );
    assertRecord(data, 'PasswordResetRequest', '/api/auth/password-reset/request');
    return data;
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<LoginResult> {
    const data = await this.request<LoginResult>('POST', '/api/auth/password/change', {
      body: { currentPassword, newPassword },
    });
    assertRecord(data, 'LoginResponse', '/api/auth/password/change');
    return data;
  }

  async exportAccount(): Promise<Record<string, unknown>> {
    const data = await this.request<Record<string, unknown>>('GET', '/api/account/export');
    assertRecord(data, 'AccountExport', '/api/account/export');
    return data;
  }

  async deleteAccount(password: string, confirmEmail?: string): Promise<{ detail: string }> {
    const data = await this.request<{ detail: string }>('POST', '/api/account/delete', {
      body: confirmEmail ? { password, confirmEmail } : { password },
    });
    assertRecord(data, 'AccountDelete', '/api/account/delete');
    return data;
  }

  async confirmPasswordReset(token: string, password: string): Promise<{ detail: string }> {
    const data = await this.request<{ detail: string }>('POST', '/api/auth/password-reset/confirm', {
      body: { token, password },
    });
    assertRecord(data, 'PasswordResetConfirm', '/api/auth/password-reset/confirm');
    return data;
  }

  async enrollMfa(): Promise<{ secret: string; otpauthUrl: string; mfaEnabled: boolean }> {
    const data = await this.request<{ secret: string; otpauthUrl: string; mfaEnabled: boolean }>(
      'POST',
      '/api/auth/mfa/enroll'
    );
    assertRecord(data, 'MfaEnrollResponse', '/api/auth/mfa/enroll');
    return data;
  }

  async verifyMfa(totpCode: string): Promise<{ mfaEnabled: boolean }> {
    const data = await this.request<{ mfaEnabled: boolean }>('POST', '/api/auth/mfa/verify', {
      body: { totpCode },
    });
    assertRecord(data, 'MfaStatusResponse', '/api/auth/mfa/verify');
    return data;
  }

  async disableMfa(password: string, totpCode: string): Promise<{ mfaEnabled: boolean }> {
    const data = await this.request<{ mfaEnabled: boolean }>('POST', '/api/auth/mfa/disable', {
      body: { password, totpCode },
    });
    assertRecord(data, 'MfaStatusResponse', '/api/auth/mfa/disable');
    return data;
  }

  async logout(): Promise<void> {
    await this.request<void>('POST', '/api/auth/logout');
  }

  async listFindings(q: FindingQuery): Promise<Paged<Finding>> {
    const data = await this.request<Paged<Finding>>('GET', '/api/findings', {
      query: {
        accountId: q.accountId,
        search: q.search?.trim() || undefined,
        severity: q.severity && q.severity !== 'all' ? q.severity : undefined,
        status: q.status && q.status !== 'all' ? q.status : undefined,
        service: q.service && q.service !== 'all' ? q.service : undefined,
        region: q.region && q.region !== 'all' ? q.region : undefined,
        ruleId: q.ruleId && q.ruleId !== 'all' ? q.ruleId : undefined,
        sortField: q.sort?.field ?? 'savings',
        sortDir: q.sort?.dir ?? 'desc',
        page: q.page,
        pageSize: q.pageSize,
      },
    });
    assertRecord(data, 'Paged<Finding>', '/api/findings');
    assertArray<Finding>(data.items, 'findings items', '/api/findings');
    return data;
  }

  async getFindingsSummary(
    q: Omit<FindingQuery, 'page' | 'pageSize' | 'sort'>
  ): Promise<FindingsSummary> {
    const data = await this.request<FindingsSummary>('GET', '/api/findings/summary', {
      query: {
        accountId: q.accountId,
        search: q.search?.trim() || undefined,
        severity: q.severity && q.severity !== 'all' ? q.severity : undefined,
        status: q.status && q.status !== 'all' ? q.status : undefined,
        service: q.service && q.service !== 'all' ? q.service : undefined,
        region: q.region && q.region !== 'all' ? q.region : undefined,
        ruleId: q.ruleId && q.ruleId !== 'all' ? q.ruleId : undefined,
      },
    });
    assertRecord(data, 'FindingsSummary', '/api/findings/summary');
    return data;
  }

  async getFinding(id: string): Promise<Finding | null> {
    const data = await this.request<Finding | null>(
      'GET',
      `/api/findings/${encodeURIComponent(id)}`,
      { allowNotFound: true }
    );
    if (data !== null) {
      assertRecord(data, 'Finding', `/api/findings/${id}`);
    }
    return data;
  }

  async updateFindingStatus(id: string, status: FindingStatus): Promise<Finding> {
    const data = await this.request<Finding>(
      'PATCH',
      `/api/findings/${encodeURIComponent(id)}/status`,
      { body: { status } }
    );
    assertRecord(data, 'Finding', `/api/findings/${id}/status`);
    return data;
  }

  async listScans(accountId?: string): Promise<Scan[]> {
    const data = await this.request<Scan[]>('GET', '/api/scans', {
      query: { accountId },
    });
    return assertArray<Scan>(data, 'Scan[]', '/api/scans');
  }

  async startScan(accountId?: string, regions?: string[]): Promise<Scan> {
    const body: { accountId: string | null; regions?: string[] } = {
      accountId: accountId || null,
    };
    if (regions && regions.length > 0) {
      body.regions = regions;
    }
    const data = await this.request<Scan>('POST', '/api/scans', {
      body,
    });
    assertRecord(data, 'Scan', '/api/scans');
    return data;
  }

  async verifyAwsConnection(
    input: AwsVerifyRequest = {}
  ): Promise<AwsConnectionVerificationResponse> {
    const data = await this.request<AwsConnectionVerificationResponse>(
      'POST',
      '/api/aws/verify',
      { body: input }
    );
    assertRecord(data, 'AwsConnectionVerificationResponse', '/api/aws/verify');
    return data;
  }

  async getScan(id: string): Promise<Scan | null> {
    const data = await this.request<Scan | null>(
      'GET',
      `/api/scans/${encodeURIComponent(id)}`,
      { allowNotFound: true }
    );
    if (data !== null) {
      assertRecord(data, 'Scan', `/api/scans/${id}`);
    }
    return data;
  }

  async compareScans(a: string, b: string): Promise<ScanComparison> {
    const data = await this.request<ScanComparison>('GET', '/api/scans/compare', {
      query: { a, b },
    });
    assertRecord(data, 'ScanComparison', '/api/scans/compare');
    return data;
  }

  async getCostSummary(
    range: '7d' | '30d' | '90d',
    accountId?: string,
    options?: { refresh?: boolean }
  ): Promise<CostSummary> {
    const data = await this.request<CostSummary>('GET', '/api/costs', {
      query: { range, accountId, refresh: options?.refresh ? true : undefined },
      timeoutMs: Math.max(this.timeoutMs, 30_000),
    });
    assertRecord(data, 'CostSummary', '/api/costs');
    assertArray(data.byService, 'byService', '/api/costs');
    assertArray(data.daily, 'daily', '/api/costs');
    return data;
  }

  async getCostChanges(
    range: '7d' | '30d' | '90d',
    accountId?: string,
    options?: { refresh?: boolean }
  ): Promise<CostChange[]> {
    const data = await this.request<CostChange[]>('GET', '/api/costs/changes', {
      query: { range, accountId, refresh: options?.refresh ? true : undefined },
      timeoutMs: Math.max(this.timeoutMs, 30_000),
    });
    return assertArray<CostChange>(data, 'CostChange[]', '/api/costs/changes');
  }

  async getRemediationPlan(findingId: string): Promise<RemediationPlan | null> {
    const data = await this.request<RemediationPlan | null>(
      'GET',
      `/api/remediation/${encodeURIComponent(findingId)}`,
      { allowNotFound: true }
    );
    if (data !== null) {
      assertRecord(data, 'RemediationPlan', `/api/remediation/${findingId}`);
    }
    return data;
  }

  async listRemediationPlans(accountId?: string): Promise<RemediationPlan[]> {
    const data = await this.request<RemediationPlan[]>('GET', '/api/remediation', {
      query: { accountId },
    });
    return assertArray<RemediationPlan>(data, 'RemediationPlan[]', '/api/remediation');
  }

  async reviewPlan(findingId: string, decision: RemediationApproval): Promise<RemediationPlan> {
    const data = await this.request<RemediationPlan>(
      'PATCH',
      `/api/remediation/${encodeURIComponent(findingId)}/review`,
      { body: { decision } }
    );
    assertRecord(data, 'RemediationPlan', `/api/remediation/${findingId}/review`);
    return data;
  }

  async listRules(): Promise<DetectionRuleConfig[]> {
    const data = await this.request<DetectionRuleConfig[]>('GET', '/api/rules');
    return assertArray<DetectionRuleConfig>(data, 'DetectionRuleConfig[]', '/api/rules');
  }

  async setRuleEnabled(id: RuleId, enabled: boolean): Promise<DetectionRuleConfig> {
    const data = await this.request<DetectionRuleConfig>(
      'PATCH',
      `/api/rules/${encodeURIComponent(id)}`,
      { body: { enabled } }
    );
    assertRecord(data, 'DetectionRuleConfig', `/api/rules/${id}`);
    return data;
  }

  async explainFinding(findingId: string): Promise<FindingExplanation> {
    const data = await this.request<FindingExplanation>('POST', '/api/ai/explain', {
      body: { findingId },
      timeoutMs: Math.max(this.timeoutMs, 45_000),
    });
    assertRecord(data, 'FindingExplanation', '/api/ai/explain');
    return data;
  }

  async askAssistant(question: string, context: AssistantContext): Promise<AssistantAnswer> {
    const data = await this.request<AssistantAnswer>('POST', '/api/ai/assistant', {
      body: {
        question,
        context: {
          findingId: context.findingId ?? null,
          service: context.service ?? null,
          range: context.range ?? null,
        },
      },
      timeoutMs: Math.max(this.timeoutMs, 45_000),
    });
    assertRecord(data, 'AssistantAnswer', '/api/ai/assistant');
    return data;
  }

  async getAccounts(): Promise<AwsAccount[]> {
    const data = await this.request<AwsAccount[]>('GET', '/api/aws/accounts');
    return assertArray<AwsAccount>(data, 'AwsAccount[]', '/api/aws/accounts');
  }

  async getOverview(accountId: string, region?: string): Promise<OverviewSummary> {
    const data = await this.request<OverviewSummary>('GET', '/api/overview', {
      query: { accountId, region: region && region !== 'all' ? region : undefined },
    });
    assertRecord(data, 'OverviewSummary', '/api/overview');
    return data;
  }

  async getNotifications(): Promise<NotificationItem[]> {
    const accounts = await this.getAccounts();
    const targetAccountId = accounts[0]?.id ?? '';
    const overview = await this.getOverview(targetAccountId);
    const items: NotificationItem[] = [];

    for (const scan of overview.recentScans.slice(0, 2)) {
      const id = `notif-scan-${scan.id}`;
      items.push({
        id,
        title:
          scan.status === 'failed'
            ? `AWS scan failed (${scan.accountId})`
            : scan.status === 'running'
            ? `AWS scan in progress (${scan.accountId})`
            : `AWS scan completed (${scan.findingsCount} findings)`,
        description:
          scan.status === 'failed'
            ? scan.error || 'Inspect scan logs and IAM AssumeRole permissions.'
            : `${scan.resourcesScanned} resources inspected across ${scan.regions.join(', ') || 'configured regions'}.`,
        timestamp: scan.finishedAt ?? scan.startedAt,
        severity: scan.status === 'failed' ? 'critical' : 'info',
        read: this.readNotifications.has(id),
        linkTo: `/app/scans/${scan.id}`,
      });
    }

    for (const finding of overview.topOpportunities.slice(0, 3)) {
      const id = `notif-finding-${finding.id}`;
      items.push({
        id,
        title: `${finding.severity.toUpperCase()}: ${finding.resourceId}`,
        description: finding.title,
        timestamp: finding.detectedAt,
        severity: finding.severity,
        read: this.readNotifications.has(id),
        linkTo: `/app/findings/${finding.id}`,
      });
    }

    return items;
  }

  async markNotificationRead(id: string): Promise<void> {
    this.readNotifications.add(id);
  }

  async markAllNotificationsRead(): Promise<void> {
    const current = await this.getNotifications();
    current.forEach((n) => this.readNotifications.add(n.id));
  }

  async getSettings(): Promise<SettingsState> {
    const [me, accounts, prefs] = await Promise.all([
      this.me(),
      this.getAccounts().catch(() => []),
      this.request<UserSettingsPrefs>('GET', '/api/settings'),
    ]);
    assertRecord(prefs, 'UserSettings', '/api/settings');
    const primary = accounts[0];
    return {
      profile: {
        fullName: me?.fullName ?? 'Authenticated User',
        email: me?.email ?? '',
        role: me?.role ?? 'Cloud FinOps Engineer',
        timezone: prefs.timezone,
      },
      preferences: {
        defaultCurrency: 'USD',
        defaultRegionFilter: prefs.defaultRegionFilter,
        requireApprovalBeforeComplete: prefs.requireApprovalBeforeComplete,
        compactTables: prefs.compactTables,
      },
      notifications: {
        criticalFindingsAlert: prefs.criticalFindingsAlert,
        weeklySavingsDigest: prefs.weeklySavingsDigest,
        scanCompletionAlert: prefs.scanCompletionAlert,
        slackWebhookConfigured: false,
      },
      awsIntegration: {
        connectionStatus:
          primary?.name === 'aws-sandbox-role-configured'
            ? 'IAM Role Configured (Run Verify to Check STS)'
            : primary?.status === 'connected'
            ? 'Connected (Read-Only STS AssumeRole)'
            : 'Sandbox Role Unconfigured on Backend',
        roleArn: 'Configured server-side via AWS_ROLE_ARN',
        externalId: 'Configured server-side via AWS_EXTERNAL_ID',
        readOnlyPolicyPreview: READ_ONLY_IAM_POLICY,
      },
      security: {
        mfaEnforced: Boolean(prefs.mfaEnabled),
        sessionTimeoutMinutes: 60,
        readOnlyModeLocked: true,
        auditRetentionDays: 90,
      },
    };
  }

  async updateSettings(patch: Partial<SettingsState>): Promise<SettingsState> {
    const body: Record<string, string | boolean> = {};
    if (patch.profile?.timezone) {
      body.timezone = patch.profile.timezone;
    }
    if (patch.preferences) {
      if (typeof patch.preferences.defaultRegionFilter === 'string') {
        body.defaultRegionFilter = patch.preferences.defaultRegionFilter;
      }
      if (typeof patch.preferences.requireApprovalBeforeComplete === 'boolean') {
        body.requireApprovalBeforeComplete = patch.preferences.requireApprovalBeforeComplete;
      }
      if (typeof patch.preferences.compactTables === 'boolean') {
        body.compactTables = patch.preferences.compactTables;
      }
    }
    if (patch.notifications) {
      if (typeof patch.notifications.criticalFindingsAlert === 'boolean') {
        body.criticalFindingsAlert = patch.notifications.criticalFindingsAlert;
      }
      if (typeof patch.notifications.weeklySavingsDigest === 'boolean') {
        body.weeklySavingsDigest = patch.notifications.weeklySavingsDigest;
      }
      if (typeof patch.notifications.scanCompletionAlert === 'boolean') {
        body.scanCompletionAlert = patch.notifications.scanCompletionAlert;
      }
    }
    if (Object.keys(body).length > 0) {
      await this.request<UserSettingsPrefs>('PATCH', '/api/settings', { body });
    }
    return this.getSettings();
  }
}

export const httpFinSightApi = new HttpFinSightApi();
