import type { AwsService, Finding, FindingQuery, FindingSortField, Paged, SortDirection } from '../types';

const FINDING_SERVICES = new Set<string>(['EC2', 'EBS', 'VPC', 'RDS', 'S3']);

export function parseFindingServiceParam(raw: string | null): AwsService | 'all' {
  if (!raw) return 'all';
  const normalized = raw.trim().toUpperCase();
  // Costs previously deep-linked VPC spend as ?service=EIP; findings use AwsService "VPC".
  if (normalized === 'EIP') return 'VPC';
  if (FINDING_SERVICES.has(normalized)) return normalized as AwsService;
  return 'all';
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
