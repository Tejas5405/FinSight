import * as React from 'react';
import { Check, Copy, Loader2, Lock, Moon, RotateCcw, ShieldCheck, Sun } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useMeQuery,
  useRulesQuery,
  useSettingsQuery,
  useToggleRuleMutation,
  useUpdateSettingsMutation,
  useVerifyAwsConnectionMutation,
} from '../hooks/useFinSightQueries';
import { useTheme } from '../hooks/useTheme';
import { finSightApi, isMockApiMode } from '../api';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/input';
import { Switch } from '../components/ui/controls';
import {
  ErrorStateCard,
  SeverityLabel,
} from '../components/shared/StatusIndicators';

function MfaSettingsCard({
  enabled,
  hasPassword,
  onChanged,
}: Readonly<{
  enabled: boolean;
  hasPassword: boolean;
  onChanged: () => void;
}>) {
  const [secret, setSecret] = React.useState<string | null>(null);
  const [otpauthUrl, setOtpauthUrl] = React.useState<string | null>(null);
  const [totpCode, setTotpCode] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const startEnroll = async () => {
    setError(null);
    setBusy(true);
    try {
      if (!finSightApi.enrollMfa) {
        throw new Error('MFA enrollment is available when connected to the FinSight API.');
      }
      const res = await finSightApi.enrollMfa();
      setSecret(res.secret);
      setOtpauthUrl(res.otpauthUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start MFA enrollment.');
    } finally {
      setBusy(false);
    }
  };

  const confirmEnroll = async () => {
    setError(null);
    setBusy(true);
    try {
      if (!finSightApi.verifyMfa) {
        throw new Error('MFA verification is available when connected to the FinSight API.');
      }
      await finSightApi.verifyMfa(totpCode);
      setSecret(null);
      setOtpauthUrl(null);
      setTotpCode('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify authenticator code.');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setError(null);
    setBusy(true);
    try {
      if (!finSightApi.disableMfa) {
        throw new Error('MFA disable is available when connected to the FinSight API.');
      }
      await finSightApi.disableMfa(password, totpCode);
      setPassword('');
      setTotpCode('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to disable MFA.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-fs-border-subtle pt-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-medium text-fs-ink">Multi-Factor Auth (MFA)</p>
          <p className="text-[11px] text-fs-ink-muted">
            {isMockApiMode
              ? 'Demo mode uses single-factor in-memory sessions'
              : 'TOTP authenticator app as a second login step'}
          </p>
        </div>
        <span
          className={`font-mono text-[11px] whitespace-nowrap ${
            enabled ? 'text-fs-teal-deep dark:text-fs-teal' : 'text-fs-warning'
          }`}
          data-testid="mfa-status-label"
        >
          {enabled ? 'ENFORCED' : 'NOT ENFORCED'}
        </span>
      </div>
      {error && (
        <p role="alert" className="text-[11px] text-fs-critical">
          {error}
        </p>
      )}
      {!isMockApiMode && !enabled && !secret && (
        <Button type="button" variant="outline" size="sm" className="h-8 text-[11px]" disabled={busy} onClick={startEnroll}>
          Enable MFA
        </Button>
      )}
      {!isMockApiMode && secret && (
        <div className="space-y-2">
          <p className="font-mono text-[11px] break-all text-fs-ink-muted">Secret: {secret}</p>
          {otpauthUrl && <p className="font-mono text-[11px] break-all text-fs-ink-muted">{otpauthUrl}</p>}
          <input
            aria-label="Authenticator code"
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value)}
            className="h-8 w-full rounded-md border border-fs-border bg-fs-surface px-2 text-xs"
            placeholder="6-digit code"
          />
          <Button type="button" size="sm" className="h-8 text-[11px]" disabled={busy} onClick={confirmEnroll}>
            Verify and enable
          </Button>
        </div>
      )}
      {!isMockApiMode && enabled && (
        <div className="space-y-2">
          {hasPassword ? (
          <input
            aria-label="Current password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-8 w-full rounded-md border border-fs-border bg-fs-surface px-2 text-xs"
            placeholder="Current password"
          />
          ) : (
            <p className="text-[11px] text-fs-ink-muted">
              This Google-only account has no password. Confirm with the authenticator code.
            </p>
          )}
          <input
            aria-label="Authenticator code to disable MFA"
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value)}
            className="h-8 w-full rounded-md border border-fs-border bg-fs-surface px-2 text-xs"
            placeholder="6-digit code"
          />
          <Button type="button" variant="outline" size="sm" className="h-8 text-[11px]" disabled={busy} onClick={disable}>
            Disable MFA
          </Button>
        </div>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { data: me, isLoading: meLoading } = useMeQuery();
  const { data: settings, isLoading, isError, error, refetch } = useSettingsQuery();
  const { data: rules = [], refetch: refetchRules } = useRulesQuery();
  const updateSettings = useUpdateSettingsMutation();
  const toggleRule = useToggleRuleMutation();
  const verifyAws = useVerifyAwsConnectionMutation();
  const { theme, setTheme } = useTheme();

  const queryClient = useQueryClient();
  const [copiedPolicy, setCopiedPolicy] = React.useState(false);
  const [copyPolicyError, setCopyPolicyError] = React.useState<string | null>(null);
  const [probeServices, setProbeServices] = React.useState(true);
  const [includeCostExplorer, setIncludeCostExplorer] = React.useState(false);
  const [simErrors, setSimErrors] = React.useState(
    finSightApi.getSimulatedErrorMode?.() ?? false
  );
  const [resettingDemo, setResettingDemo] = React.useState(false);
  const [demoResetDone, setDemoResetDone] = React.useState(false);

  const handleResetDemo = async () => {
    if (!finSightApi.resetDemoData) return;
    setResettingDemo(true);
    setDemoResetDone(false);
    try {
      await finSightApi.resetDemoData();
      setSimErrors(false);
      await queryClient.invalidateQueries();
      setDemoResetDone(true);
      window.setTimeout(() => setDemoResetDone(false), 3000);
    } finally {
      setResettingDemo(false);
    }
  };

  if (isLoading || meLoading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-56 w-full rounded-none" />
        <Skeleton className="h-72 w-full rounded-none" />
      </div>
    );
  }

  if (isError || !settings) {
    return (
      <ErrorStateCard
        error={error}
        title="Unable to load settings"
        onRetry={() => {
          finSightApi.setSimulatedErrorMode?.(false);
          setSimErrors(false);
          refetch();
          refetchRules();
        }}
      />
    );
  }

  const copyIamPolicy = async () => {
    setCopyPolicyError(null);
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      setCopyPolicyError('Clipboard API unavailable in this browser. Copy manually from the box.');
      return;
    }
    try {
      await navigator.clipboard.writeText(settings.awsIntegration.readOnlyPolicyPreview);
      setCopiedPolicy(true);
      window.setTimeout(() => setCopiedPolicy(false), 1800);
    } catch {
      setCopiedPolicy(false);
      setCopyPolicyError('Unable to copy automatically. Select and copy the IAM policy manually.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between border-b border-fs-border pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fs-ink">
            Settings
          </h1>
          <p className="mt-1 text-xs text-fs-ink-muted">
            Profile session, theme preference, read-only AWS IAM blueprint, and detection rules
          </p>
        </div>
      </div>

      {/* AWS Integration Instructions (Read-Only Demo — No Fake Connection Flow) */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>AWS Read-Only Integration Instructions</CardTitle>
            <CardDescription>
              STS AssumeRole architecture and least-privilege IAM policy reference
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-5 text-xs">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              <div className="rounded-none border border-fs-border-subtle bg-fs-surface-subtle/60 p-3.5 text-fs-ink">
                <p className="font-semibold">
                  Status:{' '}
                  {isMockApiMode
                    ? 'Demo account — live AWS connection not configured.'
                    : settings.awsIntegration.connectionStatus}
                </p>
                <p className="mt-1 text-fs-ink-muted leading-relaxed">
                  {isMockApiMode
                    ? 'FinSight is operating on an illustrative demo dataset. No AWS credentials, IAM roles, or STS sessions are connected or stored in this workspace.'
                    : 'FinSight backend executes read-only STS AssumeRole discovery using server-side credentials. No AWS keys are stored in PostgreSQL or accepted from the browser.'}
                </p>
              </div>

              <div className="space-y-2 text-fs-ink-muted leading-relaxed">
                <p className="font-semibold text-fs-ink">
                  Read-Only Deployment Prerequisites
                </p>
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Deploy the FinSight backend API in your AWS environment with IAM Role{' '}
                    <code className="font-mono text-fs-ink">sts:AssumeRole</code> trust.
                  </li>
                  <li>
                    Enforce an <code className="font-mono text-fs-ink">sts:ExternalId</code> condition on the trust relationship.
                  </li>
                  <li>
                    Attach only the read-only permissions shown in the IAM policy example (<code className="font-mono">sts:GetCallerIdentity</code>, <code className="font-mono">Describe*</code>, <code className="font-mono">cloudwatch:GetMetricStatistics</code>, <code className="font-mono">ce:GetCostAndUsage</code>, <code className="font-mono">pricing:GetProducts</code>).
                  </li>
                  <li>
                    Never grant EC2, EBS, RDS, or IAM write permissions—FinSight only inspects telemetry and Cost Explorer billing records.
                  </li>
                </ol>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-fs-ink">
                  Read-Only IAM Policy Example
                </span>
                <Button variant="outline" size="sm" className="h-8 px-2.5 text-[11px]" onClick={copyIamPolicy}>
                  {copiedPolicy ? (
                    <>
                      <Check className="h-3 w-3 text-fs-teal-deep dark:text-fs-teal" />
                      <span>Copied Policy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy Policy</span>
                    </>
                  )}
                </Button>
              </div>
              {copyPolicyError && (
                <p role="alert" className="text-[11px] text-fs-critical">
                  {copyPolicyError}
                </p>
              )}
              <pre className="max-h-64 overflow-auto rounded-none border border-fs-border bg-fs-surface-subtle/75 p-3 font-mono text-[11px] leading-relaxed text-fs-ink">
                {settings.awsIntegration.readOnlyPolicyPreview}
              </pre>
            </div>
          </div>

          {/* Read-Only STS Connection Verification Panel */}
          <div
            className="border-t border-fs-border-subtle pt-4 space-y-3"
            data-testid="aws-verify-panel"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-fs-ink">
                  Verify AWS Read-Only Connection (STS AssumeRole)
                </p>
                <p className="mt-0.5 text-[11px] text-fs-ink-muted">
                  Checks server-side role configuration and temporary credentials only.
                  Verification does not start or replace a completed AWS scan.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-3 text-xs shrink-0"
                disabled={verifyAws.isPending}
                onClick={() =>
                  verifyAws.mutate({
                    probeServices,
                    includeCostExplorer,
                  })
                }
                data-testid="aws-verify-button"
              >
                {verifyAws.isPending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Verify Connection</span>
                  </>
                )}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-fs-ink-muted">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={probeServices}
                  onChange={(e) => setProbeServices(e.target.checked)}
                  className="h-3.5 w-3.5 rounded-none border-fs-border accent-fs-teal-deep dark:accent-fs-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt"
                />
                <span>Probe EC2 / RDS / Pricing read permissions</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCostExplorer}
                  onChange={(e) => setIncludeCostExplorer(e.target.checked)}
                  className="h-3.5 w-3.5 rounded-none border-fs-border accent-fs-teal-deep dark:accent-fs-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt"
                />
                <span>Probe Cost Explorer (optional, API request cost may apply)</span>
              </label>
            </div>

            {verifyAws.isError && (
              <div
                role="alert"
                className="rounded-none border border-fs-critical/30 bg-fs-critical-soft px-3.5 py-2.5 text-[11px] text-fs-critical"
              >
                {verifyAws.error instanceof Error
                  ? verifyAws.error.message
                  : 'Unable to run AWS connection verification.'}
              </div>
            )}

            {verifyAws.data && (
              <div
                className={`rounded-none border px-3.5 py-3 space-y-2.5 text-[11px] ${
                  verifyAws.data.status === 'verified'
                    ? 'border-fs-teal/35 bg-fs-teal-soft/45'
                    : verifyAws.data.status === 'degraded'
                    ? 'border-fs-warning/35 bg-fs-warning-soft/50'
                    : verifyAws.data.status === 'failed'
                    ? 'border-fs-critical/35 bg-fs-critical-soft/50'
                    : 'border-fs-border bg-fs-surface-subtle/60'
                }`}
                data-testid="aws-verify-result"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold uppercase tracking-wide text-fs-ink">
                    Status: {verifyAws.data.status}
                    {verifyAws.data.errorCode ? ` (${verifyAws.data.errorCode})` : ''}
                  </span>
                  <span className="font-mono text-fs-ink-muted">
                    Account: {verifyAws.data.accountIdMasked ?? 'Not verified'} · Primary:{' '}
                    {verifyAws.data.primaryRegion}
                  </span>
                </div>
                <p className="text-fs-ink leading-relaxed">{verifyAws.data.summary}</p>
                {verifyAws.data.checks.length > 0 && (
                  <ul className="divide-y divide-fs-border-subtle border-t border-fs-border-subtle pt-1">
                    {verifyAws.data.checks.map((chk) => (
                      <li
                        key={chk.name}
                        className="flex flex-col gap-0.5 py-1.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <span className="font-mono text-fs-ink">{chk.name}</span>
                        <span className="flex items-center gap-2 text-fs-ink-muted">
                          <span>{chk.detail}</span>
                          <span
                            className={`font-mono uppercase font-medium ${
                              chk.status === 'passed'
                                ? 'text-fs-teal-deep dark:text-fs-teal'
                                : chk.status === 'failed'
                                ? 'text-fs-critical'
                                : chk.status === 'warning'
                                ? 'text-fs-warning'
                                : 'text-fs-ink-muted'
                            }`}
                          >
                            {chk.status}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Profile (via me()), Theme, Notifications, Security */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle>Profile Information</CardTitle>
            <CardDescription>Active session identity loaded via me()</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3 text-xs">
              <div>
                <dt className="text-[11px] text-fs-ink-muted">Full Name</dt>
                <dd className="mt-0.5 font-semibold text-fs-ink">
                  {me?.fullName ?? settings.profile.fullName}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-fs-ink-muted">Email</dt>
                <dd className="mt-0.5 font-mono text-fs-ink break-all">
                  {me?.email ?? settings.profile.email}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-fs-ink-muted">Role</dt>
                <dd className="mt-0.5 text-fs-ink">
                  {me?.role ?? settings.profile.role}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-fs-border-subtle pt-3">
                <div>
                  <dt className="text-[11px] text-fs-ink-muted">Session Mode</dt>
                  <dd className="mt-0.5 font-mono uppercase text-fs-teal-deep dark:text-fs-teal">
                    {me?.mode ?? 'demo'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-fs-ink-muted">Timezone</dt>
                  <dd className="mt-0.5 text-fs-ink-muted">
                    {settings.profile.timezone}
                  </dd>
                </div>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Appearance & Theme</CardTitle>
            <CardDescription>Switch workstation canvas between Ivory &amp; Cobalt (Light) and Midnight Blueprint (Dark)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`w-full flex items-center justify-between rounded-none border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt cursor-pointer ${
                theme === 'light'
                  ? 'border-fs-teal-deep bg-fs-teal-soft/60 dark:border-fs-teal'
                  : 'border-fs-border hover:bg-fs-surface-subtle/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Sun className="h-4 w-4 text-fs-warning" />
                <div>
                  <p className="font-semibold text-fs-ink">Ivory &amp; Cobalt (Light)</p>
                  <p className="text-[11px] text-fs-ink-muted font-mono">#F4F2E8 ivory canvas &amp; #0755B5 cobalt</p>
                </div>
              </div>
              {theme === 'light' && (
                <span className="font-mono text-[11px] font-semibold text-fs-teal-deep">Active</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`w-full flex items-center justify-between rounded-none border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt cursor-pointer ${
                theme === 'dark'
                  ? 'border-fs-teal bg-fs-teal-soft/60'
                  : 'border-fs-border hover:bg-fs-surface-subtle/60'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Moon className="h-4 w-4 text-fs-teal-deep dark:text-fs-teal" />
                <div>
                  <p className="font-semibold text-fs-ink">Midnight Blueprint (Dark)</p>
                  <p className="text-[11px] text-fs-ink-muted font-mono">#061529 blueprint navy &amp; luminous cobalt</p>
                </div>
              </div>
              {theme === 'dark' && (
                <span className="font-mono text-[11px] font-semibold text-fs-teal">Active</span>
              )}
            </button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Notification Preferences</CardTitle>
            <CardDescription>
              {isMockApiMode
                ? 'Demo preferences stored in browser memory; no email or Slack delivery is configured'
                : 'Persisted on the server via PATCH /api/settings; no email or Slack delivery is configured'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-fs-ink">Critical Findings Alert</p>
                <p className="text-[11px] text-fs-ink-muted">Notify when waste exceeds $200/mo</p>
              </div>
              <Switch
                aria-label="Toggle critical findings alert"
                checked={settings.notifications.criticalFindingsAlert}
                onCheckedChange={(checked) =>
                  updateSettings.mutate({
                    notifications: { ...settings.notifications, criticalFindingsAlert: checked },
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-fs-border-subtle pt-3">
              <div>
                <p className="font-medium text-fs-ink">Weekly Savings Digest</p>
                <p className="text-[11px] text-fs-ink-muted">Summary of open & resolved findings</p>
              </div>
              <Switch
                aria-label="Toggle weekly savings digest"
                checked={settings.notifications.weeklySavingsDigest}
                onCheckedChange={(checked) =>
                  updateSettings.mutate({
                    notifications: { ...settings.notifications, weeklySavingsDigest: checked },
                  })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-fs-border-subtle pt-3">
              <div>
                <p className="font-medium text-fs-ink">Scan Completion Alert</p>
                <p className="text-[11px] text-fs-ink-muted">Notify when scans complete</p>
              </div>
              <Switch
                aria-label="Toggle scan completion alert"
                checked={settings.notifications.scanCompletionAlert}
                onCheckedChange={(checked) =>
                  updateSettings.mutate({
                    notifications: { ...settings.notifications, scanCompletionAlert: checked },
                  })
                }
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Security & Guardrails</CardTitle>
            <CardDescription>Read-only lock & error simulation controls</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-fs-teal-deep dark:text-fs-teal" />
                <div>
                  <p className="font-medium text-fs-ink">Read-Only Lock</p>
                  <p className="text-[11px] text-fs-ink-muted">Never mutates AWS</p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-fs-teal-deep dark:text-fs-teal">LOCKED</span>
            </div>

            <MfaSettingsCard
              enabled={settings.security.mfaEnforced}
              hasPassword={me?.hasPassword !== false}
              onChanged={() => {
                void refetch();
              }}
            />

            <div className="flex items-center justify-between gap-3 border-t border-fs-border-subtle pt-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-fs-teal-deep dark:text-fs-teal" />
                <div>
                  <p className="font-medium text-fs-ink">Approval Required</p>
                  <p className="text-[11px] text-fs-ink-muted">
                    {isMockApiMode ? 'Demo preference' : 'Saved to your account'} · Audit:{' '}
                    {settings.security.auditRetentionDays}d
                  </p>
                </div>
              </div>
              <Switch
                aria-label="Toggle require approval before complete"
                checked={settings.preferences.requireApprovalBeforeComplete}
                onCheckedChange={(checked) =>
                  updateSettings.mutate({
                    preferences: { ...settings.preferences, requireApprovalBeforeComplete: checked },
                  })
                }
              />
            </div>

            {isMockApiMode && (
              <>
                <div className="flex items-center justify-between gap-3 border-t border-fs-border-subtle pt-3">
                  <div>
                    <p className="font-medium text-fs-ink">Simulate API Error</p>
                    <p className="text-[11px] text-fs-ink-muted">Test error & retry UX</p>
                  </div>
                  <Switch
                    aria-label="Simulate API error state"
                    checked={simErrors}
                    onCheckedChange={(checked) => {
                      setSimErrors(checked);
                      finSightApi.setSimulatedErrorMode?.(checked);
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-fs-border-subtle pt-3">
                  <div>
                    <p className="font-medium text-fs-ink">Reset Demo Dataset</p>
                    <p className="text-[11px] text-fs-ink-muted">
                      Restore baseline findings, scans, rules & tour state
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-[11px] shrink-0"
                    disabled={resettingDemo}
                    onClick={handleResetDemo}
                    data-testid="settings-reset-demo-button"
                  >
                    <RotateCcw
                      className={`h-3 w-3 ${resettingDemo ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{demoResetDone ? 'Restored' : 'Reset Data'}</span>
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Deterministic Detection Rules Configuration */}
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Deterministic Detection Rules</CardTitle>
          <CardDescription>
            {isMockApiMode
              ? 'Simulated detection rules stored in browser memory (demo mode)'
              : 'Persisted on server via PATCH /api/rules/{id} — enable or disable FinOps audit rules and inspect thresholds'}
          </CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-fs-border bg-fs-surface-subtle/65 text-[11px] font-semibold text-fs-ink-muted">
                <th className="px-4 py-3">Rule</th>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Description & Formula</th>
                <th className="px-4 py-3">Detection Threshold</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3 text-right">Enabled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-fs-border-subtle">
              {rules.map((rule) => (
                <tr key={rule.id} className="hover:bg-fs-surface-subtle/50">
                  <td className="px-4 py-3 font-mono font-semibold text-fs-ink whitespace-nowrap">
                    {rule.name}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-fs-ink">
                    {rule.awsService}
                  </td>
                  <td className="px-4 py-3 max-w-md">
                    <p className="text-fs-ink">{rule.description}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-fs-ink-muted">
                      Formula: {rule.formulaDescription}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-fs-ink-muted">
                    {rule.thresholdLabel}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <SeverityLabel severity={rule.defaultSeverity} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Switch
                      aria-label={`Toggle rule ${rule.name}`}
                      checked={rule.enabled}
                      onCheckedChange={(checked) =>
                        toggleRule.mutate({ ruleId: rule.id, enabled: checked })
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {!isMockApiMode && (
        <Card>
          <CardHeader>
            <CardTitle>Account data</CardTitle>
            <CardDescription>
              Export a JSON copy of your FinSight records, change your password, or delete the account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <AccountSelfService />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function AccountSelfService() {
  const { data: me } = useMeQuery();
  const hasPassword = me?.hasPassword !== false;
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [deletePassword, setDeletePassword] = React.useState('');
  const [confirmEmail, setConfirmEmail] = React.useState('');
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-fs-critical">{error}</p>}
      {message && <p className="text-fs-ink">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            setError(null);
            try {
              const payload = await finSightApi.exportAccount?.();
              const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = 'finsight-account-export.json';
              link.click();
              URL.revokeObjectURL(url);
              setMessage('Export downloaded.');
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Export failed.');
            }
          }}
        >
          Export my data
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {hasPassword ? (
        <input
          aria-label="Current password"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          className="h-8 rounded-md border border-fs-border bg-fs-surface px-2"
          placeholder="Current password"
        />
        ) : (
          <p className="text-fs-ink-muted sm:col-span-2">
            This Google-only account has no password yet. Set one below to enable password login.
          </p>
        )}
        <input
          aria-label="New password"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="h-8 rounded-md border border-fs-border bg-fs-surface px-2"
          placeholder="New password"
        />
      </div>
      <Button
        type="button"
        size="sm"
        onClick={async () => {
          setError(null);
          try {
            await finSightApi.changePassword?.(currentPassword, newPassword);
            setMessage('Password updated. Other sessions were signed out.');
            setCurrentPassword('');
            setNewPassword('');
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Password change failed.');
          }
        }}
      >
        {hasPassword ? 'Change password' : 'Set a password'}
      </Button>
      <div className="space-y-2 border-t border-fs-border-subtle pt-3">
        {hasPassword ? (
        <input
          aria-label="Password to delete account"
          type="password"
          value={deletePassword}
          onChange={(e) => setDeletePassword(e.target.value)}
          className="h-8 w-full rounded-md border border-fs-border bg-fs-surface px-2"
          placeholder="Password to confirm deletion"
        />
        ) : (
        <input
          aria-label="Email to delete account"
          type="email"
          value={confirmEmail}
          onChange={(e) => setConfirmEmail(e.target.value)}
          className="h-8 w-full rounded-md border border-fs-border bg-fs-surface px-2"
          placeholder="Type your email to confirm deletion"
        />
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            setError(null);
            try {
              await finSightApi.deleteAccount?.(deletePassword, hasPassword ? undefined : confirmEmail);
              window.location.assign('/');
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Account deletion failed.');
            }
          }}
        >
          Delete my account
        </Button>
      </div>
    </div>
  );
}
