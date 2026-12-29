import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  useAccount,
  useFindingsQuery,
  useUpdateFindingStatusMutation,
} from '../hooks/useFinSightQueries';
import type {
  AwsService,
  FindingSortField,
  FindingStatus,
  RuleId,
  Severity,
  SortDirection,
} from '../types';
import { Card } from '../components/ui/card';
import { Input, Skeleton } from '../components/ui/input';
import { Button } from '../components/ui/button';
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
  SeverityLabel,
} from '../components/shared/StatusIndicators';
import { SavingsAuditDisclosure } from '../components/shared/SavingsAuditDisclosure';
import { formatCurrency, formatDateShort } from '../lib/utils';

const PAGE_SIZE = 6;

const SERVICES: (AwsService | 'all')[] = ['all', 'EC2', 'EBS', 'VPC', 'RDS', 'S3'];

const SEVERITIES: (Severity | 'all')[] = ['all', 'critical', 'high', 'medium', 'low'];
const STATUSES: (FindingStatus | 'all')[] = ['all', 'open', 'accepted', 'ignored', 'resolved'];
const DEFAULT_REGIONS = ['all', 'us-east-1', 'us-west-2', 'eu-west-1'];
const RULES: { id: RuleId | 'all'; label: string }[] = [
  { id: 'all', label: 'All Rules' },
  { id: 'ec2_idle', label: 'ec2_idle · Idle EC2' },
  { id: 'ec2_stopped_with_volumes', label: 'ec2_stopped_with_volumes · Stopped EC2' },
  { id: 'ebs_unattached', label: 'ebs_unattached · Unattached EBS' },
  { id: 'eip_unassociated', label: 'eip_unassociated · Idle Elastic IP' },
  { id: 'snapshot_old', label: 'snapshot_old · Stale Snapshot' },
  { id: 'rds_idle', label: 'rds_idle · Idle RDS' },
];

interface SavedFilterPreset {
  id: string;
  label: string;
  search: string;
  severity: Severity | 'all';
  service: AwsService | 'all';
  region: string;
  status: FindingStatus | 'all';
  ruleId: RuleId | 'all';
}

const DEFAULT_PRESETS: SavedFilterPreset[] = [
  {
    id: 'preset-all',
    label: 'All Findings',
    search: '',
    severity: 'all',
    service: 'all',
    region: 'all',
    status: 'all',
    ruleId: 'all',
  },
  {
    id: 'preset-critical-open',
    label: 'Critical & Open',
    search: '',
    severity: 'critical',
    service: 'all',
    region: 'all',
    status: 'open',
    ruleId: 'all',
  },
  {
    id: 'preset-ebs',
    label: 'EBS Storage Quick Wins',
    search: '',
    severity: 'all',
    service: 'EBS',
    region: 'all',
    status: 'open',
    ruleId: 'all',
  },
];

const CUSTOM_PRESETS_STORAGE_KEY = 'finsight.findings.presets.v1';
const VALID_SERVICES = new Set<string>(['EC2', 'EBS', 'RDS', 'EIP', 'S3']);

function parseServiceParam(raw: string | null): AwsService | 'all' {
  if (!raw) return 'all';
  const normalized = raw.trim().toUpperCase();
  if (VALID_SERVICES.has(normalized)) return normalized as AwsService;
  return 'all';
}

function loadSavedPresets(): SavedFilterPreset[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return DEFAULT_PRESETS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PRESETS;
    const custom = parsed.filter(
      (p): p is SavedFilterPreset =>
        p && typeof p.id === 'string' && typeof p.label === 'string' && !DEFAULT_PRESETS.some((d) => d.id === p.id)
    );
    return [...DEFAULT_PRESETS, ...custom];
  } catch {
    return DEFAULT_PRESETS;
  }
}

