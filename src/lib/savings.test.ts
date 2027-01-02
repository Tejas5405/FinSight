import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateDailyCosts,
  calculateEc2IdleSavings,
  calculateEc2RightsizingSavings,
  calculateGp2ToGp3Savings,
  calculateRdsSavings,
  calculateStaleSnapshotSavings,
  calculateUnassociatedEipSavings,
  calculateUnattachedEbsSavings,
  deriveCostChanges,
  deriveSavingsAuditDetails,
  groupFindingsBySeverity,
  groupSavingsByRule,
  summarizeOpenFindings,
} from './savings';
import { parseFindingServiceParam, queryFindings } from './findingsFilter';
import type { CostSummary, DailyCost, Finding } from '../types';

test('EC2 idle instance savings uses 730 hours/month deterministically', () => {
  assert.equal(calculateEc2IdleSavings(0.192), 140.16);
  assert.equal(calculateEc2IdleSavings(0), 0);
});

test('EC2 rightsizing savings clamps negative deltas to zero', () => {
  assert.equal(calculateEc2RightsizingSavings(0.384, 0.192), 140.16);
  assert.equal(calculateEc2RightsizingSavings(0.1, 0.2), 0);
});

test('EBS unattached and gp2-to-gp3 formulas compute exact monthly figures', () => {
  assert.equal(calculateUnattachedEbsSavings(500, 0.1), 50);
  assert.equal(calculateUnattachedEbsSavings(1000, 0.08, 32.5), 112.5);
  assert.equal(calculateGp2ToGp3Savings(2000), 40);
});

test('Unassociated EIP, RDS, and stale snapshot formulas are deterministic', () => {
  assert.equal(calculateUnassociatedEipSavings(), 3.65);
  // Single-AZ node rate * 2 AZs vs Multi-AZ catalog rate * 1 both equal $1,051.20 without double-multiplying
  assert.equal(calculateRdsSavings(0.58, 0.29, 2), 423.4);
  assert.equal(calculateRdsSavings(1.92, 0.48), 1051.2);
  assert.equal(calculateStaleSnapshotSavings(1200), 60);
});

const sampleFindings: Finding[] = [
  {
    id: 'f-1',
    scanId: 'scn-1',
    accountId: 'acc-1',
    title: 'Idle m6i.xlarge instance',
    ruleId: 'ec2_idle',
    ruleName: 'Idle EC2 Instance',
    awsService: 'EC2',
    resourceId: 'i-0abc111',
    resourceName: 'worker-idle',
    resourceType: 'm6i.xlarge',
    region: 'us-east-1',
    severity: 'critical',
    status: 'open',
    currentMonthlyCost: 140.16,
    detectedAt: '2026-12-20T10:00:00Z',
    tags: {},
    evidence: [],
    utilizationSeries: [],
    savings: {
      monthlyUsd: 140.16,
      formula: '0.192 * 730',
      inputs: { instanceType: 'm6i.xlarge', hourlyRateUsd: 0.192, hoursPerMonth: 730 },
      priceSource: 'AWS On-Demand',
      priceRetrievedAt: '2026-12-26T08:00:00Z',
      confidence: 'high',
      limitations: ['Assumes On-Demand Linux billing at 730 hours/month.'],
    },
    explanation: {
      text: 'Idle batch worker with < 2% CPU.',
      generatedAt: '2026-12-26T08:00:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'f-2',
    scanId: 'scn-1',
    accountId: 'acc-1',
    title: 'Unassociated EIP',
    ruleId: 'eip_unassociated',
    ruleName: 'Unassociated Elastic IP',
    awsService: 'VPC',
    resourceId: 'eipalloc-222',
    resourceName: 'legacy-nat-ip',
    resourceType: 'VPC EIP',
    region: 'us-west-2',
    severity: 'low',
    status: 'resolved',
    currentMonthlyCost: 3.65,
    detectedAt: '2026-12-18T10:00:00Z',
    tags: {},
    evidence: [],
    utilizationSeries: [],
    savings: {
      monthlyUsd: 3.65,
      formula: '0.005 * 730',
      inputs: { hourlyRateUsd: 0.005, hoursPerMonth: 730 },
      priceSource: 'AWS VPC',
      priceRetrievedAt: '2026-12-26T08:00:00Z',
      confidence: 'high',
      limitations: ['Verify DNS A-records before release.'],
    },
    explanation: {
      text: 'Detached public IPv4 address.',
      generatedAt: '2026-12-26T08:00:00Z',
      model: 'gemini-2.5-flash',
    },
  },
];

test('summarizeOpenFindings and grouping helpers aggregate accurately', () => {
  const summary = summarizeOpenFindings(sampleFindings);
  assert.equal(summary.potentialMonthlySavings, 140.16);
  assert.equal(summary.openFindingsCount, 1);
  assert.equal(summary.criticalFindingsCount, 1);

  const byRule = groupSavingsByRule(sampleFindings);
  assert.equal(byRule.length, 1);
  assert.equal(byRule[0].ruleId, 'ec2_idle');

  const bySeverity = groupFindingsBySeverity(sampleFindings);
  assert.equal(bySeverity.find((s) => s.severity === 'critical')?.count, 1);
  assert.equal(bySeverity.find((s) => s.severity === 'low')?.count, 0);
});

test('parseFindingServiceParam accepts VPC deep links and maps legacy EIP aliases', () => {
  assert.equal(parseFindingServiceParam('VPC'), 'VPC');
  assert.equal(parseFindingServiceParam('vpc'), 'VPC');
  assert.equal(parseFindingServiceParam('EIP'), 'VPC');
  assert.equal(parseFindingServiceParam('eip'), 'VPC');
  assert.equal(parseFindingServiceParam('EC2'), 'EC2');
  assert.equal(parseFindingServiceParam('not-a-service'), 'all');
  assert.equal(parseFindingServiceParam(null), 'all');
});

test('queryFindings filters, sorts, and paginates deterministically', () => {
  const filtered = queryFindings(sampleFindings, {
    search: 'eipalloc',
    page: 1,
    pageSize: 10,
  });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].id, 'f-2');

  const sortedPaged = queryFindings(sampleFindings, {
    sort: { field: 'savings', dir: 'asc' },
    page: 1,
    pageSize: 1,
  });
  assert.equal(sortedPaged.total, 2);
  assert.equal(sortedPaged.items.length, 1);
  assert.equal(sortedPaged.items[0].id, 'f-2');
});

