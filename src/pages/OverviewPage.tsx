import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Loader2, MessageSquareText, Play } from 'lucide-react';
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
  SeverityLabel,
  StatusLabel,
} from '../components/shared/StatusIndicators';
import { SavingsAuditDisclosure } from '../components/shared/SavingsAuditDisclosure';
import { AiAssistantPanel } from '../components/assistant/AiAssistantPanel';
import { aggregateDailyCosts, summarizeOpenFindings } from '../lib/savings';
import { formatCurrency, formatDateTime, formatRelativeTime } from '../lib/utils';

const STAGE_LABEL: Record<string, string> = {
  discovering: '1/4 Discovering AWS resources',
  collecting_metrics: '2/4 Collecting CloudWatch telemetry',
  evaluating_rules: '3/4 Evaluating deterministic rules',
  calculating_savings: '4/4 Calculating savings estimates',
};

export function OverviewPage() {
  const { accountId, region, setRegion, dateRange } = useAccount();
  const { data: accounts = [] } = useAccountsQuery();
  const { data: overview, isLoading, isError, error, refetch } = useOverviewQuery(accountId);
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
  const [chartView, setChartView] = React.useState<'trend' | 'service' | 'waterfall'>('trend');
  const navigate = useNavigate();

  const scopedFindings = findingsPage?.items ?? [];
  const activeAccount = accounts.find((a) => a.id === accountId);

  const scopedSummary = React.useMemo(() => {
    if (region === 'all' && overview) {
      return {
        potentialMonthlySavings: overview.potentialMonthlySavings,
        openFindingsCount: overview.openFindingsCount,
        criticalFindingsCount: overview.criticalFindingsCount,
      };
    }
    return summarizeOpenFindings(scopedFindings);
  }, [region, overview, scopedFindings]);

  const opportunityRows = React.useMemo(
    () =>
      [...scopedFindings]
        .filter((f) => f.status === 'open' || f.status === 'accepted')
        .sort((a, b) => b.savings.monthlyUsd - a.savings.monthlyUsd),
    [scopedFindings]
  );

  const handleStartScan = async () => {
    const started = await startScan.mutateAsync();
    setActiveScanId(started.id);
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="flex items-center justify-between">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-9 w-36" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-lg" />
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

  const prevTotal = costSummary?.previous?.totalUsd ?? 0;
  const momDeltaPercent =
    costSummary && prevTotal > 0
      ? Number((((costSummary.totalUsd - prevTotal) / prevTotal) * 100).toFixed(1))
      : 0;

  const isStaleScan =
    Date.now() - new Date(overview.lastScanAt).getTime() > 24 * 60 * 60 * 1000;
  const isScanning = startScan.isPending || activeScan?.status === 'running';

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-6">
        {/* Top Section */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[#DDD9CD] pb-5 dark:border-[#27322D]">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#171D19] dark:text-[#ECEAE2]">
              Overview
            </h1>
            <p className="text-sm text-[#525C55] dark:text-[#A2ACA5]">
              Understand cloud spend and prioritize optimization opportunities.
            </p>
            <p className="font-mono text-[11px] text-[#525C55] dark:text-[#A2ACA5] tabular-nums">
              Account: {activeAccount?.name ?? accountId} ({activeAccount?.accountId ?? 'Demo'}) ·{' '}
              Region: {region === 'all' ? 'All regions' : region} · Last scan:{' '}
              {formatDateTime(overview.lastScanAt)} ({formatRelativeTime(overview.lastScanAt)})
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
            <Button
              variant={assistantOpen ? 'default' : 'outline'}
              size="sm"
              aria-expanded={assistantOpen}
              onClick={() => setAssistantOpen((o) => !o)}
              className="whitespace-nowrap"
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>{assistantOpen ? 'Hide Assistant' : 'Evidence Assistant'}</span>
            </Button>
            <Button
              size="sm"
              onClick={handleStartScan}
              disabled={isScanning}
              className="whitespace-nowrap"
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

        {/* Live Scan Status Strip */}
        {activeScan?.status === 'running' && activeScan.progress && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#245C46]/30 bg-[#C9E879]/25 px-4 py-2.5 text-xs text-[#171D19] dark:border-[#3B8E6C] dark:bg-[#192822] dark:text-[#ECEAE2]"
          >
            <span className="font-medium">
              Scan <span className="font-mono">{activeScan.id}</span>:{' '}
              {STAGE_LABEL[activeScan.progress.stage] ?? activeScan.progress.stage}
            </span>
            <span className="font-mono tabular-nums font-semibold text-[#245C46] dark:text-[#C9E879]">
              {activeScan.progress.percent}%
            </span>
          </div>
        )}

        {/* Stale Data Warning if scan age > 24h */}
        {isStaleScan && (
          <div
            role="note"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#854D0E]/30 bg-[#FDF7EC] px-4 py-2.5 text-xs text-[#5C3D0E] dark:border-[#D89B45]/35 dark:bg-[#2A2112] dark:text-[#F5DBA7]"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#854D0E] dark:text-[#D89B45]" />
              Telemetry snapshot is older than 24 hours ({formatRelativeTime(overview.lastScanAt)}). Run a fresh read-only scan to verify resource state.
            </span>
            <Button size="sm" variant="outline" onClick={handleStartScan} className="h-7 text-[11px]">
              Refresh Snapshot
            </Button>
          </div>
        )}

        {/* Prioritized Financial Operations KPI Area */}
        <section aria-label="Primary FinOps KPIs" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="p-4">
            <p className="text-xs font-medium text-[#525C55] dark:text-[#A2ACA5]">
              AWS Expenditure ({dateRange.toUpperCase()})
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold text-[#171D19] dark:text-[#ECEAE2] tabular-nums">
              {costSummary ? formatCurrency(costSummary.totalUsd) : '—'}
              <span className="text-xs font-normal text-[#525C55] dark:text-[#A2ACA5]">/{dateRange}</span>
            </p>
            <p className="mt-1 text-[11px] text-[#525C55] dark:text-[#A2ACA5] tabular-nums">
              {costSummary?.previous
                ? `${momDeltaPercent >= 0 ? '+' : ''}${momDeltaPercent}% vs ${formatCurrency(costSummary.previous.totalUsd)} prior period`
                : 'Loading comparison baseline...'}
            </p>
          </Card>

          <Card className="p-4 border-[#245C46]/30 bg-[#C9E879]/25 dark:border-[#3B8E6C] dark:bg-[#192822]">
            <p className="text-xs font-medium text-[#171D19] dark:text-[#ECEAE2]">
              Potential Monthly Savings (Estimated)
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold text-[#245C46] dark:text-[#C9E879] tabular-nums">
              {formatCurrency(scopedSummary.potentialMonthlySavings)}
              <span className="text-xs font-normal text-[#525C55] dark:text-[#A2ACA5]">/mo</span>
            </p>
            <p className="mt-1 text-[11px] text-[#171D19]/80 dark:text-[#A2ACA5]">
              Estimated, not realized · On-Demand list rates
            </p>
          </Card>

          <Card className="p-4">
            <p className="text-xs font-medium text-[#525C55] dark:text-[#A2ACA5]">
              Open Findings
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold text-[#171D19] dark:text-[#ECEAE2] tabular-nums">
              {scopedSummary.openFindingsCount}
            </p>
            <p className="mt-1 text-[11px] text-[#525C55] dark:text-[#A2ACA5]">
              {region === 'all' ? `${overview.resourcesScanned} resources scanned` : `Filtered to ${region}`}
            </p>
          </Card>

          <Card className="p-4">
            <p className="text-xs font-medium text-[#525C55] dark:text-[#A2ACA5]">
              Critical Findings
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold text-[#B91C1C] dark:text-[#F87171] tabular-nums">
              {scopedSummary.criticalFindingsCount}
            </p>
            <p className="mt-1 text-[11px] text-[#525C55] dark:text-[#A2ACA5]">
              High-impact spend waste requiring review
            </p>
          </Card>
        </section>

        {/* Main Visualization + Optimization Action Queue */}
        <section aria-label="Spending Trend and Action Queue" className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <Card className="xl:col-span-7">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>
                  {chartView === 'trend'
                    ? `Daily AWS Expenditure Trend (${dateRange.toUpperCase()} · USD/day)`
                    : chartView === 'service'
                    ? 'Current Period Spend by AWS Service (Click bar to drill down)'
                    : `Period Cost Change Waterfall (${dateRange.toUpperCase()} · USD delta)`}
                </CardTitle>
                <CardDescription>
                  {costSummary
                    ? `Period total: ${formatCurrency(costSummary.totalUsd)} vs prior ${formatCurrency(prevTotal)}${
                        missingDaysCount > 0 ? ` · ${missingDaysCount} date shows "No data" (pending sync)` : ''
                      }`
                    : 'Demo Cost Explorer telemetry'}
                </CardDescription>
              </div>
              <div className="inline-flex shrink-0 rounded-md border border-[#DDD9CD] bg-[#ECE9DF] p-0.5 dark:border-[#27322D] dark:bg-[#121815]">
                <button
                  type="button"
                  onClick={() => setChartView('trend')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    chartView === 'trend'
                      ? 'bg-[#FFFFFF] text-[#171D19] dark:bg-[#24302B] dark:text-[#ECEAE2]'
                      : 'text-[#525C55] dark:text-[#A2ACA5]'
                  }`}
                >
                  Daily Trend
                </button>
                <button
                  type="button"
                  onClick={() => setChartView('service')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    chartView === 'service'
                      ? 'bg-[#FFFFFF] text-[#171D19] dark:bg-[#24302B] dark:text-[#ECEAE2]'
                      : 'text-[#525C55] dark:text-[#A2ACA5]'
                  }`}
                >
                  By Service
                </button>
                <button
                  type="button"
                  onClick={() => setChartView('waterfall')}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    chartView === 'waterfall'
                      ? 'bg-[#FFFFFF] text-[#171D19] dark:bg-[#24302B] dark:text-[#ECEAE2]'
                      : 'text-[#525C55] dark:text-[#A2ACA5]'
                  }`}
                >
                  Cost Changes
                </button>
              </div>
            </CardHeader>
            <CardContent>
              {chartView === 'trend' ? (
                <DailyCostTrendChart data={dailyTrendSeries} height={270} />
              ) : chartView === 'service' ? (
                <SpendingByServiceChart
                  data={overview.spendingByService}
                  onSelectService={(svc) => navigate(`/app/costs?service=${encodeURIComponent(svc)}`)}
                />
              ) : (
                <CostChangeWaterfallChart data={costChanges} height={270} />
              )}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE6DA] pt-3 text-xs text-[#525C55] dark:border-[#27322D] dark:text-[#A2ACA5]">
                <span>
                  {missingDaysCount > 0
                    ? 'Missing Cost Explorer intervals are rendered as gaps ("No data"), never as $0.00.'
                    : 'Open Cost Explorer to inspect service-level spending breakdowns.'}
                </span>
                <Link
                  to="/app/costs"
                  className="inline-flex items-center gap-1 font-medium text-[#245C46] hover:underline dark:text-[#C9E879]"
                >
                  Open Cost Explorer <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardContent>
          </Card>

          <Card className="xl:col-span-5 flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Optimization Action Queue</CardTitle>
                <CardDescription>Highest-priority unresolved opportunities (est. USD/mo)</CardDescription>
              </div>
              <Link
                to="/app/remediation"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#245C46] hover:underline dark:text-[#C9E879] whitespace-nowrap"
              >
                Remediation queue <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardHeader>
            <div className="divide-y divide-[#EAE6DA] dark:divide-[#27322D] flex-1">
              {opportunityRows.slice(0, 5).map((f) => (
                <Link
                  key={f.id}
                  to={`/app/findings/${f.id}`}
                  className="flex items-start justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[#FAF9F5] dark:hover:bg-[#1D2723]"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-medium text-[#171D19] dark:text-[#ECEAE2] line-clamp-1">
                      {f.title}
                    </p>
                    <p className="font-mono text-[11px] text-[#525C55] dark:text-[#A2ACA5] truncate">
                      {f.awsService} · {f.resourceId} · {f.region}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="font-mono text-xs font-semibold text-[#245C46] dark:text-[#6EE7B7] tabular-nums">
                      {formatCurrency(f.savings.monthlyUsd)}/mo
                    </span>
                    <SeverityLabel severity={f.severity} />
                  </div>
                </Link>
              ))}
              {opportunityRows.length === 0 && (
                <div className="p-6 text-xs text-[#525C55] dark:text-[#A2ACA5]">
                  No open opportunities in {region}.{' '}
                  <button
                    type="button"
                    onClick={() => setRegion('all')}
                    className="font-medium text-[#245C46] underline dark:text-[#C9E879] cursor-pointer"
                  >
                    Show all regions
                  </button>
                </div>
              )}
            </div>
          </Card>
        </section>

        {/* Prominent Opportunity Table */}
        <section aria-label="Optimization Opportunity Table">
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Optimization Opportunity Ledger</CardTitle>
                <CardDescription>
                  Expand Formula on any row to verify inputs, AWS pricing source, retrieval date, confidence, and limitations (estimated, not realized)
                </CardDescription>
              </div>
              <Link
                to="/app/findings"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#245C46] hover:underline dark:text-[#C9E879] whitespace-nowrap"
              >
                Full Findings Investigation <ArrowRight className="h-3.5 w-3.5" />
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
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DDD9CD] bg-[#FAF9F5] text-[11px] font-semibold text-[#525C55] dark:border-[#27322D] dark:bg-[#121815] dark:text-[#A2ACA5]">
                      <th className="px-3 py-3">Resource</th>
                      <th className="px-2.5 py-3 whitespace-nowrap">Service</th>
                      <th className="px-2.5 py-3">Problem</th>
                      <th className="px-2.5 py-3 whitespace-nowrap">Severity</th>
                      <th className="px-2.5 py-3 text-right whitespace-nowrap">Est. Savings (Not Realized)</th>
                      <th className="px-2.5 py-3 whitespace-nowrap">Confidence</th>
                      <th className="px-2.5 py-3 whitespace-nowrap">Region</th>
                      <th className="px-3 py-3 whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE6DA] dark:divide-[#27322D]">
                    {opportunityRows.map((finding) => (
                      <tr
                        key={finding.id}
                        onClick={() => navigate(`/app/findings/${finding.id}`)}
                        className="align-top transition-colors hover:bg-[#FAF9F5] dark:hover:bg-[#1D2723] cursor-pointer"
                      >
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <p className="font-mono font-medium text-[#171D19] dark:text-[#ECEAE2]">
                            {finding.resourceId}
                          </p>
                          <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">
                            {finding.resourceName ?? finding.resourceType}
                          </p>
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap text-[#171D19] dark:text-[#ECEAE2]">
                          {finding.awsService}
                        </td>
                        <td className="px-2.5 py-2.5 max-w-[220px]">
                          <Link
                            to={`/app/findings/${finding.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-medium text-[#171D19] hover:text-[#245C46] hover:underline dark:text-[#ECEAE2] dark:hover:text-[#C9E879] line-clamp-2"
                          >
                            {finding.title}
                          </Link>
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <SeverityLabel severity={finding.severity} />
                        </td>
                        <td className="px-2.5 py-2.5 min-w-[175px]">
                          <SavingsAuditDisclosure finding={finding} compact />
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <ConfidenceLabel confidence={finding.savings.confidence} />
                        </td>
                        <td className="px-2.5 py-2.5 font-mono text-[11px] text-[#525C55] dark:text-[#A2ACA5] whitespace-nowrap">
                          {finding.region}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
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
