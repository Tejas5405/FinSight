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
          <p className="text-xs text-[#525C55] dark:text-[#A2ACA5]">{emptyLabel}</p>
        </CardContent>
      ) : (
        <div className="divide-y divide-[#EAE6DA] dark:divide-[#27322D]">
          {items.map((item) => (
            <Link
              key={item.id}
              to={`/app/findings/${item.id}`}
              className="flex items-center justify-between gap-4 px-5 py-3 text-xs transition-colors hover:bg-[#FAF9F5] dark:hover:bg-[#1D2723]"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="truncate font-medium text-[#171D19] dark:text-[#ECEAE2]">
                  {item.title}
                </p>
                <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">
                  {item.awsService} · <span className="font-mono">{item.resourceId}</span>
                </p>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="font-mono font-semibold text-[#245C46] dark:text-[#6EE7B7] tabular-nums">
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
        <Skeleton className="h-32 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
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
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525C55] hover:text-[#171D19] dark:text-[#A2ACA5] dark:hover:text-[#ECEAE2]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Scan History</span>
      </Link>

      <Card className="p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <h1 className="font-mono text-xl font-semibold tracking-tight text-[#171D19] dark:text-[#ECEAE2]">
                {scan.id}
              </h1>
              <span aria-hidden="true" className="text-[#9CA39E]">·</span>
              <ScanStatusLabel status={scan.status} />
            </div>
            <p className="text-xs text-[#525C55] dark:text-[#A2ACA5]">
              {scan.triggeredBy} · Started {formatDateTime(scan.startedAt)}
              {scan.finishedAt ? ` · Finished ${formatDateTime(scan.finishedAt)}` : ''}
              {scan.durationSeconds != null ? ` · Duration ${scan.durationSeconds}s` : ''}
            </p>
            <p className="text-xs text-[#525C55] dark:text-[#A2ACA5] font-mono">
              Regions: {scan.regions.join(', ')}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[#EAE6DA] pt-3 sm:grid-cols-3 sm:gap-6 md:border-t-0 md:pt-0 dark:border-[#27322D]">
            <div>
              <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Resources</p>
              <p className="font-mono text-lg font-semibold tabular-nums text-[#171D19] dark:text-[#ECEAE2]">
                {scan.resourcesScanned}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Findings</p>
              <p className="font-mono text-lg font-semibold tabular-nums text-[#171D19] dark:text-[#ECEAE2]">
                {scan.findingsCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#525C55] dark:text-[#A2ACA5]">Est. Savings (Not Realized)</p>
              <p className="font-mono text-lg font-semibold tabular-nums text-[#245C46] dark:text-[#C9E879]">
                {formatCurrency(scan.totalMonthlySavingsUsd)}/mo
              </p>
            </div>
          </div>
        </div>
      </Card>

      {scan.status === 'running' && scan.progress && (
        <Card className="p-4 flex items-center justify-between gap-3 text-xs">
          <span className="inline-flex items-center gap-2 font-medium text-[#171D19] dark:text-[#ECEAE2]">
            <Loader2 className="h-4 w-4 animate-spin text-[#245C46] dark:text-[#C9E879]" />
            Stage: {scan.progress.stage}
          </span>
          <span className="font-mono font-semibold text-[#245C46] dark:text-[#C9E879] tabular-nums">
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
          onRetry={() => navigate('/app/scans')}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs text-[#525C55] dark:text-[#A2ACA5]">New Findings</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#854D0E] dark:text-[#FBBF24] tabular-nums">
                +{comparison?.newFindings.length ?? 0}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-[#525C55] dark:text-[#A2ACA5]">Resolved Findings</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#245C46] dark:text-[#C9E879] tabular-nums">
                {comparison?.resolvedFindings.length ?? 0}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-[#525C55] dark:text-[#A2ACA5]">Unchanged Findings</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#171D19] dark:text-[#ECEAE2] tabular-nums">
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
