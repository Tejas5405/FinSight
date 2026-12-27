import type {
  CostChange,
  CostSummary,
  DailyCost,
  Finding,
  FindingStatus,
  RuleId,
  SavingsEstimate,
  Severity,
} from '../types';

export const HOURS_PER_MONTH = 730;

/**
 * Deterministic AWS monthly savings calculators.
 * AI must never compute savings — all dollar amounts derive from documented unit rates.
 */
export function calculateEc2IdleSavings(hourlyRateUsd: number): number {
  if (hourlyRateUsd < 0) throw new Error('Hourly rate cannot be negative');
  return roundUsd(hourlyRateUsd * HOURS_PER_MONTH);
}

export function calculateEc2RightsizingSavings(
  currentHourlyUsd: number,
  recommendedHourlyUsd: number
): number {
  if (currentHourlyUsd < 0 || recommendedHourlyUsd < 0) {
    throw new Error('Hourly rates cannot be negative');
  }
  return roundUsd(Math.max(0, currentHourlyUsd - recommendedHourlyUsd) * HOURS_PER_MONTH);
}

export function calculateUnattachedEbsSavings(
  sizeGb: number,
  ratePerGbMonthUsd: number,
  provisionedIopsCostUsd = 0
): number {
  if (sizeGb < 0 || ratePerGbMonthUsd < 0 || provisionedIopsCostUsd < 0) {
    throw new Error('Volume metrics cannot be negative');
  }
  return roundUsd(sizeGb * ratePerGbMonthUsd + provisionedIopsCostUsd);
}

export function calculateGp2ToGp3Savings(
  sizeGb: number,
  gp2RatePerGb = 0.10,
  gp3RatePerGb = 0.08
): number {
  if (sizeGb < 0) throw new Error('Volume size cannot be negative');
  return roundUsd(Math.max(0, gp2RatePerGb - gp3RatePerGb) * sizeGb);
}

export function calculateUnassociatedEipSavings(unattachedHours = HOURS_PER_MONTH): number {
  const hourlyEipRate = 0.005;
  if (unattachedHours < 0) throw new Error('Hours cannot be negative');
  return roundUsd(hourlyEipRate * unattachedHours);
}

export function calculateRdsSavings(
  currentHourlyUsd: number,
  targetHourlyUsd: number,
  azNodeMultiplier: 1 | 2 = 1
): number {
  if (currentHourlyUsd < 0 || targetHourlyUsd < 0) {
    throw new Error('RDS rates cannot be negative');
  }
  // Note: AWS Pricing API Multi-AZ catalog rates already include both AZ nodes (pass 1).
  // Pass 2 only when deriving Multi-AZ total from single-AZ per-node rates.
  return roundUsd(
    Math.max(0, currentHourlyUsd - targetHourlyUsd) * HOURS_PER_MONTH * azNodeMultiplier
  );
}

export function calculateStaleSnapshotSavings(
  curAttributedIncrementalGb: number,
  ratePerGbMonthUsd = 0.05
): number {
  if (curAttributedIncrementalGb < 0 || ratePerGbMonthUsd < 0) {
    throw new Error('Snapshot storage metrics cannot be negative');
  }
  return roundUsd(curAttributedIncrementalGb * ratePerGbMonthUsd);
}