test('deriveSavingsAuditDetails exposes deterministic formula, inputs, source, timestamp, and limitations', () => {
  const details = deriveSavingsAuditDetails(sampleFindings[0]);
  assert.equal(details.formula, '0.192 * 730');
  assert.equal(details.pricingSource, 'AWS On-Demand');
  assert.equal(details.retrievedAt, '2026-12-26T08:00:00Z');
  assert.equal(details.confidence, 'high');
  assert.ok(details.inputsSummary.some((line) => line.includes('m6i.xlarge')));
  assert.ok(details.limitations[0].includes('730 hours/month'));
});

test('aggregateDailyCosts preserves null missing data separately from explicit $0.00 spend', () => {
  const rows: DailyCost[] = [
    { date: '12-24', service: 'EC2', usd: 0 },
    { date: '12-24', service: 'RDS', usd: 0 },
    { date: '12-25', service: 'EC2', usd: 120.5 },
    { date: '12-25', service: 'RDS', usd: 80.25 },
    { date: '12-26', service: 'EC2', usd: null },
    { date: '12-26', service: 'RDS', usd: null },
  ];
  const agg = aggregateDailyCosts(rows);
  assert.equal(agg[0].total, 0);
  assert.equal(agg[0].hasMissingData, false);
  assert.equal(agg[1].total, 200.75);
  assert.equal(agg[2].total, null);
  assert.equal(agg[2].hasMissingData, true);
});

test('aggregateDailyCosts sums all backend normalized service labels and marks Unavailable as null', () => {
  const rows: DailyCost[] = [
    { date: '12-20', service: 'EC2', usd: 100.0 },
    { date: '12-20', service: 'EBS / Network', usd: 25.5 },
    { date: '12-20', service: 'CloudWatch', usd: 4.25 },
    { date: '12-20', service: 'Unattributed', usd: 1.25 },
    { date: '12-21', service: 'EBS / Network', usd: 30.0 },
    { date: '12-22', service: 'Unavailable', usd: null },
  ];
  const agg = aggregateDailyCosts(rows);
  assert.equal(agg[0].total, 131.0);
  assert.equal(agg[0].hasMissingData, false);
  assert.equal(agg[1].total, 30.0);
  assert.equal(agg[1].hasMissingData, false);
  assert.equal(agg[2].total, null);
  assert.equal(agg[2].hasMissingData, true);
});

test('deriveCostChanges computes signed service cost deltas for waterfall charts', () => {
  const summary: Pick<CostSummary, 'byService' | 'previous'> = {
    byService: [
      { service: 'Amazon EC2', usd: 1200, previousUsd: 1000, changePercent: 20, sharePercent: 60, topResources: [] },
      { service: 'Amazon EBS', usd: 400, previousUsd: 550, changePercent: -27.3, sharePercent: 20, topResources: [] },
    ],
    previous: {
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      totalUsd: 1550,
      byService: [
        { service: 'Amazon EC2', usd: 1000, previousUsd: 1000, changePercent: 0, sharePercent: 64.5, topResources: [] },
        { service: 'Amazon EBS', usd: 550, previousUsd: 550, changePercent: 0, sharePercent: 35.5, topResources: [] },
      ],
    },
  };
  const changes = deriveCostChanges(summary);
  assert.deepEqual(changes, [
    { service: 'Amazon EC2', deltaUsd: 200 },
    { service: 'Amazon EBS', deltaUsd: -150 },
  ]);
});

import { mockFinSightApi } from '../api/mock';

test('askAssistant returns Contract V2 AssistantAnswer with Evidence[] and handles insufficient evidence', async () => {
  const flagged = await mockFinSightApi.askAssistant('Why is this resource flagged?', {
    findingId: 'fnd-1002',
  });
  assert.ok(flagged.text.length > 0);
  assert.ok(Array.isArray(flagged.evidence));
  assert.ok(flagged.evidence.length > 0);
  assert.ok(flagged.generatedAt);

  const spend = await mockFinSightApi.askAssistant('Why did my AWS spending increase?', {
    service: 'Amazon EC2',
    range: { start: '2026-11-27', end: '2026-12-26' },
  });
  assert.ok(spend.text.includes('Amazon EC2'));
  assert.ok(spend.evidence.length > 0);

  const insufficient = await mockFinSightApi.askAssistant('What is the weather in Seattle?', {});
  assert.equal(insufficient.evidence.length, 0);
  assert.match(insufficient.text, /insufficient evidence/i);
});

test('getRemediationPlan and reviewPlan support derived plans and me() returns user identity', async () => {
  const user = await mockFinSightApi.me();
  assert.ok(user?.email);
  assert.equal(user?.mode, 'demo');

  const derived = await mockFinSightApi.getRemediationPlan('fnd-1005');
  assert.ok(derived);
  assert.equal(derived?.findingId, 'fnd-1005');

  const approved = await mockFinSightApi.reviewPlan('fnd-1005', 'approved');
  assert.equal(approved.approval, 'approved');
});

