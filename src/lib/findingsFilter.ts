import type {
  AwsService,
  Finding,
  FindingQuery,
  FindingSortField,
  Paged,
  RuleId,
  SortDirection,
} from '../types';

/**
 * Canonical AWS service filter values aligned with `AwsService` across
 * `src/types/index.ts`, `src/api/openapi.types.ts`, and `backend/app/schemas/finsight.py`.
 * Elastic IP findings (`ruleId: 'eip_unassociated'`) are classified under `VPC`.
 */
export const CANONICAL_AWS_SERVICES: readonly AwsService[] = ['EC2', 'EBS', 'VPC', 'RDS', 'S3'];

export const CANONICAL_RULE_IDS: readonly RuleId[] = [
  'ec2_idle',
  'ec2_stopped_with_volumes',
  'ebs_unattached',
  'eip_unassociated',
  'snapshot_old',
  'rds_idle',
];

const CANONICAL_SERVICE_SET = new Set<string>(CANONICAL_AWS_SERVICES);
const CANONICAL_RULE_SET = new Set<string>(CANONICAL_RULE_IDS);

export interface NormalizedFindingFilterParams {
  service: AwsService | 'all';
  ruleId: RuleId | 'all';
}

export function parseCanonicalService(raw: string | null | undefined): AwsService | 'all' {
  if (!raw) return 'all';
  const normalized = raw.trim().toUpperCase();
  if (CANONICAL_SERVICE_SET.has(normalized)) {
    return normalized as AwsService;
  }
  return 'all';
}

export function parseFindingServiceParam(raw: string | null): AwsService | 'all' {
  if (raw && raw.trim().toUpperCase() === 'EIP') return 'VPC';
  return parseCanonicalService(raw);
}

export function parseCanonicalRuleId(raw: string | null | undefined): RuleId | 'all' {
  if (!raw) return 'all';
  const normalized = raw.trim().toLowerCase();
  if (CANONICAL_RULE_SET.has(normalized)) {
    return normalized as RuleId;
  }
  return 'all';
}

/**
 * Normalize URL query params or saved filter presets into canonical API filter values.
 *
 * - Canonical services (`EC2`, `EBS`, `VPC`, `RDS`, `S3`) pass through unchanged.
 * - Legacy `service=EIP` links/presets explicitly narrow to `service='VPC'` +
 *   `ruleId='eip_unassociated'` instead of silently widening to all VPC findings or
 *   sending an invalid `EIP` enum value to the backend API (which returns HTTP 422).
 * - If `service=EIP` conflicts with an explicitly selected non-EIP `ruleId`, `service`
 *   resets to `'all'` rather than conflating distinct rules.
 */
export function normalizeFindingsServiceAndRule(input: {
  service?: string | null;
  ruleId?: string | null;
}): NormalizedFindingFilterParams {
  const rawService = input.service?.trim().toUpperCase() ?? '';
  const parsedRule = parseCanonicalRuleId(input.ruleId);

  if (rawService === 'EIP') {
    if (parsedRule === 'all' || parsedRule === 'eip_unassociated') {
      return { service: 'VPC', ruleId: 'eip_unassociated' };
    }
    return { service: 'all', ruleId: parsedRule };
  }

  return {
    service: parseCanonicalService(rawService),
    ruleId: parsedRule,
  };
}

/**
 * Map a Cost Explorer service label to a canonical Findings drill-down filter.
 * Returns `null` when no unambiguous canonical finding service matches.
 */
export function mapCostServiceToFindingFilter(
  costService: string
): { service: AwsService; ruleId?: RuleId } | null {
  const normalized = costService.trim().toUpperCase();
  if (!normalized) return null;

  if (normalized === 'AMAZON ELASTIC COMPUTE CLOUD - COMPUTE' || normalized === 'AMAZON EC2' || normalized === 'EC2') {
    return { service: 'EC2' };
  }
  if (normalized === 'AMAZON RELATIONAL DATABASE SERVICE' || normalized === 'AMAZON RDS' || normalized === 'RDS') {
    return { service: 'RDS' };
  }
  if (normalized === 'AMAZON EBS' || normalized === 'EBS') {
    return { service: 'EBS' };
  }
  if (
    normalized === 'AMAZON VIRTUAL PRIVATE CLOUD' ||
    normalized === 'AMAZON VPC' ||
    normalized === 'VPC'
  ) {
    return { service: 'VPC' };
  }
  if (
    normalized === 'AMAZON SIMPLE STORAGE SERVICE' ||
    normalized === 'AMAZON S3' ||
    normalized === 'S3'
  ) {
    return { service: 'S3' };
  }
  if (normalized === 'ELASTIC IP' || normalized === 'EIP') {
    return { service: 'VPC', ruleId: 'eip_unassociated' };
  }
  return null;
}

export function buildFindingsDrilldownUrl(costService: string): string {
  const mapped = mapCostServiceToFindingFilter(costService);
  if (!mapped) return '/app/findings';
  const params = new URLSearchParams();
  params.set('service', mapped.service);
  if (mapped.ruleId) {
    params.set('rule', mapped.ruleId);
  }
  return `/app/findings?${params.toString()}`;
}

const SEVERITY_RANK: Record<Finding['severity'], number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function filterFindings(
  findings: Finding[],
  params: Omit<FindingQuery, 'page' | 'pageSize' | 'sort'>
): Finding[] {
  const query = (params.search ?? '').trim().toLowerCase();

  return findings.filter((item) => {
    if (params.accountId && item.accountId !== params.accountId) {
      return false;
    }
    if (params.severity && params.severity !== 'all' && item.severity !== params.severity) {
      return false;
    }
    if (params.service && params.service !== 'all' && item.awsService !== params.service) {
      return false;
    }
    if (params.region && params.region !== 'all' && item.region !== params.region) {
      return false;
    }
    if (params.status && params.status !== 'all' && item.status !== params.status) {
      return false;
    }
    if (params.ruleId && params.ruleId !== 'all' && item.ruleId !== params.ruleId) {
      return false;
    }
    if (query) {
      const haystack = [
        item.title,
        item.resourceId,
        item.resourceName ?? '',
        item.awsService,
        item.region,
        item.ruleName,
        item.ruleId,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

export function sortFindings(
  findings: Finding[],
  field: FindingSortField,
  dir: SortDirection
): Finding[] {
  const factor = dir === 'asc' ? 1 : -1;
  return [...findings].sort((a, b) => {
    switch (field) {
      case 'savings':
        return (a.savings.monthlyUsd - b.savings.monthlyUsd) * factor;
      case 'severity':
        return (SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]) * factor;
      case 'detectedAt':
        return (
          (new Date(a.detectedAt).getTime() - new Date(b.detectedAt).getTime()) * factor
        );
      default:
        return 0;
    }
  });
}

export function queryFindings(findings: Finding[], q: FindingQuery): Paged<Finding> {
  const filtered = filterFindings(findings, q);
  const sortField = q.sort?.field ?? 'savings';
  const sortDir = q.sort?.dir ?? 'desc';
  const sorted = sortFindings(filtered, sortField, sortDir);

  const pageSize = Math.max(1, q.pageSize);
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(Math.max(1, q.page), totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    items: sorted.slice(start, start + pageSize),
    total: sorted.length,
    page: safePage,
    pageSize,
  };
}
