import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import {
  useAccount,
  useCompareScansQuery,
  useScanDetailQuery,
  useScansQuery,
} from '../hooks/useFinSightQueries';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Skeleton } from '../components/ui/input';
import {
  ErrorStateCard,
  ScanStatusLabel,
  SeverityLabel,
} from '../components/shared/StatusIndicators';
import { formatCurrency, formatDateTime } from '../lib/utils';
import type { Finding } from '../types';

function ComparisonSection({
  title,
  subtitle,
  items,
  emptyLabel,
}: {
  title: string;
  subtitle: string;
  items: Finding[];
  emptyLabel: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{subtitle}</CardDescription>
      </CardHeader>
      {items.length === 0 ? (
        <CardContent>
          <p className="text-xs text-fs-ink-muted">{emptyLabel}</p>
        </CardContent>
      ) : (
        <div className="divide-y divide-fs-border-subtle">
          {items.map((item) => (
            <Link
              key={item.id}
              to={`/app/findings/${item.id}`}
              className="flex items-center justify-between gap-4 px-5 py-3 text-xs transition-colors hover:bg-fs-surface-subtle/50"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="truncate font-medium text-fs-ink">
                  {item.title}
                </p>
                <p className="text-[11px] text-fs-ink-muted">
                  {item.awsService} · <span className="font-mono">{item.resourceId}</span>
                </p>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="font-mono font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums">
                  {formatCurrency(item.savings.monthlyUsd)}/mo
                </span>
                <SeverityLabel severity={item.severity} />
              </div>
            </Link>
          ))}
        </div>
      )}
    </Card>
  );
}

export function ScanDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { accountId } = useAccount();
  const { data: scan, isLoading, isError, error, refetch } = useScanDetailQuery(id, true);
  const { data: scans = [] } = useScansQuery(scan?.accountId ?? accountId);

  const prevScanId = React.useMemo(() => {
    if (!scan) return undefined;
    const completed = scans.filter((s) => s.status === 'completed');
    const idx = completed.findIndex((s) => s.id === scan.id);
    if (idx >= 0 && idx + 1 < completed.length) {
      return completed[idx + 1].id;
    }
    return undefined;
  }, [scan, scans]);

  const { data: comparison } = useCompareScansQuery(
    prevScanId,
    scan?.status === 'completed' ? scan.id : undefined
  );

  if (isLoading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <Skeleton className="h-7 w-44" />
        <Skeleton className="h-32 w-full rounded-none" />
        <Skeleton className="h-64 w-full rounded-none" />
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorStateCard
        error={error}
        title="Unable to load scan details"
        onRetry={() => refetch()}
      />
    );
  }

  if (!scan) {
    return (
      <ErrorStateCard
        title="Scan not found"
        where={`GET /scans/${id}`}
        message={`No scan record exists for ID "${id}".`}
        recovery="Return to Scan History and select a completed scan."
        onRetry={() => navigate('/app/scans')}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Link
        to="/app/scans"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-fs-ink-muted hover:text-fs-ink transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Scan History</span>
      </Link>

      <Card className="p-5 overflow-hidden">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-xl font-semibold tracking-tight text-fs-ink break-all">
                {scan.id}
              </h1>
              <span aria-hidden="true" className="text-fs-ink-muted/60">·</span>
              <ScanStatusLabel status={scan.status} />
            </div>
            <p className="text-xs text-fs-ink-muted">
              {scan.triggeredBy} · Started {formatDateTime(scan.startedAt)}
              {scan.finishedAt ? ` · Finished ${formatDateTime(scan.finishedAt)}` : ''}
              {scan.durationSeconds != null ? ` · Duration ${scan.durationSeconds}s` : ''}
            </p>
            <p className="text-xs text-fs-ink-muted font-mono break-words">
              Regions: {scan.regions.join(', ')}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-fs-border-subtle pt-3 sm:grid-cols-3 sm:gap-6 xl:border-t-0 xl:pt-0 xl:shrink-0">
            <div className="min-w-0">
              <p className="text-[11px] text-fs-ink-muted">Resources</p>
              <p className="font-mono text-lg font-semibold tabular-nums text-fs-ink">
                {scan.resourcesScanned}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-fs-ink-muted">Findings</p>
              <p className="font-mono text-lg font-semibold tabular-nums text-fs-ink">
                {scan.findingsCount}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-fs-ink-muted">Est. Savings (Not Realized)</p>
              <p className="font-mono text-lg font-semibold tabular-nums text-fs-teal-deep dark:text-fs-teal">
                {formatCurrency(scan.totalMonthlySavingsUsd)}/mo
              </p>
            </div>
          </div>
        </div>
      </Card>

      {scan.status === 'running' && scan.progress && (
        <Card className="p-4 flex items-center justify-between gap-3 text-xs">
          <span className="inline-flex items-center gap-2 font-medium text-fs-ink">
            <Loader2 className="h-4 w-4 animate-spin text-fs-teal-deep dark:text-fs-teal" />
            Stage: {scan.progress.stage}
          </span>
          <span className="font-mono font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums">
            {scan.progress.percent}%
          </span>
        </Card>
      )}

      {scan.status === 'failed' ? (
        <ErrorStateCard
          title="Scan terminated before completing evaluation"
          where={`GET /scans/${scan.id} (${scan.progress?.stage ?? 'execution'})`}
          message={scan.error ?? 'The read-only scan failed due to an upstream AWS telemetry error.'}
          recovery="Return to Scan History and run a fresh scan."
          retryLabel="Return to Scan History"
          onRetry={() => navigate('/app/scans')}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs text-fs-ink-muted">New Findings</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-fs-warning tabular-nums tracking-[-0.03em]">
                +{comparison?.newFindings.length ?? 0}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-fs-ink-muted">Resolved Findings</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums tracking-[-0.03em]">
                {comparison?.resolvedFindings.length ?? 0}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-fs-ink-muted">Unchanged Findings</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-fs-ink tabular-nums tracking-[-0.03em]">
                {comparison?.unchangedFindings.length ?? scan.findingsCount}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <ComparisonSection
              title="New Findings"
              subtitle="Newly flagged since previous scan"
              items={comparison?.newFindings ?? []}
              emptyLabel="No new findings introduced in this scan."
            />
            <ComparisonSection
              title="Resolved Findings"
              subtitle="No longer violating optimization rules"
              items={comparison?.resolvedFindings ?? []}
              emptyLabel="No findings resolved during this scan interval."
            />
            <ComparisonSection
              title="Unchanged Findings"
              subtitle="Persistent open items carried forward"
              items={comparison?.unchangedFindings ?? []}
              emptyLabel="No unchanged findings carried over."
            />
          </div>
        </>
      )}
    </div>
  );
}
