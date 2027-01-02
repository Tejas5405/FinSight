import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Compass,
  Loader2,
  MessageSquareText,
  Play,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { isMockApiMode } from '../api';
import {
  DEMO_WALKTHROUGH_STORAGE_KEY,
  DemoWalkthroughCard,
} from '../components/shared/DemoWalkthroughCard';
import {
  useAccount,
  useAccountsQuery,
  useCostChangesQuery,
  useCostsQuery,
  useFindingsQuery,
  useOverviewQuery,
  useScanDetailQuery,
  useStartScanMutation,
} from '../hooks/useFinSightQueries';
import {
  CostChangeWaterfallChart,
  DailyCostTrendChart,
  SpendingByServiceChart,
} from '../charts/OverviewCharts';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/input';
import {
  ConfidenceLabel,
  EmptyStateCard,
  ErrorStateCard,
  ScanStatusLabel,
  SeverityLabel,
  StatusLabel,
} from '../components/shared/StatusIndicators';
import { SavingsAuditDisclosure } from '../components/shared/SavingsAuditDisclosure';
import { AiAssistantPanel } from '../components/assistant/AiAssistantPanel';
import { aggregateDailyCosts, summarizeOpenFindings } from '../lib/savings';
import { formatCurrency, formatDateTime, formatRelativeTime } from '../lib/utils';
import { isAccountScopePending } from '../lib/accountReady';

const STAGE_LABEL: Record<string, string> = {
  discovering: '1/4 Discovering AWS resources',
  collecting_metrics: '2/4 Collecting CloudWatch telemetry',
  evaluating_rules: '3/4 Evaluating deterministic rules',
  calculating_savings: '4/4 Calculating savings estimates',
};

