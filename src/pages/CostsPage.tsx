import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, Clock, Info, MessageSquareText, RefreshCw } from 'lucide-react';
import {
  useAccount,
  useCostChangesQuery,
  useCostsQuery,
  useRefreshCostsMutation,
  type WorkspaceDateRange,
} from '../hooks/useFinSightQueries';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/controls';
import { Skeleton } from '../components/ui/input';
import { ErrorStateCard } from '../components/shared/StatusIndicators';
import { AiAssistantPanel } from '../components/assistant/AiAssistantPanel';
import {
  CostChangeWaterfallChart,
  DailyCostTrendChart,
  ServiceComparisonChart,
} from '../charts/OverviewCharts';
import { aggregateDailyCosts } from '../lib/savings';
import { formatCurrency, formatDateTime } from '../lib/utils';

export function CostsPage() {
  const { accountId, dateRange, setDateRange, region } = useAccount();
  const [searchParams] = useSearchParams();
  const [selectedService, setSelectedService] = React.useState<string | null>(
    searchParams.get('service')
  );
  const [assistantOpen, setAssistantOpen] = React.useState(false);

  const { data, isLoading, isError, error, refetch } = useCostsQuery(accountId, dateRange);
  const { data: costChanges = [] } = useCostChangesQuery(accountId, dateRange);
  const refreshCosts = useRefreshCostsMutation(accountId, dateRange);

  React.useEffect(() => {
    const svcParam = searchParams.get('service');
    if (svcParam) {
      setSelectedService(svcParam);
    } else if (data?.byService.length && !selectedService) {
      setSelectedService(data.byService[0].service);
    }
  }, [data, selectedService, searchParams]);

  const activeServiceSummary = React.useMemo(() => {
    if (!data) return null;
    return (
      data.byService.find(
        (s) =>
          s.service === selectedService ||
          s.service.replace(/^Amazon\s+/, '') === selectedService
      ) ??
      data.byService[0] ??
      null
    );
  }, [data, selectedService]);

  const dailyRows = React.useMemo(
    () => (data ? aggregateDailyCosts(data.daily) : []),
    [data]
  );

  const dailyTrendSeries = React.useMemo(
    () => dailyRows.map((row) => ({ date: row.date, spend: row.total })),
    [dailyRows]
  );

  const serviceComparisonSeries = React.useMemo(
    () =>
      (data?.byService ?? []).map((svc) => ({
        service: svc.service,
        currentUsd: svc.usd,
        previousUsd: svc.previousUsd,
      })),
    [data]
  );

  const missingDates = React.useMemo(
    () => dailyRows.filter((row) => row.hasMissingData).map((row) => row.date),
    [dailyRows]
  );

  const prevPeriod = data?.previous ?? null;
  const prevTotal = prevPeriod?.totalUsd ?? null;
  const periodDeltaPercent: number | null =
    data && prevTotal !== null
      ? prevTotal > 0
        ? Number((((data.totalUsd - prevTotal) / prevTotal) * 100).toFixed(1))
        : data.totalUsd === 0
        ? 0
        : null
      : null;

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-6">
        {/* Header & Controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-fs-border pb-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-fs-ink">
              Costs
            </h1>
            <p className="text-xs text-fs-ink-muted">
              Service-level AWS Cost Explorer summary · Daily spending line, period deltas, and service comparisons
            </p>
            <p className="flex items-start gap-1.5 font-mono text-[11px] text-fs-teal-deep dark:text-fs-teal">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {data
                  ? `Data period: ${data.periodStart} to ${data.periodEnd}`
                  : `Period: Last ${dateRange}`}{' '}
                · Account-wide total (Cost Explorer is not region-filtered) ·{' '}
                {data?.dataFreshAt
                  ? `Fresh as of ${formatDateTime(data.dataFreshAt)}${data.isMockData ? ' (Demo dataset)' : ' (AWS Cost Explorer)'}`
                  : 'Cost Explorer dataset'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
            <Tabs value={dateRange} onValueChange={(v) => setDateRange(v as WorkspaceDateRange)}>
              <TabsList aria-label="Select date range">
                <TabsTrigger value="7d">7 Days</TabsTrigger>
                <TabsTrigger value="30d">30 Days</TabsTrigger>
                <TabsTrigger value="90d">90 Days</TabsTrigger>
              </TabsList>
            </Tabs>

            <Button
              variant="outline"
              size="sm"
              disabled={refreshCosts.isPending || !accountId}
              title="Asks AWS Cost Explorer at most once per cooldown (cached 24h otherwise)"
              onClick={() => refreshCosts.mutate()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshCosts.isPending ? 'animate-spin' : ''}`} />
              <span>{refreshCosts.isPending ? 'Refreshing…' : 'Refresh from AWS'}</span>
            </Button>

            <Button
              variant={assistantOpen ? 'default' : 'outline'}
              size="sm"
              aria-expanded={assistantOpen}
              onClick={() => setAssistantOpen((o) => !o)}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>{assistantOpen ? 'Hide Assistant' : 'Evidence Assistant'}</span>
            </Button>
          </div>
        </div>

        {/* Missing Data vs Zero Expenditure Clarification */}
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-lg border border-fs-border bg-fs-surface px-4 py-3 text-xs text-fs-ink-muted"
        >
          <Info className="h-4 w-4 shrink-0 mt-0.5 text-fs-teal-deep dark:text-fs-teal" />
          <div className="space-y-1">
            <p>
              <strong>Billing Completeness Policy:</strong> Unfinalized Cost Explorer dates (marked{' '}
              <span className="font-mono text-fs-ink">No data</span>) are preserved as{' '}
              <span className="font-mono text-fs-ink">null</span> and never displayed as{' '}
              <span className="font-mono text-fs-ink">$0.00</span>. Services with confirmed zero spend display{' '}
              <span className="font-mono text-fs-ink">$0.00</span>. Service totals are not attributed to individual resources.
            </p>
            {missingDates.length > 0 && (
              <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-fs-warning">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                Missing Cost Explorer intervals (No data): {missingDates.join(', ')} — Pending CE Sync
              </p>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-5" aria-busy="true">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-24 w-full rounded-lg" />
              ))}
            </div>
            <Skeleton className="h-72 w-full rounded-lg" />
          </div>
        ) : isError || !data ? (
          <ErrorStateCard
            error={error}
            title="Unable to fetch cost summary"
            onRetry={() => refetch()}
          />
        ) : (
          <>
            {/* KPI Strip */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Card className="p-4">
                <p className="text-xs text-fs-ink-muted">
                  Total Spending ({dateRange.toUpperCase()})
                </p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-ink tabular-nums tracking-[-0.03em]">
                  {formatCurrency(data.totalUsd)}
                </p>
                <p className="mt-1 font-mono text-[11px] text-fs-ink-muted">
                  {data.periodStart} to {data.periodEnd}
                </p>
              </Card>

              <Card className="p-4">
                <p className="text-xs text-fs-ink-muted">
                  Previous-Period Comparison
                </p>
                {prevTotal === null ? (
                  <>
                    <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-ink-muted tabular-nums tracking-[-0.03em]">
                      Unavailable
                    </p>
                    <p className="mt-1 text-[11px] text-fs-ink-muted">
                      Prior period baseline missing
                    </p>
                  </>
                ) : periodDeltaPercent === null ? (
                  <>
                    <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-ink-muted tabular-nums tracking-[-0.03em]">
                      N/A
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-fs-ink-muted tabular-nums">
                      +{formatCurrency(data.totalUsd)} vs {formatCurrency(0)} prior baseline
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-warning tabular-nums tracking-[-0.03em]">
                      {periodDeltaPercent >= 0 ? '+' : ''}
                      {periodDeltaPercent}%
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-fs-ink-muted tabular-nums">
                      {data.totalUsd - prevTotal >= 0 ? '+' : '-'}
                      {formatCurrency(Math.abs(data.totalUsd - prevTotal))} vs prior period
                    </p>
                  </>
                )}
              </Card>

              <Card className="p-4">
                <p className="text-xs text-fs-ink-muted">
                  Previous Period Total
                </p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-fs-ink tabular-nums tracking-[-0.03em]">
                  {prevTotal !== null ? formatCurrency(prevTotal) : '—'}
                </p>
                <p className="mt-1 font-mono text-[11px] text-fs-ink-muted">
                  {prevPeriod
                    ? `${prevPeriod.periodStart} to ${prevPeriod.periodEnd}`
                    : 'Comparison baseline unavailable'}
                </p>
              </Card>
            </section>

            {/* Daily Spend Line Chart + Cost Change Waterfall */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Daily Spending ({dateRange.toUpperCase()} · USD/day)</CardTitle>
                  <CardDescription>
                    Line chart of daily AWS unblended spend ({missingDates.length > 0 ? `${missingDates.join(', ')}: No data` : 'complete window'})
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <DailyCostTrendChart data={dailyTrendSeries} height={260} />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Cost Changes by Service ({dateRange.toUpperCase()} vs Prior Period)</CardTitle>
                  <CardDescription>
                    Waterfall-style view of signed service-level USD variances
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <CostChangeWaterfallChart data={costChanges} height={260} />
                </CardContent>
              </Card>
            </div>

            {/* Horizontal Bar Service Comparison */}
            <Card>
              <CardHeader>
                <CardTitle>Service Spend Comparison (Current vs Previous Period)</CardTitle>
                <CardDescription>
                  Horizontal comparison of highest-cost AWS services across {data.periodStart} to {data.periodEnd}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ServiceComparisonChart
                  data={serviceComparisonSeries}
                  height={250}
                  onSelectService={(svc) => setSelectedService(svc)}
                />
              </CardContent>
            </Card>

            {/* Service Breakdown Table + Non-Resource-Attributed Service Summary */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
              <Card className="xl:col-span-3 overflow-hidden">
                <CardHeader>
                  <CardTitle>Service Breakdown & Highest-Cost Services</CardTitle>
                  <CardDescription>
                    Service-level Cost Explorer aggregation (select a row to inspect period comparison)
                  </CardDescription>
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-fs-border bg-fs-surface-subtle/65 text-[11px] font-semibold text-fs-ink-muted">
                        <th className="px-4 py-2.5">AWS Service</th>
                        <th className="px-4 py-2.5 text-right">Current Period</th>
                        <th className="px-4 py-2.5 text-right">Previous Period</th>
                        <th className="px-4 py-2.5 text-right">Delta</th>
                        <th className="px-4 py-2.5 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-fs-border-subtle">
                      {data.byService.map((svc) => {
                        const isSelected = activeServiceSummary?.service === svc.service;
                        const isZeroConfirmed = svc.usd === 0;
                        return (
                          <tr
                            key={svc.service}
                            onClick={() => setSelectedService(svc.service)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-fs-teal-soft'
                                : 'hover:bg-fs-surface-subtle/50'
                            }`}
                          >
                            <td className="px-4 py-3 font-medium text-fs-ink">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedService(svc.service);
                                }}
                                className="text-left hover:underline cursor-pointer"
                              >
                                {svc.service}
                              </button>
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-fs-ink">
                              {formatCurrency(svc.usd)}
                              {isZeroConfirmed && (
                                <span className="ml-1.5 text-[10px] font-normal text-fs-ink-muted">
                                  (Confirmed $0)
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-fs-ink-muted">
                              {formatCurrency(svc.previousUsd)}
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-mono tabular-nums ${
                                svc.changePercent > 0
                                  ? 'text-fs-warning'
                                  : svc.changePercent < 0
                                  ? 'text-fs-teal-deep dark:text-fs-teal'
                                  : 'text-fs-ink-muted'
                              }`}
                            >
                              {svc.changePercent > 0 ? '+' : ''}
                              {svc.changePercent}%
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-fs-ink-muted">
                              {svc.sharePercent}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card className="xl:col-span-2">
                <CardHeader>
                  <CardTitle>
                    Service Summary: {activeServiceSummary?.service ?? 'Select Service'}
                  </CardTitle>
                  <CardDescription>
                    Service-level comparison without synthetic per-resource cost attribution
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  {activeServiceSummary ? (
                    <>
                      <dl className="grid grid-cols-2 gap-3 rounded-md border border-fs-border-subtle bg-fs-surface-subtle/60 p-3.5">
                        <div>
                          <dt className="text-[11px] text-fs-ink-muted">Current Period</dt>
                          <dd className="mt-0.5 font-mono text-base font-semibold text-fs-ink tabular-nums">
                            {formatCurrency(activeServiceSummary.usd)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-fs-ink-muted">Previous Period</dt>
                          <dd className="mt-0.5 font-mono text-base font-semibold text-fs-ink-muted tabular-nums">
                            {formatCurrency(activeServiceSummary.previousUsd)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-fs-ink-muted">Period Delta</dt>
                          <dd className="mt-0.5 font-mono font-semibold text-fs-warning tabular-nums">
                            {activeServiceSummary.usd - activeServiceSummary.previousUsd >= 0 ? '+' : '-'}
                            {formatCurrency(
                              Math.abs(activeServiceSummary.usd - activeServiceSummary.previousUsd)
                            )}{' '}
                            ({activeServiceSummary.changePercent >= 0 ? '+' : ''}
                            {activeServiceSummary.changePercent}%)
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-fs-ink-muted">Share of Spend</dt>
                          <dd className="mt-0.5 font-mono font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums">
                            {activeServiceSummary.sharePercent}%
                          </dd>
                        </div>
                      </dl>

                      <p className="text-fs-ink-muted leading-relaxed">
                        {activeServiceSummary.usd === 0
                          ? `Confirmed $0.00 spend for ${activeServiceSummary.service} during ${data.periodStart} to ${data.periodEnd}.`
                          : `Cost Explorer totals for ${activeServiceSummary.service} represent service-level unblended charges. FinSight evaluates individual resource waste separately through deterministic Findings.`}
                      </p>

                      {activeServiceSummary.usd > 0 && (() => {
                        const rawSvc = activeServiceSummary.service.toUpperCase();
                        const mappedService = rawSvc.includes('EC2')
                          ? 'EC2'
                          : rawSvc.includes('RDS')
                          ? 'RDS'
                          : rawSvc.includes('EBS')
                          ? 'EBS'
                          : rawSvc.includes('VPC') || rawSvc.includes('EIP')
                          ? 'VPC'
                          : rawSvc.includes('S3')
                          ? 'S3'
                          : '';
                        const targetUrl = mappedService
                          ? `/app/findings?service=${encodeURIComponent(mappedService)}`
                          : '/app/findings';
                        return (
                          <Link
                            to={targetUrl}
                            className="inline-flex items-center gap-1 font-medium text-fs-teal-deep hover:underline dark:text-fs-teal"
                          >
                            <span>
                              Inspect {mappedService ? `${mappedService} ` : ''}Findings for optimization opportunities
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        );
                      })()}
                    </>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>

      <AiAssistantPanel
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        context={{
          service: activeServiceSummary?.service ?? selectedService ?? undefined,
          range: data ? { start: data.periodStart, end: data.periodEnd } : undefined,
        }}
      />
    </div>
  );
}
