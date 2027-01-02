import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Loader2, Play } from 'lucide-react';
import {
  useAccount,
  useCompareScansQuery,
  useScanDetailQuery,
  useScansQuery,
  useStartScanMutation,
} from '../hooks/useFinSightQueries';
import { isMockApiMode } from '../api';
import type { Scan, ScanStage } from '../types';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  EmptyStateCard,
  ErrorStateCard,
  ScanStatusLabel,
} from '../components/shared/StatusIndicators';
import { formatCurrency, formatDateTime } from '../lib/utils';
import { isAccountScopePending } from '../lib/accountReady';

const SCAN_STAGE_ORDER: { key: ScanStage; label: string }[] = [
  { key: 'discovering', label: '1. Discovering resources' },
  { key: 'collecting_metrics', label: '2. Collecting metrics' },
  { key: 'evaluating_rules', label: '3. Evaluating rules' },
  { key: 'calculating_savings', label: '4. Calculating savings' },
];

export function ScansPage() {
  const { accountId } = useAccount();
  const queryClient = useQueryClient();
  const { data: scans = [], isLoading, isError, error, refetch } = useScansQuery(accountId);
  const startScan = useStartScanMutation(accountId);

  const [activeScanId, setActiveScanId] = React.useState<string | undefined>(undefined);
  const [lastCompletedScanId, setLastCompletedScanId] = React.useState<string | null>(null);
  const [lastFailedScan, setLastFailedScan] = React.useState<Scan | null>(null);
  const { data: activeScan } = useScanDetailQuery(activeScanId, true);

  const [baseScanId, setBaseScanId] = React.useState<string>('');
  const [targetScanId, setTargetScanId] = React.useState<string>('');
  const navigate = useNavigate();

  const completedScans = React.useMemo(
    () => scans.filter((s) => s.status === 'completed'),
    [scans]
  );

  React.useEffect(() => {
    if (completedScans.length >= 2) {
      setTargetScanId((prev) =>
        completedScans.some((s) => s.id === prev) ? prev : completedScans[0].id
      );
      setBaseScanId((prev) =>
        completedScans.some((s) => s.id === prev) ? prev : completedScans[1].id
      );
    } else if (completedScans.length === 1) {
      setTargetScanId(completedScans[0].id);
      setBaseScanId('');
    }
  }, [completedScans]);

  React.useEffect(() => {
    if (!activeScan || activeScanId !== activeScan.id) return;

    if (activeScan.status === 'completed') {
      setLastCompletedScanId(activeScan.id);
      setLastFailedScan(null);
      setActiveScanId(undefined);
      queryClient.invalidateQueries({ queryKey: ['scans', accountId] });
      queryClient.invalidateQueries({ queryKey: ['overview', accountId] });
      queryClient.invalidateQueries({ queryKey: ['scan-compare'] });
    } else if (activeScan.status === 'failed') {
      setLastFailedScan(activeScan);
      setLastCompletedScanId(null);
      setActiveScanId(undefined);
      queryClient.invalidateQueries({ queryKey: ['scans', accountId] });
    }
  }, [activeScan, activeScanId, accountId, queryClient]);

  const { data: comparison } = useCompareScansQuery(
    baseScanId || undefined,
    targetScanId || undefined
  );

  const handleRunScan = async () => {
    setLastCompletedScanId(null);
    setLastFailedScan(null);
    try {
      const created = await startScan.mutateAsync();
      setActiveScanId(created.id);
    } catch {
      // Handled via startScan.isError state
    }
  };

  const isRunning = startScan.isPending || activeScan?.status === 'running';
  const progressPercent = activeScan?.progress?.percent ?? 15;
  const activeStageKey = activeScan?.progress?.stage ?? 'discovering';
  const activeStageIdx = Math.max(
    0,
    SCAN_STAGE_ORDER.findIndex((s) => s.key === activeStageKey)
  );
  const latest = completedScans[0] ?? scans[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-fs-border pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fs-ink">
            Scans
          </h1>
          <p className="mt-1 text-xs text-fs-ink-muted">
            {isMockApiMode
              ? 'Read-only AWS inventory & CloudWatch evaluation history (demo dataset)'
              : 'Read-only AWS inventory & CloudWatch evaluation history'}
          </p>
        </div>

        <Button
          onClick={handleRunScan}
          disabled={isRunning}
          size="sm"
        >
          {isRunning ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Scanning ({progressPercent}%)...</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" />
              <span>Run Scan</span>
            </>
          )}
        </Button>
      </div>

      {/* Live 4-Stage Progress Indicator driven by ScanProgress */}
      {isRunning && (
        <Card className="p-5 space-y-3" role="status" aria-live="polite" data-testid="scan-progress-card">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-fs-ink">
              {SCAN_STAGE_ORDER[activeStageIdx]?.label ?? 'Discovering resources'}
            </span>
            <span className="font-mono text-fs-teal-deep dark:text-fs-teal tabular-nums">
              {progressPercent}% · Read-Only STS
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-none bg-fs-surface-subtle">
            <div
              className="h-full bg-fs-teal-deep transition-all duration-150"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-4 text-[11px] font-mono">
            {SCAN_STAGE_ORDER.map((stage, i) => (
              <span
                key={stage.key}
                className={
                  i <= activeStageIdx
                    ? 'text-fs-teal-deep dark:text-fs-teal font-medium'
                    : 'text-fs-ink-muted'
                }
              >
                {stage.label}
              </span>
            ))}
          </div>
        </Card>
      )}

      {/* Failed Scan State */}
      {(startScan.isError || lastFailedScan) && !isRunning && (
        <ErrorStateCard
          error={startScan.error}
          title={
            lastFailedScan
              ? `Scan ${lastFailedScan.id} failed`
              : 'Unable to start read-only scan'
          }
          message={
            lastFailedScan?.error ??
            (startScan.error instanceof Error ? startScan.error.message : undefined)
          }
          recovery="Retry running the scan or verify read-only IAM telemetry permissions."
          onRetry={handleRunScan}
        />
      )}

      {lastCompletedScanId && !isRunning && (
        <div
          role="status"
          className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-none border border-fs-teal/35 bg-fs-teal-soft px-4 py-3 text-xs text-fs-ink"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-fs-teal-deep dark:text-fs-teal shrink-0" />
            <span>
              Scan <span className="font-mono font-semibold">{lastCompletedScanId}</span> completed all 4 evaluation stages.
            </span>
          </div>
          <Link
            to={`/app/scans/${lastCompletedScanId}`}
            className="inline-flex items-center gap-1 font-medium text-fs-teal-deep hover:underline dark:text-fs-teal"
          >
            <span>Inspect Scan Comparison</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Interactive Scan Comparison Selector + Summary Cards */}
      {latest && (
        <section aria-label="Scan Comparison Summary" className="space-y-3">
          {completedScans.length >= 2 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-fs-border bg-fs-surface-subtle/60 px-4 py-2.5 text-xs">
              <span className="font-medium text-fs-ink">
                Scan Diff Comparison
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-fs-ink-muted">Base:</span>
                <Select value={baseScanId} onValueChange={setBaseScanId}>
                  <SelectTrigger aria-label="Base scan for comparison" className="h-8 w-[170px] font-mono text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {completedScans.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-fs-ink-muted">→ Target:</span>
                <Select value={targetScanId} onValueChange={setTargetScanId}>
                  <SelectTrigger aria-label="Target scan for comparison" className="h-8 w-[170px] font-mono text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {completedScans.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-fs-ink-muted">Latest Scan Resources</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-ink tabular-nums tracking-[-0.03em]">
                {latest.resourcesScanned.toLocaleString()}
              </p>
              <p className="mt-1 text-[11px] text-fs-ink-muted font-mono">
                {latest.regions.join(', ')}
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-xs text-fs-ink-muted">New Findings</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-warning tabular-nums tracking-[-0.03em]">
                {comparison ? `+${comparison.newFindings.length}` : '—'}
              </p>
              <p className="mt-1 text-[11px] text-fs-ink-muted font-mono truncate">
                {comparison && baseScanId && targetScanId && baseScanId !== targetScanId
                  ? `${baseScanId} → ${targetScanId}`
                  : 'Baseline scan (no prior diff)'}
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-xs text-fs-ink-muted">Resolved Findings</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums tracking-[-0.03em]">
                {comparison ? comparison.resolvedFindings.length : '—'}
              </p>
              <p className="mt-1 text-[11px] text-fs-ink-muted">
                {comparison ? 'No longer violating rules' : 'Requires 2+ completed scans'}
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-xs text-fs-ink-muted">Unchanged Findings</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-ink tabular-nums tracking-[-0.03em]">
                {comparison ? comparison.unchangedFindings.length : '—'}
              </p>
              <p className="mt-1 font-mono text-[11px] text-fs-ink-muted tabular-nums">
                Est. savings {formatCurrency(latest.totalMonthlySavingsUsd)}/mo (not realized)
              </p>
            </Card>
          </div>
        </section>
      )}

      {/* Scan History Table */}
      {isLoading || isAccountScopePending(accountId) ? (
        <Card className="p-4 space-y-3" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </Card>
      ) : isError ? (
        <ErrorStateCard
          error={error}
          title="Unable to fetch scan history"
          onRetry={() => refetch()}
        />
      ) : scans.length === 0 ? (
        <EmptyStateCard
          title="No scans recorded yet"
          description={
            isMockApiMode
              ? 'Run your first simulated read-only AWS scan to inspect findings and cost savings.'
              : 'Run your first read-only AWS scan to discover resources and calculate deterministic savings.'
          }
          actionLabel="Run Scan"
          onAction={handleRunScan}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-fs-border bg-fs-surface-subtle/65 text-[11px] font-semibold text-fs-ink-muted">
                  <th className="px-3 py-3">Scan ID</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Duration</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Resources</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Findings</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Est. Savings (Not Realized)</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Started</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Finished</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-fs-border-subtle">
                {scans.map((scan) => (
                  <tr
                    key={scan.id}
                    onClick={() => navigate(`/app/scans/${scan.id}`)}
                    className="align-top transition-colors hover:bg-fs-surface-subtle/50 cursor-pointer"
                  >
                    <td className="px-3 py-3 font-mono font-medium text-fs-teal-deep dark:text-fs-teal whitespace-nowrap">
                      <Link
                        to={`/app/scans/${scan.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="hover:underline"
                      >
                        {scan.id}
                      </Link>
                      <p className="font-sans text-[11px] font-normal text-fs-ink-muted truncate max-w-[190px]">
                        {scan.triggeredBy}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <ScanStatusLabel status={scan.status} />
                      {scan.status === 'failed' && scan.error && (
                        <p className="mt-0.5 text-[11px] text-fs-critical max-w-[230px] line-clamp-2">
                          {scan.error}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-fs-ink-muted whitespace-nowrap">
                      {scan.durationSeconds != null ? `${scan.durationSeconds}s` : 'In progress'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-fs-ink">
                      {scan.resourcesScanned}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-fs-ink">
                      {scan.findingsCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums whitespace-nowrap">
                      {formatCurrency(scan.totalMonthlySavingsUsd)}/mo
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-fs-ink-muted tabular-nums whitespace-nowrap">
                      {formatDateTime(scan.startedAt)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-fs-ink-muted tabular-nums whitespace-nowrap">
                      {scan.finishedAt
                        ? formatDateTime(scan.finishedAt)
                        : scan.status === 'failed'
                        ? 'Failed'
                        : 'Running...'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