export function OverviewPage() {
  const { accountId, region, setRegion, dateRange } = useAccount();
  const { data: accounts = [] } = useAccountsQuery();
  const { data: overview, isLoading, isError, error, refetch } = useOverviewQuery(accountId, region);
  const { data: costSummary } = useCostsQuery(accountId, dateRange);
  const { data: costChanges = [] } = useCostChangesQuery(accountId, dateRange);
  const { data: findingsPage } = useFindingsQuery({
    accountId,
    region,
    sort: { field: 'savings', dir: 'desc' },
    page: 1,
    pageSize: 200,
  });

  const startScan = useStartScanMutation(accountId);
  const [activeScanId, setActiveScanId] = React.useState<string | undefined>(undefined);
  const { data: activeScan } = useScanDetailQuery(activeScanId, true);

  const [assistantOpen, setAssistantOpen] = React.useState(false);
  const [walkthroughDismissed, setWalkthroughDismissed] = React.useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(DEMO_WALKTHROUGH_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const handleDismissWalkthrough = () => {
    setWalkthroughDismissed(true);
    try {
      window.localStorage.setItem(DEMO_WALKTHROUGH_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  };

  const handleOpenWalkthrough = () => {
    setWalkthroughDismissed(false);
    try {
      window.localStorage.removeItem(DEMO_WALKTHROUGH_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };
  const [chartView, setChartView] = React.useState<'trend' | 'service' | 'waterfall'>('trend');
  const navigate = useNavigate();

  const scopedFindings = findingsPage?.items ?? [];
  const activeAccount = accounts.find((a) => a.id === accountId);

  const scopedSummary = React.useMemo(() => {
    if (overview) {
      return {
        potentialMonthlySavings: overview.potentialMonthlySavings,
        openFindingsCount: overview.openFindingsCount,
        criticalFindingsCount: overview.criticalFindingsCount,
      };
    }
    return summarizeOpenFindings(scopedFindings);
  }, [overview, scopedFindings]);

  const opportunityRows = React.useMemo(
    () =>
      [...scopedFindings]
        .filter((f) => f.status === 'open' || f.status === 'accepted')
        .sort((a, b) => b.savings.monthlyUsd - a.savings.monthlyUsd),
    [scopedFindings]
  );

  const handleStartScan = async () => {
    try {
      const started = await startScan.mutateAsync();
      setActiveScanId(started.id);
    } catch {
      // The error banner below reads startScan.error.
    }
  };

  if (isLoading || isAccountScopePending(accountId)) {
    return (
      <div className="space-y-5" aria-busy="true">
        <div className="flex items-center justify-between border-b border-fs-border pb-4">
          <div className="space-y-2">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-4 w-72" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-36" />
            <Skeleton className="h-8 w-24" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[108px] w-full rounded-none" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <Skeleton className="h-[370px] w-full rounded-none xl:col-span-7" />
          <Skeleton className="h-[370px] w-full rounded-none xl:col-span-5" />
        </div>
      </div>
    );
  }

  if (isError || !overview) {
    return (
      <ErrorStateCard
        error={error}
        title="Unable to load FinOps overview"
        onRetry={() => refetch()}
      />
    );
  }

  const dailyRows = costSummary ? aggregateDailyCosts(costSummary.daily) : [];
  const dailyTrendSeries =
    dailyRows.length > 0
      ? dailyRows.map((d) => ({ date: d.date, spend: d.total }))
      : overview.dailyCostTrend;
  const missingDaysCount = dailyRows.filter((d) => d.hasMissingData).length;

  const prevPeriod = costSummary?.previous ?? null;
  const prevTotal = prevPeriod?.totalUsd ?? null;
  const momDeltaPercent: number | null =
    costSummary && prevTotal !== null
      ? prevTotal > 0
        ? Number((((costSummary.totalUsd - prevTotal) / prevTotal) * 100).toFixed(1))
        : costSummary.totalUsd === 0
        ? 0
        : null
      : null;

  const isStaleScan =
    Date.now() - new Date(overview.lastScanAt).getTime() > 24 * 60 * 60 * 1000;
  const isScanning = startScan.isPending || activeScan?.status === 'running';

  const recentScans = overview.recentScans.slice(0, 3);

  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-5">
        {/* Page Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-fs-border pb-4">
          <div className="space-y-1 min-w-0">
            <h1 className="font-display text-[22px] font-semibold tracking-tight text-fs-ink">
              Overview
            </h1>
            <p className="text-[13px] text-fs-ink-muted">
              Cloud spend posture, verified waste signals, and prioritized engineering review queue.
            </p>
            <p className="font-mono text-[11px] text-fs-ink-muted tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
              <span>{activeAccount?.name ?? accountId} ({activeAccount?.accountId ?? 'Demo'})</span>
              <span aria-hidden="true">·</span>
              <span>{region === 'all' ? 'All regions' : region}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 shrink-0" />
                Last scan {formatDateTime(overview.lastScanAt)} ({formatRelativeTime(overview.lastScanAt)})
              </span>
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            {isMockApiMode && walkthroughDismissed && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenWalkthrough}
                data-testid="reopen-walkthrough-button"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>Demo Tour</span>
              </Button>
            )}
            <Button
              variant={assistantOpen ? 'authority' : 'outline'}
              size="sm"
              aria-expanded={assistantOpen}
              onClick={() => setAssistantOpen((o) => !o)}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>{assistantOpen ? 'Hide Assistant' : 'Evidence Assistant'}</span>
            </Button>
            <Button
              size="sm"
              onClick={handleStartScan}
              disabled={isScanning}
            >
              {isScanning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    {activeScan?.progress
                      ? `${activeScan.progress.percent}%`
                      : 'Starting Scan...'}
                  </span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Run Scan</span>
                </>
              )}
            </Button>
          </div>
        </div>
        {startScan.isError && (
          <p role="alert" className="text-xs text-fs-critical">
            {startScan.error instanceof Error ? startScan.error.message : 'Unable to start scan.'}
          </p>
        )}

        {/* Guided Portfolio Walkthrough (demo mode only) */}
        {isMockApiMode && !walkthroughDismissed && (
          <DemoWalkthroughCard
            onDismiss={handleDismissWalkthrough}
            onOpenAssistant={() => setAssistantOpen(true)}
          />
        )}

        {/* Live Scan Status Strip */}
        {activeScan?.status === 'running' && activeScan.progress && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-fs-info/30 bg-fs-info-soft px-4 py-2.5 text-xs text-fs-ink"
          >
            <span className="font-medium inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-fs-info" />
              <span>
                Scan <span className="font-mono">{activeScan.id}</span>:{' '}
                {STAGE_LABEL[activeScan.progress.stage] ?? activeScan.progress.stage}
              </span>
            </span>
            <span className="font-mono tabular-nums font-semibold text-fs-info">
              {activeScan.progress.percent}%
            </span>
          </div>
        )}

        {/* Stale Data Warning if scan age > 24h */}
        {isStaleScan && (
          <div
            role="note"
            className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-fs-warning/30 bg-fs-warning-soft px-3.5 py-2 text-[11px] sm:text-xs text-fs-warning-ink"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-fs-warning" />
              Telemetry snapshot is older than 24 hours ({formatRelativeTime(overview.lastScanAt)}). Run a fresh read-only scan to verify resource state.
            </span>
            <Button size="sm" variant="outline" onClick={handleStartScan} className="h-6 px-2.5 text-[11px]">
              Refresh Snapshot
            </Button>
          </div>
        )}

        {/* Primary Financial Operations KPI Strip */}
        <section
          aria-label="Primary FinOps KPIs"
          className={
            assistantOpen
              ? 'grid grid-cols-1 gap-4 sm:grid-cols-2'
              : 'grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'
          }
        >
          {/* 1. Expenditure */}
          <Card className="p-4 flex flex-col justify-between gap-2">
            <p className="text-xs font-medium text-fs-ink-muted">
              AWS Expenditure ({dateRange.toUpperCase()})
            </p>
            <div>
              <p className="flex flex-wrap items-baseline gap-x-1 font-mono text-xl xl:text-[26px] font-semibold text-fs-ink tabular-nums tracking-[-0.03em] leading-none">
                <span>{costSummary ? formatCurrency(costSummary.totalUsd) : '—'}</span>
                <span className="text-xs font-normal tracking-normal text-fs-ink-muted">/{dateRange}</span>
              </p>
              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-fs-ink-muted tabular-nums font-mono">
                {!costSummary ? (
                  <span className="font-sans">Loading comparison baseline...</span>
                ) : !prevPeriod || prevTotal === null ? (
                  <span className="font-sans">Prior baseline unavailable</span>
                ) : momDeltaPercent === null ? (
                  <span className="font-sans">
                    N/A <span className="text-fs-ink-muted">(zero prior baseline)</span>
                  </span>
                ) : (
                  <>
                    {momDeltaPercent > 0 ? (
                      <TrendingUp className="h-3.5 w-3.5 text-fs-warning shrink-0" />
                    ) : momDeltaPercent < 0 ? (
                      <TrendingDown className="h-3.5 w-3.5 text-fs-success shrink-0" />
                    ) : null}
                    <span
                      className={
                        momDeltaPercent > 0
                          ? 'text-fs-warning font-medium'
                          : momDeltaPercent < 0
                          ? 'text-fs-success font-medium'
                          : 'text-fs-ink-muted'
                      }
                    >
                      {momDeltaPercent >= 0 ? '+' : ''}
                      {momDeltaPercent}%
                    </span>
                    <span className="font-sans">vs {formatCurrency(prevTotal)} prior</span>
                  </>
                )}
              </p>
            </div>
          </Card>

          {/* 2. Potential Monthly Waste — Architectural Cobalt focal anchor (NOT realized) */}
          <Card className="p-4 bg-[#0755B5] text-[#F4F2E8] border-[#0755B5] dark:bg-[#0A3E82] dark:border-[#5BA3F5]/50 fs-grid-pattern flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#F4F2E8]/85 whitespace-nowrap">
                Potential Savings (Est.)
              </p>
              <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F4F2E8]/80 whitespace-nowrap">
                Not realized
              </span>
            </div>
            <div>
              <p className="flex flex-wrap items-baseline gap-x-1 font-mono text-xl xl:text-[26px] font-semibold text-[#F4F2E8] tabular-nums tracking-[-0.03em] leading-none">
                <span>{formatCurrency(scopedSummary.potentialMonthlySavings)}</span>
                <span className="text-xs font-normal tracking-normal text-[#F4F2E8]/75">/mo</span>
              </p>
              <p className="mt-1.5 text-[11px] text-[#F4F2E8]/80">
                Deterministic On-Demand list rates
              </p>
            </div>
          </Card>

          {/* 3. Open Findings */}
          <Card className="p-4 flex flex-col justify-between gap-2">
            <p className="text-xs font-medium text-fs-ink-muted">
              Open Findings
            </p>
            <div>
              <p className="font-mono text-xl xl:text-[26px] font-semibold text-fs-ink tabular-nums tracking-[-0.03em] leading-none">
                {scopedSummary.openFindingsCount}
              </p>
              <p className="mt-1.5 text-[11px] text-fs-ink-muted tabular-nums">
                {region === 'all' ? `${overview.resourcesScanned} resources scanned` : `Filtered to ${region}`}
              </p>
            </div>
          </Card>

          {/* 4. Critical Findings */}
          <Card className="p-4 flex flex-col justify-between gap-2">
            <p className="text-xs font-medium text-fs-ink-muted">
              Critical Findings
            </p>
            <div>
              <p className="font-mono text-xl xl:text-[26px] font-semibold text-fs-critical tabular-nums tracking-[-0.03em] leading-none">
                {scopedSummary.criticalFindingsCount}
              </p>
              <p className="mt-1.5 text-[11px] text-fs-ink-muted">
                Highest-impact waste awaiting review
              </p>
            </div>
          </Card>
        </section>

        {/* Main Visualization + Optimization Action Queue */}
        <section
          aria-label="Spending Trend and Action Queue"
          className={
            assistantOpen
              ? 'grid grid-cols-1 gap-5'
              : 'grid grid-cols-1 gap-5 xl:grid-cols-12'
          }
        >
          <Card className={assistantOpen ? 'flex flex-col min-w-0' : 'xl:col-span-7 flex flex-col min-w-0'}>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between xl:flex-nowrap">
              <div className="min-w-0">
                <CardTitle className="truncate">
                  {chartView === 'trend'
                    ? `Daily Spend (${dateRange.toUpperCase()} · USD/day)`
                    : chartView === 'service'
                    ? 'Spend by Service'
                    : `Cost Change Delta (${dateRange.toUpperCase()} · USD)`}
                </CardTitle>
                <CardDescription className="tabular-nums truncate">
                  {costSummary
                    ? `Total ${formatCurrency(costSummary.totalUsd)}${
                        prevTotal !== null
                          ? ` vs prior ${formatCurrency(prevTotal)}`
                          : ' · prior baseline unavailable'
                      }${
                        missingDaysCount > 0 ? ` · ${missingDaysCount} pending sync` : ''
                      }`
                    : 'Cost Explorer telemetry'}
                </CardDescription>
              </div>
              <div className="inline-flex shrink-0 self-start sm:self-auto rounded-none border border-fs-border bg-fs-surface-subtle p-0.5">
                {([
                  { key: 'trend', label: 'Daily Trend' },
                  { key: 'service', label: 'By Service' },
                  { key: 'waterfall', label: 'Cost Changes' },
                ] as const).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={chartView === tab.key}
                    onClick={() => setChartView(tab.key)}
                    className={`whitespace-nowrap rounded-none px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-cobalt cursor-pointer ${
                      chartView === tab.key
                        ? 'bg-fs-surface text-fs-ink shadow-xs'
                        : 'text-fs-ink-muted hover:text-fs-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="flex-1 flex flex-col justify-between gap-3">
              {chartView === 'trend' ? (
                <DailyCostTrendChart data={dailyTrendSeries} height={264} />
              ) : chartView === 'service' ? (
                <SpendingByServiceChart
                  data={overview.spendingByService}
                  onSelectService={(svc) => navigate(`/app/costs?service=${encodeURIComponent(svc)}`)}
                />
              ) : (
                <CostChangeWaterfallChart data={costChanges} height={264} />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-fs-border-subtle pt-3 text-xs text-fs-ink-muted">
                <span>
                  {missingDaysCount > 0
                    ? 'Missing Cost Explorer intervals render as gaps ("No data"), never as $0.00.'
                    : 'Compare service-level trends and billing completeness in Cost Explorer.'}
                </span>
                <Link
                  to="/app/costs"
                  className="inline-flex items-center gap-1 font-medium text-fs-teal-deep hover:underline dark:text-fs-teal whitespace-nowrap"
                >
                  Open Cost Explorer <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardContent>
          </Card>

          <Card className={assistantOpen ? 'flex flex-col' : 'xl:col-span-5 flex flex-col'}>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div className="min-w-0">
                <CardTitle>Investigate First</CardTitle>
                <CardDescription>Top unresolved findings by estimated monthly impact</CardDescription>
              </div>
              <Link
                to="/app/remediation"
                className="inline-flex items-center gap-1 text-xs font-medium text-fs-teal-deep hover:underline dark:text-fs-teal whitespace-nowrap shrink-0"
              >
                Remediation <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardHeader>
            <div className="divide-y divide-fs-border-subtle flex-1">
              {opportunityRows.slice(0, 5).map((f) => (
                <Link
                  key={f.id}
                  to={`/app/findings/${f.id}`}
                  className="flex items-start justify-between gap-3 px-5 py-3 transition-colors duration-150 hover:bg-fs-surface-subtle/60"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[13px] font-medium text-fs-ink line-clamp-1">
                      {f.title}
                    </p>
                    <p className="font-mono text-[11px] text-fs-ink-muted truncate">
                      {f.awsService} · {f.resourceId} · {f.region}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="font-mono text-xs font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums">
                      {formatCurrency(f.savings.monthlyUsd)}/mo
                    </span>
                    <SeverityLabel severity={f.severity} />
                  </div>
                </Link>
              ))}
              {opportunityRows.length === 0 && (
                <div className="p-6 text-xs text-fs-ink-muted">
                  No open opportunities in {region}.{' '}
                  <button
                    type="button"
                    onClick={() => setRegion('all')}
                    className="font-medium text-fs-teal-deep underline dark:text-fs-teal cursor-pointer"
                  >
                    Show all regions
                  </button>
                </div>
              )}
            </div>
          </Card>
        </section>

        {/* Opportunity Ledger Table */}
        <section aria-label="Optimization Opportunity Table">
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Optimization Opportunity Ledger</CardTitle>
                <CardDescription>
                  Click Formula on any row to audit inputs, AWS price list source, confidence, and limitations (estimated, not realized)
                </CardDescription>
              </div>
              <Link
                to="/app/findings"
                className="inline-flex items-center gap-1 text-xs font-medium text-fs-teal-deep hover:underline dark:text-fs-teal whitespace-nowrap"
              >
                Full Findings Ledger <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardHeader>

            {opportunityRows.length === 0 ? (
              <CardContent>
                <EmptyStateCard
                  title="No opportunities match the active region filter"
                  description="Switch the top-bar region selector back to All Regions or pick another AWS account."
                  actionLabel="Show All Regions"
                  onAction={() => setRegion('all')}
                />
              </CardContent>
            ) : (
              <div className="w-full min-w-0 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-fs-border bg-fs-surface-subtle/65 text-[11px] font-semibold text-fs-ink-muted">
                      <th className="px-4 py-2.5">Resource</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Service</th>
                      <th className="px-3 py-2.5">Problem</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Severity</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Est. Savings (Not Realized)</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Confidence</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Region</th>
                      <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-fs-border-subtle">
                    {opportunityRows.map((finding) => (
                      <tr
                        key={finding.id}
                        onClick={() => navigate(`/app/findings/${finding.id}`)}
                        className="align-top transition-colors duration-150 hover:bg-fs-surface-subtle/50 cursor-pointer"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-mono font-medium text-fs-ink">
                            {finding.resourceId}
                          </p>
                          <p className="text-[11px] text-fs-ink-muted">
                            {finding.resourceName ?? finding.resourceType}
                          </p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-fs-ink-secondary">
                          {finding.awsService}
                        </td>
                        <td className="px-3 py-3 max-w-[230px]">
                          <Link
                            to={`/app/findings/${finding.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-medium text-fs-ink hover:text-fs-teal-deep hover:underline dark:hover:text-fs-teal line-clamp-2"
                          >
                            {finding.title}
                          </Link>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <SeverityLabel severity={finding.severity} />
                        </td>
                        <td className="px-3 py-3 min-w-[180px]">
                          <SavingsAuditDisclosure finding={finding} compact />
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <ConfidenceLabel confidence={finding.savings.confidence} />
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-fs-ink-muted whitespace-nowrap">
                          {finding.region}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusLabel status={finding.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </section>

        {/* Recent Scan Activity Strip */}
        {recentScans.length > 0 && (
          <section aria-label="Recent Scan Activity">
            <Card className="overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between gap-2 py-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Activity className="h-4 w-4 text-fs-teal-deep dark:text-fs-teal shrink-0" />
                  <CardTitle>Recent Scan Activity</CardTitle>
                </div>
                <Link
                  to="/app/scans"
                  className="inline-flex items-center gap-1 text-xs font-medium text-fs-teal-deep hover:underline dark:text-fs-teal whitespace-nowrap shrink-0"
                >
                  All Scans <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <div className="divide-y divide-fs-border-subtle">
                {recentScans.map((scan) => (
                  <Link
                    key={scan.id}
                    to={`/app/scans/${scan.id}`}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2.5 text-xs transition-colors duration-150 hover:bg-fs-surface-subtle/50"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                      <span className="font-mono font-medium text-fs-ink">{scan.id}</span>
                      <ScanStatusLabel status={scan.status} />
                      <span className="text-fs-ink-muted truncate font-mono text-[11px]">
                        {(scan.regions ?? []).join(', ') || 'All regions'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-fs-ink-muted font-mono tabular-nums shrink-0">
                      <span>{scan.resourcesScanned} resources</span>
                      <span aria-hidden="true">·</span>
                      <span>{scan.findingsCount} findings</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(scan.startedAt)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </Card>
          </section>
        )}
      </div>

      <AiAssistantPanel
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        context={{
          range: costSummary
            ? { start: costSummary.periodStart, end: costSummary.periodEnd }
            : undefined,
        }}
      />
    </div>
  );
}