export function roundUsd(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function summarizeOpenFindings(findings: Finding[]): {
  potentialMonthlySavings: number;
  openFindingsCount: number;
  criticalFindingsCount: number;
} {
  let potentialMonthlySavings = 0;
  let openFindingsCount = 0;
  let criticalFindingsCount = 0;

  for (const finding of findings) {
    if (finding.status === 'open' || finding.status === 'accepted') {
      potentialMonthlySavings += finding.savings.monthlyUsd;
    }
    if (finding.status === 'open') {
      openFindingsCount += 1;
      if (finding.severity === 'critical') {
        criticalFindingsCount += 1;
      }
    }
  }

  return {
    potentialMonthlySavings: roundUsd(potentialMonthlySavings),
    openFindingsCount,
    criticalFindingsCount,
  };
}

export function groupSavingsByRule(
  findings: Finding[]
): { ruleId: RuleId; ruleName: string; savings: number; count: number }[] {
  const map = new Map<RuleId, { ruleId: RuleId; ruleName: string; savings: number; count: number }>();

  for (const f of findings) {
    if (f.status === 'ignored' || f.status === 'resolved') continue;
    const existing = map.get(f.ruleId);
    if (existing) {
      existing.savings = roundUsd(existing.savings + f.savings.monthlyUsd);
      existing.count += 1;
    } else {
      map.set(f.ruleId, {
        ruleId: f.ruleId,
        ruleName: f.ruleName,
        savings: roundUsd(f.savings.monthlyUsd),
        count: 1,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.savings - a.savings);
}

export function groupFindingsBySeverity(
  findings: Finding[],
  includedStatuses: FindingStatus[] = ['open', 'accepted']
): { severity: Severity; label: string; count: number }[] {
  const counts: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };

  for (const f of findings) {
    if (includedStatuses.includes(f.status)) {
      counts[f.severity] += 1;
    }
  }

  return [
    { severity: 'critical', label: 'Critical', count: counts.critical },
    { severity: 'high', label: 'High', count: counts.high },
    { severity: 'medium', label: 'Medium', count: counts.medium },
    { severity: 'low', label: 'Low', count: counts.low },
  ];
}

export interface DailyChartRow {
  date: string;
  total: number | null;
  EC2: number | null;
  RDS: number | null;
  EBS: number | null;
  S3: number | null;
  VPC: number | null;
  hasMissingData: boolean;
}

/**
 * Aggregates normalized DailyCost records into per-date chart points while
 * strictly preserving null (missing Cost Explorer sync) distinct from $0.00 spend.
 */
export function aggregateDailyCosts(daily: DailyCost[]): DailyChartRow[] {
  const byDate = new Map<
    string,
    { row: DailyChartRow; totalKnown: number; hasKnownValue: boolean }
  >();

  for (const row of daily) {
    let bucket = byDate.get(row.date);
    if (!bucket) {
      bucket = {
        row: {
          date: row.date,
          total: 0,
          EC2: null,
          RDS: null,
          EBS: null,
          S3: null,
          VPC: null,
          hasMissingData: false,
        },
        totalKnown: 0,
        hasKnownValue: false,
      };
      byDate.set(row.date, bucket);
    }

    if (row.usd === null || row.service === 'Unavailable') {
      bucket.row.hasMissingData = true;
    } else {
      bucket.totalKnown += row.usd;
      bucket.hasKnownValue = true;
    }

    const svc = row.service;
    if (svc === 'EC2' || svc === 'RDS' || svc === 'EBS' || svc === 'S3' || svc === 'VPC') {
      bucket.row[svc] = row.usd;
    }
  }

  for (const bucket of byDate.values()) {
    if (!bucket.hasKnownValue || bucket.row.hasMissingData) {
      bucket.row.total = null;
    } else {
      bucket.row.total = roundUsd(bucket.totalKnown);
    }
  }

  return Array.from(byDate.values())
    .map((b) => b.row)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function deriveCostChanges(summary: Pick<CostSummary, 'byService' | 'previous'>): CostChange[] {
  const prevMap = new Map<string, number>();
  for (const item of summary.previous?.byService ?? []) {
    prevMap.set(item.service, item.usd);
  }

  return summary.byService
    .map((svc) => ({
      service: svc.service,
      deltaUsd: roundUsd(svc.usd - (prevMap.get(svc.service) ?? svc.previousUsd ?? 0)),
    }))
    .sort((a, b) => Math.abs(b.deltaUsd) - Math.abs(a.deltaUsd));
}

export interface SavingsAuditDetails {
  formula: string;
  inputsSummary: string[];
  pricingSource: string;
  retrievedAt: string;
  confidence: SavingsEstimate['confidence'];
  limitations: string[];
}

export function deriveSavingsAuditDetails(finding: Finding): SavingsAuditDetails {
  const inputsSummary = Object.entries(finding.savings.inputs).map(
    ([key, val]) => `${key}: ${val}`
  );

  return {
    formula: finding.savings.formula,
    inputsSummary,
    pricingSource: finding.savings.priceSource,
    retrievedAt: finding.savings.priceRetrievedAt,
    confidence: finding.savings.confidence,
    limitations: finding.savings.limitations,
  };
}
