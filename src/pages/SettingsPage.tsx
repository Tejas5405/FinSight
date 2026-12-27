import * as React from 'react';
import { Check, Copy, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import {
  useMeQuery,
  useRulesQuery,
  useSettingsQuery,
  useToggleRuleMutation,
  useUpdateSettingsMutation,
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

export function SettingsPage() {
  const { data: me, isLoading: meLoading } = useMeQuery();
  const { data: settings, isLoading, isError, error, refetch } = useSettingsQuery();
  const { data: rules = [], refetch: refetchRules } = useRulesQuery();
  const updateSettings = useUpdateSettingsMutation();
  const toggleRule = useToggleRuleMutation();
  const { theme, setTheme } = useTheme();

  const [copiedPolicy, setCopiedPolicy] = React.useState(false);
  const [simErrors, setSimErrors] = React.useState(
    finSightApi.getSimulatedErrorMode?.() ?? false
  );

  if (isLoading || meLoading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-56 w-full rounded-lg" />
        <Skeleton className="h-72 w-full rounded-lg" />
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
    try {
      await navigator.clipboard.writeText(settings.awsIntegration.readOnlyPolicyPreview);
    } catch {
      // Fallback confirmation state in headless environment
    }
    setCopiedPolicy(true);
    window.setTimeout(() => setCopiedPolicy(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between border-b border-[#DDD9CD] pb-4 dark:border-[#27322D]">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#171D19] dark:text-[#ECEAE2]">
            Settings
          </h1>
          <p className="mt-1 text-xs text-[#525C55] dark:text-[#A2ACA5]">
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
          <span className="inline-flex items-center gap-1.5 rounded border border-[#854D0E]/30 bg-[#FDF7EC] px-2.5 py-1 text-xs font-medium text-[#5C3D0E] dark:border-[#D89B45]/35 dark:bg-[#2A2112] dark:text-[#F5DBA7] whitespace-nowrap">
            {isMockApiMode
              ? 'Demo account — live AWS connection not configured.'
              : settings.awsIntegration.connectionStatus}
          </span>
        </CardHeader>
        <CardContent className="space-y-5 text-xs">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              <div className="rounded-md border border-[#EAE6DA] bg-[#FAF9F5] p-3.5 text-[#171D19] dark:border-[#27322D] dark:bg-[#121815] dark:text-[#ECEAE2]">
                <p className="font-semibold">
                  Status:{' '}
                  {isMockApiMode
                    ? 'Demo account — live AWS connection not configured.'
                    : settings.awsIntegration.connectionStatus}
                </p>
                <p className="mt-1 text-[#525C55] dark:text-[#A2ACA5] leading-relaxed">
                  {isMockApiMode
                    ? 'FinSight is operating on an illustrative demo dataset. No AWS credentials, IAM roles, or STS sessions are connected or stored in this workspace.'
                    : 'FinSight backend executes read-only STS AssumeRole discovery using server-side credentials. No AWS keys are stored in PostgreSQL or accepted from the browser.'}
                </p>
              </div>

              <div className="space-y-2 text-[#525C55] dark:text-[#A2ACA5] leading-relaxed">
                <p className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">
                  Read-Only Deployment Prerequisites
                </p>
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    Deploy the FinSight backend API in your AWS environment with IAM Role{' '}
                    <code className="font-mono text-[#171D19] dark:text-[#ECEAE2]">sts:AssumeRole</code> trust.
                  </li>
                  <li>
                    Enforce an <code className="font-mono text-[#171D19] dark:text-[#ECEAE2]">sts:ExternalId</code> condition on the trust relationship.
                  </li>
                  <li>
                    Attach only the read-only permissions shown in the IAM policy example (<code className="font-mono">Describe*</code>, <code className="font-mono">GetMetricData</code>, <code className="font-mono">ce:GetCostAndUsage</code>).
                  </li>
                  <li>
                    Never grant EC2, EBS, RDS, or IAM write permissions—FinSight only inspects telemetry and Cost Explorer billing records.
                  </li>
                </ol>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#171D19] dark:text-[#ECEAE2]">
                  Read-Only IAM Policy Example
                </span>
                <Button variant="outline" size="sm" className="h-8 px-2.5 text-[11px]" onClick={copyIamPolicy}>
                  {copiedPolicy ? (
                    <>
                      <Check className="h-3 w-3 text-[#245C46] dark:text-[#C9E879]" />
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
              <pre className="max-h-64 overflow-auto rounded-md border border-[#DDD9CD] bg-[#FAF9F5] p-3 font-mono text-[11px] leading-relaxed text-[#171D19] dark:border-[#27322D] dark:bg-[#121815] dark:text-[#ECEAE2]">
                {settings.awsIntegration.readOnlyPolicyPreview}
              </pre>
            </div>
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
                <dt className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Full Name</dt>
                <dd className="mt-0.5 font-semibold text-[#171D19] dark:text-[#ECEAE2]">
                  {me?.fullName ?? settings.profile.fullName}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Email</dt>
                <dd className="mt-0.5 font-mono text-[#171D19] dark:text-[#ECEAE2] break-all">
                  {me?.email ?? settings.profile.email}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Role</dt>
                <dd className="mt-0.5 text-[#171D19] dark:text-[#ECEAE2]">
                  {me?.role ?? settings.profile.role}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-[#EAE6DA] pt-3 dark:border-[#27322D]">
                <div>
                  <dt className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Session Mode</dt>
                  <dd className="mt-0.5 font-mono uppercase text-[#245C46] dark:text-[#C9E879]">
                    {me?.mode ?? 'demo'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Timezone</dt>
                  <dd className="mt-0.5 text-[#525C55] dark:text-[#A2ACA5]">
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
            <CardDescription>Switch workstation canvas between warm light paper and forest dark</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`w-full flex items-center justify-between rounded-md border p-3 text-left transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'border-[#245C46] bg-[#FAF9F5] dark:border-[#C9E879]'
                  : 'border-[#DDD9CD] hover:bg-[#FAF9F5] dark:border-[#27322D] dark:hover:bg-[#1D2723]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Sun className="h-4 w-4 text-[#854D0E]" />
                <div>
                  <p className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">Warm Editorial (Default)</p>
                  <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">#F3F1E9 paper & forest ink</p>
                </div>
              </div>
              {theme === 'light' && (
                <span className="font-mono text-[11px] font-semibold text-[#245C46]">Active</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`w-full flex items-center justify-between rounded-md border p-3 text-left transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'border-[#C9E879] bg-[#1D2723]'
                  : 'border-[#DDD9CD] hover:bg-[#FAF9F5] dark:border-[#27322D] dark:hover:bg-[#1D2723]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Moon className="h-4 w-4 text-[#245C46] dark:text-[#C9E879]" />
                <div>
                  <p className="font-semibold text-[#171D19] dark:text-[#ECEAE2]">Dark Workstation</p>
                  <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Deep forest-graphite canvas</p>
                </div>
              </div>
              {theme === 'dark' && (
                <span className="font-mono text-[11px] font-semibold text-[#C9E879]">Active</span>
              )}
            </button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Notifications</CardTitle>
            <CardDescription>Alert routing for scans and critical findings</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-[#171D19] dark:text-[#ECEAE2]">Critical Findings Alert</p>
                <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Notify when waste exceeds $200/mo</p>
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

            <div className="flex items-center justify-between gap-3 border-t border-[#EAE6DA] pt-3 dark:border-[#27322D]">
              <div>
                <p className="font-medium text-[#171D19] dark:text-[#ECEAE2]">Weekly Savings Digest</p>
                <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Summary of open & resolved findings</p>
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

            <div className="flex items-center justify-between gap-3 border-t border-[#EAE6DA] pt-3 dark:border-[#27322D]">
              <div>
                <p className="font-medium text-[#171D19] dark:text-[#ECEAE2]">Scan Completion Alert</p>
                <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Notify when scans complete</p>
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
                <Lock className="h-3.5 w-3.5 text-[#245C46] dark:text-[#C9E879]" />
                <div>
                  <p className="font-medium text-[#171D19] dark:text-[#ECEAE2]">Read-Only Lock</p>
                  <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Never mutates AWS</p>
                </div>
              </div>
              <span className="font-mono text-[11px] text-[#245C46] dark:text-[#C9E879]">LOCKED</span>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[#EAE6DA] pt-3 dark:border-[#27322D]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-[#245C46] dark:text-[#C9E879]" />
                <div>
                  <p className="font-medium text-[#171D19] dark:text-[#ECEAE2]">Approval Required</p>
                  <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Audit: {settings.security.auditRetentionDays}d</p>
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
              <div className="flex items-center justify-between gap-3 border-t border-[#EAE6DA] pt-3 dark:border-[#27322D]">
                <div>
                  <p className="font-medium text-[#171D19] dark:text-[#ECEAE2]">Simulate API Error</p>
                  <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Test error & retry UX</p>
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
            )}
          </CardContent>
        </Card>
      </div>

      {/* Deterministic Detection Rules Configuration */}
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Deterministic Detection Rules</CardTitle>
          <CardDescription>
            Enable or disable FinOps audit rules and inspect configured thresholds and pricing formulas
          </CardDescription>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#DDD9CD] bg-[#FAF9F5] text-[11px] font-semibold text-[#525C55] dark:border-[#27322D] dark:bg-[#121815] dark:text-[#A2ACA5]">
                <th className="px-4 py-3">Rule</th>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Description & Formula</th>
                <th className="px-4 py-3">Detection Threshold</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3 text-right">Enabled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE6DA] dark:divide-[#27322D]">
              {rules.map((rule) => (
                <tr key={rule.id} className="hover:bg-[#FAF9F5] dark:hover:bg-[#1D2723]">
                  <td className="px-4 py-3 font-mono font-semibold text-[#171D19] dark:text-[#ECEAE2] whitespace-nowrap">
                    {rule.name}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-[#171D19] dark:text-[#ECEAE2]">
                    {rule.awsService}
                  </td>
                  <td className="px-4 py-3 max-w-md">
                    <p className="text-[#171D19] dark:text-[#ECEAE2]">{rule.description}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#525C55] dark:text-[#A2ACA5]">
                      Formula: {rule.formulaDescription}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[#525C55] dark:text-[#A2ACA5]">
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
    </div>
  );
}