export function FindingsPage() {
  const { accountId, region, setRegion } = useAccount();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [search, setSearch] = React.useState(searchParams.get('q') ?? '');
  const [severity, setSeverity] = React.useState<Severity | 'all'>('all');
  const [service, setService] = React.useState<AwsService | 'all'>(() =>
    parseServiceParam(searchParams.get('service'))
  );
  const [status, setStatus] = React.useState<FindingStatus | 'all'>('all');
  const [ruleId, setRuleId] = React.useState<RuleId | 'all'>('all');

  const [sortField, setSortField] = React.useState<FindingSortField>('savings');
  const [sortDirection, setSortDirection] = React.useState<SortDirection>('desc');
  const [page, setPage] = React.useState(1);

  const [presets, setPresets] = React.useState<SavedFilterPreset[]>(() => loadSavedPresets());
  const [activePresetId, setActivePresetId] = React.useState<string>('preset-all');
  const [newPresetName, setNewPresetName] = React.useState('');

  const updateStatus = useUpdateFindingStatusMutation();

  React.useEffect(() => {
    const q = searchParams.get('q');
    const svc = searchParams.get('service');
    if (q !== null) setSearch(q);
    if (svc !== null) setService(parseServiceParam(svc));
  }, [searchParams]);

  const { data: pagedResult, isLoading, isError, error, refetch } = useFindingsQuery({
    accountId,
    search,
    severity,
    service,
    region,
    status,
    ruleId,
    sort: { field: sortField, dir: sortDirection },
    page,
    pageSize: PAGE_SIZE,
  });

  // Separate unpaged total query for full matching open/accepted savings summary
  const { data: allMatching } = useFindingsQuery({
    accountId,
    search,
    severity,
    service,
    region,
    status,
    ruleId,
    page: 1,
    pageSize: 200,
  });

  React.useEffect(() => {
    setPage(1);
  }, [accountId, search, severity, service, region, status, ruleId]);

  const pagedItems = pagedResult?.items ?? [];
  const totalMatching = pagedResult?.total ?? 0;
  const safePage = pagedResult?.page ?? page;
  const totalPages = Math.max(1, Math.ceil(totalMatching / PAGE_SIZE));

  const availableRegions = React.useMemo(() => {
    const set = new Set<string>(DEFAULT_REGIONS);
    if (region && region !== 'all') set.add(region);
    for (const item of allMatching?.items ?? pagedItems) {
      if (item.region) set.add(item.region);
    }
    return ['all', ...Array.from(set).filter((r) => r !== 'all').sort()];
  }, [region, allMatching, pagedItems]);

  const handleSort = (key: FindingSortField) => {
    if (sortField === key) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(key);
      setSortDirection('desc');
    }
    setPage(1);
  };

  const resetFilters = () => {
    setSearch('');
    setSeverity('all');
    setService('all');
    setRegion('all');
    setStatus('all');
    setRuleId('all');
    setActivePresetId('preset-all');
    setSearchParams({});
  };

  const applyPreset = (preset: SavedFilterPreset) => {
    setActivePresetId(preset.id);
    setSearch(preset.search);
    setSeverity(preset.severity);
    setService(preset.service);
    setRegion(preset.region);
    setStatus(preset.status);
    setRuleId(preset.ruleId);
  };

  const saveCurrentPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newPresetName.trim();
    if (!label) return;
    const id = `preset-custom-${Date.now()}`;
    const created: SavedFilterPreset = {
      id,
      label,
      search,
      severity,
      service,
      region,
      status,
      ruleId,
    };
    setPresets((prev) => {
      const next = [...prev, created];
      try {
        const customOnly = next.filter((p) => !DEFAULT_PRESETS.some((d) => d.id === p.id));
        window.localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(customOnly));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
    setActivePresetId(id);
    setNewPresetName('');
  };

  const totalFilteredSavings = React.useMemo(
    () =>
      (allMatching?.items ?? []).reduce(
        (sum, f) => sum + (f.status === 'ignored' || f.status === 'resolved' ? 0 : f.savings.monthlyUsd),
        0
      ),
    [allMatching]
  );

  const renderSortIcon = (key: FindingSortField) => {
    if (sortField !== key) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-fs-teal-deep dark:text-fs-teal" />
    ) : (
      <ArrowDown className="h-3 w-3 text-fs-teal-deep dark:text-fs-teal" />
    );
  };

  const hasFilters = Boolean(
    search || severity !== 'all' || service !== 'all' || region !== 'all' || status !== 'all' || ruleId !== 'all'
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between border-b border-fs-border pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fs-ink">
            Findings
          </h1>
          <p className="mt-1 text-xs text-fs-ink-muted">
            {totalMatching} matching records ·{' '}
            <span className="font-mono font-semibold text-fs-teal-deep dark:text-fs-teal tabular-nums">
              {formatCurrency(totalFilteredSavings)}/mo
            </span>{' '}
            estimated open/accepted savings (not realized)
          </p>
        </div>
        {hasFilters && (
          <Button variant="outline" size="sm" onClick={resetFilters}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Filters
          </Button>
        )}
      </div>

      {/* Saved Filter Views Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-fs-ink-muted">
            <Bookmark className="h-3.5 w-3.5" />
            Saved views (browser-local):
          </span>
          {presets.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`h-8 rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal cursor-pointer whitespace-nowrap ${
                  active
                    ? 'border-fs-teal-deep bg-fs-teal-deep text-white dark:text-[#0B1220]'
                    : 'border-fs-border bg-fs-surface text-fs-ink hover:bg-fs-surface-subtle'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={saveCurrentPreset} className="flex items-center gap-2">
          <Input
            aria-label="Save current filter view name"
            placeholder="Name current filter..."
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            className="h-8 w-44 text-xs"
          />
          <Button type="submit" variant="secondary" size="sm" className="h-8" disabled={!newPresetName.trim()}>
            Save View
          </Button>
        </form>
      </div>

      {/* Filters Toolbar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-7">
          <div className="relative sm:col-span-2 xl:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fs-ink-muted" />
            <Input
              aria-label="Filter findings by text or resource ID"
              placeholder="Search finding, resource ID, or name..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setActivePresetId('');
              }}
              className="h-9 pl-8 text-xs"
            />
          </div>

          <Select
            value={severity}
            onValueChange={(v) => {
              setSeverity(v as Severity | 'all');
              setActivePresetId('');
            }}
          >
            <SelectTrigger aria-label="Filter by severity" className="h-9 text-xs">
              <SelectValue placeholder="Severity" />
            </SelectTrigger>
            <SelectContent>
              {SEVERITIES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s === 'all' ? 'All Severities' : s.charAt(0).toUpperCase() + s.slice(1)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={service}
            onValueChange={(v) => {
              setService(v as AwsService | 'all');
              setActivePresetId('');
            }}
          >
            <SelectTrigger aria-label="Filter by AWS service" className="h-9 text-xs">
              <SelectValue placeholder="AWS Service" />
            </SelectTrigger>
            <SelectContent>
              {SERVICES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s === 'all' ? 'All Services' : s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={region}
            onValueChange={(v) => {
              setRegion(v);
              setActivePresetId('');
            }}
          >
            <SelectTrigger aria-label="Filter by AWS region" className="h-9 text-xs">
              <SelectValue placeholder="Region" />
            </SelectTrigger>
            <SelectContent>
              {availableRegions.map((r) => (
                <SelectItem key={r} value={r}>
                  {r === 'all' ? 'All Regions' : r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v as FindingStatus | 'all');
              setActivePresetId('');
            }}
          >
            <SelectTrigger aria-label="Filter by status" className="h-9 text-xs">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {st === 'all' ? 'All Statuses' : st.charAt(0).toUpperCase() + st.slice(1)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={ruleId}
            onValueChange={(v) => {
              setRuleId(v as RuleId | 'all');
              setActivePresetId('');
            }}
          >
            <SelectTrigger aria-label="Filter by detection rule" className="h-9 text-xs">
              <SelectValue placeholder="Rule" />
            </SelectTrigger>
            <SelectContent>
              {RULES.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {/* Table Area */}
      {isLoading ? (
        <Card className="p-4 space-y-3" aria-busy="true">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </Card>
      ) : isError ? (
        <ErrorStateCard
          error={error}
          title="Unable to fetch findings"
          onRetry={() => refetch()}
        />
      ) : pagedItems.length === 0 ? (
        <EmptyStateCard
          title="No findings match the selected filters"
          description="Try clearing one or more filters or switching the active AWS account."
          actionLabel="Reset Filters"
          onAction={resetFilters}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-fs-border bg-fs-surface-subtle/65 text-[11px] font-semibold text-fs-ink-muted">
                  <th className="px-3 py-3">Finding</th>
                  <th className="px-2.5 py-3 whitespace-nowrap">Service</th>
                  <th className="px-2.5 py-3 whitespace-nowrap">Resource ID</th>
                  <th className="px-2.5 py-3 whitespace-nowrap">Region</th>
                  <th className="px-2.5 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('severity')}
                      className="inline-flex items-center gap-1 hover:text-fs-ink cursor-pointer"
                    >
                      <span>Severity</span>
                      {renderSortIcon('severity')}
                    </button>
                  </th>
                  <th className="px-2.5 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('savings')}
                      className="inline-flex items-center justify-end gap-1 hover:text-fs-ink cursor-pointer"
                    >
                      <span>Est. Savings (Not Realized)</span>
                      {renderSortIcon('savings')}
                    </button>
                  </th>
                  <th className="px-2.5 py-3 whitespace-nowrap">Status</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('detectedAt')}
                      className="inline-flex items-center justify-end gap-1 hover:text-fs-ink cursor-pointer"
                    >
                      <span>Detected</span>
                      {renderSortIcon('detectedAt')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-fs-border-subtle">
                {pagedItems.map((finding) => (
                  <tr
                    key={finding.id}
                    onClick={() => navigate(`/app/findings/${finding.id}`)}
                    className="align-top transition-colors hover:bg-fs-surface-subtle/50 cursor-pointer"
                  >
                    <td className="px-3 py-2.5 max-w-[235px]">
                      <Link
                        to={`/app/findings/${finding.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium text-fs-ink hover:text-fs-teal-deep hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal rounded dark:hover:text-fs-teal line-clamp-1"
                      >
                        {finding.title}
                      </Link>
                      <p className="text-[11px] text-fs-ink-muted truncate">
                        {finding.ruleName} · {finding.resourceName ?? finding.resourceType}
                      </p>
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap text-fs-ink">
                      {finding.awsService}
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap font-mono text-[11px] text-fs-ink">
                      {finding.resourceId}
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap font-mono text-[11px] text-fs-ink-muted">
                      {finding.region}
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <SeverityLabel severity={finding.severity} />
                    </td>
                    <td className="px-2.5 py-2.5 min-w-[175px]">
                      <SavingsAuditDisclosure finding={finding} compact />
                    </td>
                    <td
                      className="px-2.5 py-2.5 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Select
                        value={finding.status}
                        onValueChange={(val) =>
                          updateStatus.mutate({ id: finding.id, status: val as FindingStatus })
                        }
                        disabled={
                          updateStatus.isPending && updateStatus.variables?.id === finding.id
                        }
                      >
                        <SelectTrigger
                          aria-label={`Change status for ${finding.resourceId}`}
                          className="h-8 w-[104px] text-[11px]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="open">Open</SelectItem>
                          <SelectItem value="accepted">Accepted</SelectItem>
                          <SelectItem value="ignored">Ignored</SelectItem>
                          <SelectItem value="resolved">Resolved</SelectItem>
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-right text-fs-ink-muted tabular-nums">
                      {formatDateShort(finding.detectedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-fs-border px-4 py-3 text-xs text-fs-ink-muted">
            <span className="tabular-nums">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, totalMatching)} of{' '}
              {totalMatching} findings
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </Button>
              <span className="tabular-nums px-1">
                Page {safePage} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
