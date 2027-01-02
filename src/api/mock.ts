import {
  aggregateDailyCosts,
  calculateEc2IdleSavings,
  calculateEc2RightsizingSavings,
  calculateRdsSavings,
  calculateStaleSnapshotSavings,
  calculateUnassociatedEipSavings,
  calculateUnattachedEbsSavings,
  deriveCostChanges,
  groupFindingsBySeverity,
  groupSavingsByRule,
  roundUsd,
  summarizeOpenFindings,
} from '../lib/savings';
import { filterFindings, queryFindings } from '../lib/findingsFilter';
import { READ_ONLY_IAM_POLICY } from '../lib/iamPolicy';
import type {
  ActivityEvent,
  AssistantAnswer,
  AssistantContext,
  AuthUser,
  AwsAccount,
  AwsConnectionVerificationResponse,
  AwsVerifyRequest,
  CostChange,
  CostSummary,
  DailyCost,
  DetectionRuleConfig,
  Evidence,
  Finding,
  FindingExplanation,
  FindingQuery,
  FindingsSummary,
  FindingStatus,
  LoginResult,
  MonthlySpendPoint,
  NotificationItem,
  OverviewSummary,
  Paged,
  PeriodTotals,
  RemediationApproval,
  RemediationPlan,
  RuleId,
  Scan,
  ScanComparison,
  ScanStage,
  ServiceSpendSummary,
  SettingsState,
  UtilizationPoint,
} from '../types';
import { FinSightApiError, type FinSightApi } from './client';

function buildSeries(
  days: number,
  baseCpu: number,
  variance: number,
  networkBase = 1.4,
  iopsBase = 18
): UtilizationPoint[] {
  const points: UtilizationPoint[] = [];
  const start = new Date('2026-12-13T00:00:00Z');
  const hasTelemetry = !(variance === 0 && networkBase === 0 && iopsBase === 0);
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    if (!hasTelemetry) {
      points.push({
        date: d.toISOString().slice(5, 10),
        cpuPercent: null,
        networkMbps: null,
        iops: null,
      });
      continue;
    }
    const wave = Math.sin(i * 0.9) * variance;
    points.push({
      date: d.toISOString().slice(5, 10),
      cpuPercent: Math.max(0.2, Number((baseCpu + wave).toFixed(1))),
      networkMbps: Math.max(0.1, Number((networkBase + wave * 0.3).toFixed(2))),
      iops: Math.max(0, Math.round(iopsBase + wave * 4)),
    });
  }
  return points;
}

const ACCOUNTS: AwsAccount[] = [
  {
    id: 'acc-prod-01',
    accountId: '482910443912',
    name: 'acme-prod-core',
    environment: 'Production',
    primaryRegion: 'us-east-1',
    status: 'mock-dataset',
  },
  {
    id: 'acc-stg-02',
    accountId: '910384712044',
    name: 'acme-staging-platform',
    environment: 'Staging',
    primaryRegion: 'us-west-2',
    status: 'mock-dataset',
  },
  {
    id: 'acc-data-03',
    accountId: '330192847510',
    name: 'acme-shared-analytics',
    environment: 'Shared Services',
    primaryRegion: 'eu-west-1',
    status: 'mock-dataset',
  },
];

const INITIAL_FINDINGS: Finding[] = [
  {
    id: 'fnd-1001',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Idle m6i.2xlarge compute node with <1.8% CPU over 14 days',
    ruleId: 'ec2_idle',
    ruleName: 'Idle EC2 Instance',
    awsService: 'EC2',
    resourceId: 'i-0a94c8e21f7b30912',
    resourceName: 'legacy-ingest-worker-04',
    resourceType: 'm6i.2xlarge',
    region: 'us-east-1',
    severity: 'critical',
    status: 'open',
    currentMonthlyCost: calculateEc2IdleSavings(0.384),
    detectedAt: '2026-12-22T09:15:00Z',
    tags: { team: 'data-platform', env: 'prod', owner: 'm.chen' },
    evidence: [
      { metric: 'CPUUtilization (Avg)', value: '1.4%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 5.0%', window: '14 days', source: 'CloudWatch' },
      { metric: 'CPUUtilization (Max)', value: '3.1%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 15.0%', window: '14 days', source: 'CloudWatch' },
      { metric: 'NetworkIn + NetworkOut', value: '0.42 Mbps', observedAt: '2026-12-26T10:30:00Z', threshold: '< 2.0 Mbps', window: '14 days', source: 'CloudWatch' },
      { metric: 'Instance State', value: 'running (34d uptime)', observedAt: '2026-12-26T10:30:00Z', threshold: 'running', window: 'Point-in-time', source: 'EC2 DescribeInstances' },
    ],
    utilizationSeries: buildSeries(14, 1.4, 0.7, 0.42, 4),
    savings: {
      monthlyUsd: calculateEc2IdleSavings(0.384),
      formula: '$0.384/hr (m6i.2xlarge Linux On-Demand us-east-1) × 730 hrs/mo = $280.32/mo',
      inputs: { instanceType: 'm6i.2xlarge', region: 'us-east-1', hourlyRateUsd: 0.384, hoursPerMonth: 730 },
      priceSource: 'AWS EC2 On-Demand Pricing (us-east-1, Linux)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: [
        'Assumes On-Demand Linux billing at 730 hours/month; Savings Plans or Reserved Instances reduce actual realized impact.',
        'Verify no monthly batch cron job or standby webhook relies on this host before stopping.',
      ],
    },
    explanation: {
      text: 'This m6i.2xlarge instance has remained near zero CPU (1.4% avg) and network throughput (0.42 Mbps) for 14 consecutive days while accruing full On-Demand compute charges.',
      whyDetected: 'CloudWatch telemetry shows average CPU utilization of 1.4% (peak 3.1%) and negligible network transfer, matching a decommissioned batch worker left running.',
      operationalContext: 'Tagged to data-platform (legacy-ingest-worker-04). No Auto Scaling Group attachment detected.',
      caveats: 'Confirm with data-platform before stopping or taking a final AMI snapshot.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1002',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Multi-AZ RDS db.r6g.2xlarge idle with <= 1 active connection',
    ruleId: 'rds_idle',
    ruleName: 'Idle RDS Instance',
    awsService: 'RDS',
    resourceId: 'db-prod-reporting-v1',
    resourceName: 'reporting-postgres-legacy',
    resourceType: 'db.r6g.2xlarge (Multi-AZ)',
    region: 'us-east-1',
    severity: 'critical',
    status: 'open',
    currentMonthlyCost: calculateRdsSavings(1.92, 0),
    detectedAt: '2026-12-21T14:20:00Z',
    tags: { team: 'analytics', env: 'prod', service: 'reporting-v1' },
    evidence: [
      { metric: 'DatabaseConnections (Max)', value: '1 connection', observedAt: '2026-12-26T10:30:00Z', threshold: '< 5 connections', window: '14 days', source: 'CloudWatch RDS' },
      { metric: 'CPUUtilization (P95)', value: '2.8%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 10%', window: '14 days', source: 'CloudWatch RDS' },
      { metric: 'ReadIOPS / WriteIOPS', value: '4 / 2 IOPS', observedAt: '2026-12-26T10:30:00Z', threshold: '< 20 IOPS', window: '14 days', source: 'CloudWatch RDS' },
      { metric: 'FreeableMemory', value: '58.4 GB / 64 GB', observedAt: '2026-12-26T10:30:00Z', threshold: '> 75% unused', window: '14 days', source: 'CloudWatch RDS' },
    ],
    utilizationSeries: buildSeries(14, 2.2, 0.6, 0.3, 6),
    savings: {
      monthlyUsd: calculateRdsSavings(1.92, 0.48),
      formula: '($1.920/hr − $0.480/hr Multi-AZ rate for db.r6g.large) × 730 hrs = $1,051.20/mo',
      inputs: { currentClass: 'db.r6g.2xlarge', targetClass: 'db.r6g.large', currentMultiAzHrUsd: 1.92, targetMultiAzHrUsd: 0.48, hoursPerMonth: 730 },
      priceSource: 'AWS RDS PostgreSQL Multi-AZ On-Demand Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: [
        'Allocated EBS storage and automated backup retention remain billed at existing rates.',
        'Multi-AZ failover briefly switches primary/standby during instance-class modification.',
      ],
    },
    explanation: {
      text: 'A Multi-AZ PostgreSQL instance with 64 GB RAM runs at 2.8% P95 CPU and <= 1 connection over 14 days, suggesting reporting traffic migrated to a newer cluster.',
      whyDetected: 'DatabaseConnections stayed at or below 1 (monitoring probes) while compute and memory remained sized for heavy analytical queries.',
      operationalContext: 'Downsizing to db.r6g.large cuts Multi-AZ compute spend by 75% while preserving failover posture.',
      caveats: 'Verify read-replica dependencies and take a manual snapshot prior to resizing.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1003',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Underutilized c6i.4xlarge API proxy averaging 4.3% CPU',
    ruleId: 'ec2_idle',
    ruleName: 'Idle EC2 Instance',
    awsService: 'EC2',
    resourceId: 'i-04d819bc3301fa78e',
    resourceName: 'checkout-edge-proxy-02',
    resourceType: 'c6i.4xlarge → c6i.xlarge',
    region: 'us-east-1',
    severity: 'critical',
    status: 'open',
    currentMonthlyCost: calculateEc2IdleSavings(0.68),
    detectedAt: '2026-12-23T06:00:00Z',
    tags: { team: 'payments', env: 'prod', tier: 'api' },
    evidence: [
      { metric: 'CPUUtilization (Avg)', value: '4.3%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 5.0%', window: '14 days', source: 'CloudWatch' },
      { metric: 'Memory Utilization (P95)', value: '19.4%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 40.0%', window: '14 days', source: 'CWAgent' },
      { metric: 'vCPU Allocation', value: '16 vCPU (4 recommended)', observedAt: '2026-12-26T10:30:00Z', threshold: '4x headroom', window: 'Point-in-time', source: 'EC2 Metadata' },
    ],
    utilizationSeries: buildSeries(14, 4.3, 1.4, 8.4, 34),
    savings: {
      monthlyUsd: calculateEc2RightsizingSavings(0.68, 0.17),
      formula: '($0.680/hr c6i.4xlarge − $0.170/hr c6i.xlarge) × 730 hrs/mo = $372.30/mo',
      inputs: { currentType: 'c6i.4xlarge', targetType: 'c6i.xlarge', currentHrUsd: 0.68, targetHrUsd: 0.17, hoursPerMonth: 730 },
      priceSource: 'AWS EC2 On-Demand Pricing (us-east-1, Linux)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: [
        'Validate peak holiday traffic ceilings; c6i.xlarge provides up to 12.5 Gbps burst bandwidth.',
        'Savings Plans coverage may alter net bill reduction.',
      ],
    },
    explanation: {
      text: 'Checkout proxy node provisions 16 vCPUs but averages 4.3% CPU and 19.4% memory, leaving >75% compute capacity unused.',
      whyDetected: 'Sustained low CPU and CloudWatch Agent memory telemetry fit within a 4-vCPU c6i.xlarge with >2x headroom.',
      operationalContext: 'Drain ALB target group and roll in c6i.xlarge during maintenance window.',
      caveats: 'Verify peak RPS latency SLOs before downsizing.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1004',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Unattached 2 TB io2 EBS volume retained after instance termination',
    ruleId: 'ebs_unattached',
    ruleName: 'Unattached EBS Volume',
    awsService: 'EBS',
    resourceId: 'vol-0f19a842c0e7712b1',
    resourceName: 'orphan-ledger-data-vol',
    resourceType: 'io2 (2,048 GiB, 4,000 IOPS)',
    region: 'us-east-1',
    severity: 'critical',
    status: 'open',
    currentMonthlyCost: calculateUnattachedEbsSavings(2048, 0.125, 1000 * 0.065),
    detectedAt: '2026-12-19T11:45:00Z',
    tags: { team: 'core-infra', env: 'prod', deleteOnTermination: 'false' },
    evidence: [
      { metric: 'Attachment State', value: 'available (unattached 38d)', observedAt: '2026-12-26T10:30:00Z', threshold: 'in-use', window: '38 days', source: 'EC2 DescribeVolumes' },
      { metric: 'VolumeReadOps / WriteOps', value: '0 ops/sec', observedAt: '2026-12-26T10:30:00Z', threshold: '> 0 ops/sec', window: '14 days', source: 'CloudWatch EBS' },
      { metric: 'Latest Snapshot Age', value: '4 days ago', observedAt: '2026-12-26T10:30:00Z', threshold: '< 30 days', window: 'Point-in-time', source: 'EC2 DescribeSnapshots' },
    ],
    utilizationSeries: buildSeries(14, 0.2, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnattachedEbsSavings(2048, 0.125, 1000 * 0.065),
      formula: '(2,048 GiB × $0.125/GB-mo) + (1,000 extra IOPS × $0.065) = $321.00/mo',
      inputs: { sizeGb: 2048, ratePerGbUsd: 0.125, billableExtraIops: 1000, iopsRateUsd: 0.065 },
      priceSource: 'AWS EBS io2 Volume & Provisioned IOPS Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: [
        'Deleting an EBS volume is permanent; archive to an EBS snapshot first (at $0.05/GB-month for unique blocks).',
        'Confirm no batch recovery script references this volume ID.',
      ],
    },
    explanation: {
      text: 'A 2 TB io2 volume with 4,000 provisioned IOPS has been detached for 38 days, incurring $321.00/mo without serving any workload.',
      whyDetected: 'EC2 DescribeVolumes reports state "available" with zero IOPS since November 18.',
      operationalContext: 'Orphaned when an EC2 node terminated with DeleteOnTermination=false.',
      caveats: 'Capture a final verified snapshot before deletion.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1005',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Unattached 1,536 GiB gp2 EBS volume from legacy search node',
    ruleId: 'ebs_unattached',
    ruleName: 'Unattached EBS Volume',
    awsService: 'EBS',
    resourceId: 'vol-09c2b114e8a30049d',
    resourceName: 'elasticsearch-hot-shard-01',
    resourceType: 'gp2 (1,536 GiB)',
    region: 'us-east-1',
    severity: 'high',
    status: 'open',
    currentMonthlyCost: calculateUnattachedEbsSavings(1536, 0.1),
    detectedAt: '2026-12-24T08:10:00Z',
    tags: { team: 'search', env: 'prod', cluster: 'es-hot' },
    evidence: [
      { metric: 'Attachment State', value: 'available (19 days)', observedAt: '2026-12-26T10:30:00Z', threshold: 'in-use', window: '19 days', source: 'EC2 DescribeVolumes' },
      { metric: 'VolumeReadOps / WriteOps', value: '0 ops/sec', observedAt: '2026-12-26T10:30:00Z', threshold: '> 0 ops/sec', window: '14 days', source: 'CloudWatch EBS' },
    ],
    utilizationSeries: buildSeries(14, 0.1, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnattachedEbsSavings(1536, 0.1),
      formula: '1,536 GiB × $0.10/GB-mo (gp2 us-east-1) = $153.60/mo',
      inputs: { sizeGb: 1536, volumeType: 'gp2', ratePerGbUsd: 0.1 },
      priceSource: 'AWS EBS gp2 Storage Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: [
        'Verify Elasticsearch index shards were fully rebalanced before deleting this orphaned volume.',
      ],
    },
    explanation: {
      text: 'A 1.5 TB gp2 search shard volume has remained unattached for 19 days after cluster node rotation.',
      whyDetected: 'State=available and zero I/O operations across the 14-day CloudWatch window.',
      operationalContext: 'Orphaned EBS shard volume after OpenSearch upgrade.',
      caveats: 'Snapshot prior to removal to preserve shard recovery option.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1006',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Stopped EC2 instance i-0e42f9a811b3022c1 retaining 1.2 TB EBS storage',
    ruleId: 'ec2_stopped_with_volumes',
    ruleName: 'Stopped EC2 with Attached EBS',
    awsService: 'EC2',
    resourceId: 'i-0e42f9a811b3022c1',
    resourceName: 'q3-loadgen-driver-02',
    resourceType: 'm6i.large (stopped, 1,200 GiB gp3)',
    region: 'us-east-1',
    severity: 'high',
    status: 'open',
    currentMonthlyCost: calculateUnattachedEbsSavings(1200, 0.08),
    detectedAt: '2026-12-25T11:20:00Z',
    tags: { team: 'qa-perf', env: 'prod', stoppedSince: '2026-10-14' },
    evidence: [
      { metric: 'Instance State', value: 'stopped (73 days)', observedAt: '2026-12-26T10:30:00Z', threshold: 'stopped > 30 days', window: '73 days', source: 'EC2 DescribeInstances' },
      { metric: 'Attached EBS Capacity', value: '1,200 GiB (2 volumes)', observedAt: '2026-12-26T10:30:00Z', threshold: '> 100 GiB', window: 'Point-in-time', source: 'EC2 DescribeVolumes' },
      { metric: 'Compute Charge', value: '$0.00/mo (stopped)', observedAt: '2026-12-26T10:30:00Z', threshold: 'Separated from EBS', window: 'Current', source: 'FinSight Pricing' },
    ],
    utilizationSeries: buildSeries(14, 0, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnattachedEbsSavings(1200, 0.08),
      formula: '1,200 GiB attached EBS gp3 × $0.08/GB-mo = $96.00/mo (compute is $0.00/mo)',
      inputs: { attachedEbsGb: 1200, ratePerGbUsd: 0.08, computeMonthlyUsd: 0 },
      priceSource: 'AWS EBS gp3 Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: [
        'Reflects attached EBS storage charges only; stopped EC2 compute already incurs $0.00/hr.',
        'Creating an AMI before terminating incurs incremental snapshot storage fees.',
      ],
    },
    explanation: {
      text: 'This EC2 instance has been stopped for 73 days ($0 compute charge), while billing $96.00/mo for 1.2 TB of attached gp3 EBS volumes.',
      whyDetected: 'EC2 DescribeInstances confirms stopped state since October 14 with 2 attached gp3 volumes.',
      operationalContext: 'Archiving to an AMI and terminating releases block storage cost.',
      caveats: 'Verify with QA Performance whether loadgen image is needed in Q1.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1007',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Stale EBS snapshot (2,800 GiB) older than 90 days',
    ruleId: 'snapshot_old',
    ruleName: 'Old EBS Snapshot',
    awsService: 'EBS',
    resourceId: 'snap-0c812f944b01a772c',
    resourceName: 'pre-migration-db-backup-202604',
    resourceType: 'EBS Snapshot (2,800 GiB)',
    region: 'us-east-1',
    severity: 'high',
    status: 'open',
    currentMonthlyCost: calculateStaleSnapshotSavings(2800),
    detectedAt: '2026-12-22T03:00:00Z',
    tags: { team: 'dba', retention: 'ad-hoc', origin: 'manual' },
    evidence: [
      { metric: 'Snapshot Age', value: '248 days', observedAt: '2026-12-26T10:30:00Z', threshold: '> 90 days', window: 'Point-in-time', source: 'EC2 DescribeSnapshots' },
      { metric: 'Source Volume Status', value: 'Deleted', observedAt: '2026-12-26T10:30:00Z', threshold: 'Active volume', window: 'Point-in-time', source: 'EC2 DescribeVolumes' },
      { metric: 'AMI Reference', value: 'None', observedAt: '2026-12-26T10:30:00Z', threshold: 'Registered AMI', window: 'Point-in-time', source: 'EC2 DescribeImages' },
    ],
    utilizationSeries: buildSeries(14, 0.5, 0, 0, 0),
    savings: {
      monthlyUsd: calculateStaleSnapshotSavings(2800),
      formula: '2,800 GiB × $0.05/GB-month = $140.00/mo',
      inputs: { storedGb: 2800, ratePerGbMonthUsd: 0.05 },
      priceSource: 'AWS EBS Snapshot Standard Storage Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'medium',
      limitations: [
        'EBS snapshots are incremental; deleting a single snapshot frees only unique blocks not referenced by newer snapshots in the chain.',
        'Verify audit/compliance retention before deletion.',
        'Demo dataset only: uses illustrative full-volume sizing. Live AWS evaluations omit dollar estimates when incremental snapshot block size cannot be determined.',
      ],
    },
    explanation: {
      text: 'Manual 2.8 TB snapshot from April references a deleted volume and is not tied to any registered AMI.',
      whyDetected: 'Age (248 days) exceeds the 90-day review threshold without AMI or lifecycle lock.',
      operationalContext: 'One-off pre-migration backup retained past project completion.',
      caveats: 'Verify compliance retention policy before deleting.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1008',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Oversized RDS db.m6i.xlarge running at 4.1% CPU utilization',
    ruleId: 'rds_idle',
    ruleName: 'Idle RDS Instance',
    awsService: 'RDS',
    resourceId: 'db-auth-audit-replica',
    resourceName: 'auth-audit-postgres',
    resourceType: 'db.m6i.xlarge → db.t4g.medium',
    region: 'us-west-2',
    severity: 'high',
    status: 'open',
    currentMonthlyCost: calculateRdsSavings(0.356, 0, 1),
    detectedAt: '2026-12-21T07:50:00Z',
    tags: { team: 'identity', env: 'prod' },
    evidence: [
      { metric: 'CPUUtilization (Avg)', value: '4.1%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 15.0%', window: '14 days', source: 'CloudWatch RDS' },
      { metric: 'DatabaseConnections (Avg)', value: '3.2', observedAt: '2026-12-26T10:30:00Z', threshold: '< 10', window: '14 days', source: 'CloudWatch RDS' },
    ],
    utilizationSeries: buildSeries(14, 4.1, 1.1, 0.9, 14),
    savings: {
      monthlyUsd: calculateRdsSavings(0.356, 0.072, 1),
      formula: '($0.356/hr db.m6i.xlarge − $0.072/hr db.t4g.medium) × 730 hrs = $207.32/mo',
      inputs: { currentClass: 'db.m6i.xlarge', targetClass: 'db.t4g.medium', currentHrUsd: 0.356, targetHrUsd: 0.072, multiAz: 1 },
      priceSource: 'AWS RDS PostgreSQL Single-AZ Pricing (us-west-2)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: [
        'Storage and automated backup retention charges remain unchanged.',
        'Test ARM64 Graviton compatibility in staging prior to production switch.',
      ],
    },
    explanation: {
      text: 'Single-AZ PostgreSQL audit database averages 4.1% CPU and 3 connections, making it significantly oversized.',
      whyDetected: 'Graviton db.t4g.medium provides ample memory and vCPU for low-concurrency audit reads.',
      operationalContext: 'Modest IOPS confirm low workload pressure.',
      caveats: 'Verify connection pooling and snapshot before resizing.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1009',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Unattached 1 TB gp3 EBS volume in us-west-2',
    ruleId: 'ebs_unattached',
    ruleName: 'Unattached EBS Volume',
    awsService: 'EBS',
    resourceId: 'vol-02ab7791d4c3e801f',
    resourceName: 'ml-feature-cache-tmp',
    resourceType: 'gp3 (1,024 GiB)',
    region: 'us-west-2',
    severity: 'medium',
    status: 'open',
    currentMonthlyCost: calculateUnattachedEbsSavings(1024, 0.08),
    detectedAt: '2026-12-23T12:15:00Z',
    tags: { team: 'ml-ops', env: 'prod' },
    evidence: [
      { metric: 'Attachment State', value: 'available (22 days)', observedAt: '2026-12-26T10:30:00Z', threshold: 'in-use', window: '22 days', source: 'EC2 DescribeVolumes' },
      { metric: 'IOPS Activity', value: '0 ops/sec', observedAt: '2026-12-26T10:30:00Z', threshold: '> 0', window: '14 days', source: 'CloudWatch EBS' },
    ],
    utilizationSeries: buildSeries(14, 0.1, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnattachedEbsSavings(1024, 0.08),
      formula: '1,024 GiB × $0.08/GB-month = $81.92/mo',
      inputs: { sizeGb: 1024, volumeType: 'gp3', ratePerGbUsd: 0.08 },
      priceSource: 'AWS EBS gp3 Pricing (us-west-2)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: ['Snapshot first if ephemeral training artifacts need retention.'],
    },
    explanation: {
      text: 'A 1 TB gp3 ML feature cache volume has sat unattached for 22 days with zero IOPS.',
      whyDetected: 'EC2 DescribeVolumes shows state=available since December 4.',
      operationalContext: 'Feature cache volumes are typically regenerable.',
      caveats: 'Verify with ml-ops before deletion.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1010',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Idle t3.large bastion host running continuously with zero SSH traffic',
    ruleId: 'ec2_idle',
    ruleName: 'Idle EC2 Instance',
    awsService: 'EC2',
    resourceId: 'i-0b31f7e092a11c8d4',
    resourceName: 'bastion-legacy-east',
    resourceType: 't3.large',
    region: 'us-east-1',
    severity: 'medium',
    status: 'open',
    currentMonthlyCost: calculateEc2IdleSavings(0.0832),
    detectedAt: '2026-12-20T09:00:00Z',
    tags: { team: 'secops', env: 'prod' },
    evidence: [
      { metric: 'CPUUtilization (Avg)', value: '0.6%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 5.0%', window: '14 days', source: 'CloudWatch' },
      { metric: 'NetworkOut (Avg)', value: '0.04 Mbps', observedAt: '2026-12-26T10:30:00Z', threshold: '< 0.5 Mbps', window: '14 days', source: 'CloudWatch' },
    ],
    utilizationSeries: buildSeries(14, 0.6, 0.2, 0.04, 2),
    savings: {
      monthlyUsd: calculateEc2IdleSavings(0.0832),
      formula: '$0.0832/hr (t3.large us-east-1) × 730 hrs/mo = $60.74/mo',
      inputs: { instanceType: 't3.large', hourlyRateUsd: 0.0832, hoursPerMonth: 730 },
      priceSource: 'AWS EC2 On-Demand Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: ['Confirm no Ansible jump-host workflow relies on this host.'],
    },
    explanation: {
      text: 'Legacy SSH bastion shows 0.6% CPU and 0.04 Mbps network traffic since SSM Session Manager rollout.',
      whyDetected: 'Continuous uptime with negligible packets indicates no active SSH sessions.',
      operationalContext: 'SSM Session Manager removes need for dedicated bastion compute.',
      caveats: 'Verify secops break-glass playbooks before stopping.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1011',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Stopped EC2 billing-worker-standby retaining 512 GiB gp2 EBS volume',
    ruleId: 'ec2_stopped_with_volumes',
    ruleName: 'Stopped EC2 with Attached EBS',
    awsService: 'EC2',
    resourceId: 'i-05e882a19d0f4412a',
    resourceName: 'billing-worker-standby',
    resourceType: 'm5.large (stopped, 512 GiB gp2)',
    region: 'us-east-1',
    severity: 'medium',
    status: 'open',
    currentMonthlyCost: calculateUnattachedEbsSavings(512, 0.1),
    detectedAt: '2026-12-24T13:20:00Z',
    tags: { team: 'billing', env: 'prod' },
    evidence: [
      { metric: 'Instance State', value: 'stopped (41 days)', observedAt: '2026-12-26T10:30:00Z', threshold: 'stopped > 30 days', window: '41 days', source: 'EC2 DescribeInstances' },
      { metric: 'Attached EBS Capacity', value: '512 GiB (gp2)', observedAt: '2026-12-26T10:30:00Z', threshold: '> 100 GiB', window: 'Point-in-time', source: 'EC2 DescribeVolumes' },
    ],
    utilizationSeries: buildSeries(14, 0, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnattachedEbsSavings(512, 0.1),
      formula: '512 GiB × $0.10/GB-mo = $51.20/mo (compute $0.00/mo)',
      inputs: { attachedEbsGb: 512, ratePerGbUsd: 0.1 },
      priceSource: 'AWS EBS gp2 Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: ['Compute is $0/hr while stopped; savings derive from archiving/releasing attached EBS.'],
    },
    explanation: {
      text: 'Stopped standby billing worker retains a 512 GiB gp2 volume costing $51.20/mo.',
      whyDetected: 'Instance has been stopped for 41 days with attached block storage.',
      operationalContext: 'Snapshot to AMI before termination if cold recovery is required.',
      caveats: 'Confirm with billing team before cleanup.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1012',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Underutilized r6i.2xlarge cache replica with 4.4% CPU',
    ruleId: 'ec2_idle',
    ruleName: 'Idle EC2 Instance',
    awsService: 'EC2',
    resourceId: 'i-07e4a21c90b11234a',
    resourceName: 'session-redis-replica-03',
    resourceType: 'r6i.2xlarge → r6i.large',
    region: 'us-east-1',
    severity: 'high',
    status: 'accepted',
    currentMonthlyCost: calculateEc2IdleSavings(0.504),
    detectedAt: '2026-12-20T16:40:00Z',
    tags: { team: 'platform-core', env: 'prod', service: 'redis' },
    evidence: [
      { metric: 'Memory Utilization (Max)', value: '14.2% (9.1 GB / 64 GB)', observedAt: '2026-12-26T10:30:00Z', threshold: '< 35.0%', window: '14 days', source: 'CWAgent' },
      { metric: 'CPUUtilization (Avg)', value: '4.4%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 5.0%', window: '14 days', source: 'CloudWatch' },
    ],
    utilizationSeries: buildSeries(14, 4.4, 1.3, 6.2, 65),
    savings: {
      monthlyUsd: calculateEc2RightsizingSavings(0.504, 0.126),
      formula: '($0.504/hr r6i.2xlarge − $0.126/hr r6i.large) × 730 hrs/mo = $275.94/mo',
      inputs: { currentType: 'r6i.2xlarge', targetType: 'r6i.large', currentHrUsd: 0.504, targetHrUsd: 0.126, hoursPerMonth: 730 },
      priceSource: 'AWS EC2 On-Demand Pricing (us-east-1, Linux)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: ['Monitor Redis eviction rate and keyspace memory growth after resize.'],
    },
    explanation: {
      text: 'Memory-optimized r6i.2xlarge replica uses 9.1 GB of 64 GB RAM and 4.4% CPU.',
      whyDetected: 'Downsizing to r6i.large (16 GB RAM) keeps a 43% buffer while reducing cost 75%.',
      operationalContext: 'Marked Accepted for next maintenance window.',
      caveats: 'Monitor eviction metrics post-resize.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1013',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Unassociated Elastic IP address 54.210.88.142 idle in us-east-1',
    ruleId: 'eip_unassociated',
    ruleName: 'Unassociated Elastic IP',
    awsService: 'VPC',
    resourceId: 'eipalloc-0a781b2294c10391f',
    resourceName: 'nat-gw-decommissioned-ip',
    resourceType: 'VPC Elastic IPv4',
    region: 'us-east-1',
    severity: 'low',
    status: 'open',
    currentMonthlyCost: calculateUnassociatedEipSavings(),
    detectedAt: '2026-12-25T05:30:00Z',
    tags: { team: 'networking', env: 'prod' },
    evidence: [
      { metric: 'AssociationId', value: 'None (detached 19d)', observedAt: '2026-12-26T10:30:00Z', threshold: 'Associated ENI/Instance', window: '19 days', source: 'EC2 DescribeAddresses' },
    ],
    utilizationSeries: buildSeries(14, 0, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnassociatedEipSavings(),
      formula: '$0.005/hr (AWS public IPv4 idle charge) × 730 hrs/mo = $3.65/mo',
      inputs: { hourlyRateUsd: 0.005, hoursPerMonth: 730 },
      priceSource: 'AWS VPC Public IPv4 Address Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: ['Verify DNS A-records and external partner IP allowlists before releasing.'],
    },
    explanation: {
      text: 'Unassociated Elastic IPv4 address incurs AWS hourly idle IPv4 charges ($0.005/hr).',
      whyDetected: 'EC2 DescribeAddresses confirms no AssociationId or NetworkInterfaceId.',
      operationalContext: 'Leftover allocation from retired NAT gateway.',
      caveats: 'Check external allowlists prior to release.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1014',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Unassociated Elastic IP address 35.162.41.19 in us-west-2',
    ruleId: 'eip_unassociated',
    ruleName: 'Unassociated Elastic IP',
    awsService: 'VPC',
    resourceId: 'eipalloc-0f2294c10391a8b12',
    resourceName: 'old-alb-static-ip',
    resourceType: 'VPC Elastic IPv4',
    region: 'us-west-2',
    severity: 'low',
    status: 'open',
    currentMonthlyCost: calculateUnassociatedEipSavings(),
    detectedAt: '2026-12-24T17:10:00Z',
    tags: { team: 'networking', env: 'prod' },
    evidence: [
      { metric: 'AssociationId', value: 'None (detached 27d)', observedAt: '2026-12-26T10:30:00Z', threshold: 'Associated ENI/Instance', window: '27 days', source: 'EC2 DescribeAddresses' },
    ],
    utilizationSeries: buildSeries(14, 0, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnassociatedEipSavings(),
      formula: '$0.005/hr × 730 hrs/mo = $3.65/mo',
      inputs: { hourlyRateUsd: 0.005, hoursPerMonth: 730 },
      priceSource: 'AWS VPC Public IPv4 Address Pricing (us-west-2)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: ['Confirm no partner firewall allowlists still pin 35.162.41.19.'],
    },
    explanation: {
      text: 'Detached Elastic IP in us-west-2 has been unassociated for 27 days.',
      whyDetected: 'AWS bills $0.005/hr for unassociated public IPv4 allocations.',
      operationalContext: 'No Route53 DNS A-records point to this address.',
      caveats: 'Verify partner firewalls before releasing.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1015',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Stale EBS snapshot (1,450 GiB) from retired CRM worker',
    ruleId: 'snapshot_old',
    ruleName: 'Old EBS Snapshot',
    awsService: 'EBS',
    resourceId: 'snap-044b91e20c7718a3d',
    resourceName: 'crm-sync-backup-20260315',
    resourceType: 'EBS Snapshot (1,450 GiB)',
    region: 'us-east-1',
    severity: 'medium',
    status: 'open',
    currentMonthlyCost: calculateStaleSnapshotSavings(1450),
    detectedAt: '2026-12-22T03:00:00Z',
    tags: { team: 'crm', env: 'prod' },
    evidence: [
      { metric: 'Snapshot Age', value: '286 days', observedAt: '2026-12-26T10:30:00Z', threshold: '> 90 days', window: 'Point-in-time', source: 'EC2 DescribeSnapshots' },
      { metric: 'AMI Association', value: 'None', observedAt: '2026-12-26T10:30:00Z', threshold: 'Active AMI', window: 'Point-in-time', source: 'EC2 DescribeImages' },
    ],
    utilizationSeries: buildSeries(14, 0.4, 0, 0, 0),
    savings: {
      monthlyUsd: calculateStaleSnapshotSavings(1450),
      formula: '1,450 GiB × $0.05/GB-month = $72.50/mo',
      inputs: { storedGb: 1450, ratePerGbMonthUsd: 0.05 },
      priceSource: 'AWS EBS Snapshot Standard Storage Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'medium',
      limitations: [
        'Incremental blocks shared with newer snapshots remain billed until the full chain is removed.',
        'Demo dataset only: uses illustrative full-volume sizing. Live AWS evaluations omit dollar estimates when incremental snapshot block size cannot be determined.',
      ],
    },
    explanation: {
      text: 'A 1.45 TB snapshot from March remains in standard snapshot storage with no active parent volume or AMI.',
      whyDetected: 'Snapshot age is 286 days and lacks lifecycle policy tags.',
      operationalContext: 'Legacy CRM sync backup prior to SaaS migration.',
      caveats: 'Check data-retention policy before deleting.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1016',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Unattached 500 GiB gp2 volume in eu-west-1',
    ruleId: 'ebs_unattached',
    ruleName: 'Unattached EBS Volume',
    awsService: 'EBS',
    resourceId: 'vol-0a1198cd44b20f91e',
    resourceName: 'eu-etl-staging-vol',
    resourceType: 'gp2 (500 GiB)',
    region: 'eu-west-1',
    severity: 'medium',
    status: 'open',
    currentMonthlyCost: calculateUnattachedEbsSavings(500, 0.11),
    detectedAt: '2026-12-23T15:00:00Z',
    tags: { team: 'data-platform', region: 'eu' },
    evidence: [
      { metric: 'Attachment State', value: 'available (16 days)', observedAt: '2026-12-26T10:30:00Z', threshold: 'in-use', window: '16 days', source: 'EC2 DescribeVolumes' },
    ],
    utilizationSeries: buildSeries(14, 0.1, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnattachedEbsSavings(500, 0.11),
      formula: '500 GiB × $0.11/GB-month (eu-west-1 gp2) = $55.00/mo',
      inputs: { sizeGb: 500, volumeType: 'gp2', ratePerGbUsd: 0.11 },
      priceSource: 'AWS EBS gp2 Pricing (eu-west-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: ['Verify no regional EU compliance archive resides on this volume.'],
    },
    explanation: {
      text: 'A 500 GiB gp2 volume in Dublin has been unattached for 16 days with zero I/O.',
      whyDetected: 'State=available after EU ETL worker rotation.',
      operationalContext: 'Transient ETL scratch storage left behind.',
      caveats: 'Verify EU archive compliance before deleting.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1017',
    scanId: 'scn-2026-1224-01',
    accountId: 'acc-prod-01',
    title: 'Unattached 1 TB gp2 volume on internal-docs-app (Resolved)',
    ruleId: 'ebs_unattached',
    ruleName: 'Unattached EBS Volume',
    awsService: 'EBS',
    resourceId: 'vol-0c44f891a20e3190b',
    resourceName: 'docs-media-storage',
    resourceType: 'gp2 (1,024 GiB)',
    region: 'us-west-2',
    severity: 'low',
    status: 'resolved',
    currentMonthlyCost: calculateUnattachedEbsSavings(1024, 0.1),
    detectedAt: '2026-12-16T08:00:00Z',
    tags: { team: 'workplace', env: 'prod' },
    evidence: [
      { metric: 'Attachment State', value: 'Deleted after snapshot', observedAt: '2026-12-25T14:00:00Z', threshold: 'in-use', window: 'Current', source: 'EC2 DescribeVolumes' },
    ],
    utilizationSeries: buildSeries(14, 0.2, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnattachedEbsSavings(1024, 0.1),
      formula: '1,024 GiB × $0.10/GB-mo = $102.40/mo',
      inputs: { sizeGb: 1024, volumeType: 'gp2', ratePerGbUsd: 0.1 },
      priceSource: 'AWS EBS gp2 Pricing (us-west-2)',
      priceRetrievedAt: '2026-12-25T14:00:00Z',
      confidence: 'high',
      limitations: ['Resolved after final snapshot and volume deletion on Dec 25.'],
    },
    explanation: {
      text: 'Previously flagged unattached gp2 volume was archived and deleted on December 25.',
      whyDetected: 'Resolved following engineering approval.',
      operationalContext: 'Cleanup confirmed in scn-2026-1226-01.',
      caveats: 'No further action required.',
      generatedAt: '2026-12-25T14:05:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1018',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Idle c5.xlarge CI runner held for HSM release signing',
    ruleId: 'ec2_idle',
    ruleName: 'Idle EC2 Instance',
    awsService: 'EC2',
    resourceId: 'i-09f4e221b8c7a3001',
    resourceName: 'build-agent-static-02',
    resourceType: 'c5.xlarge',
    region: 'us-east-1',
    severity: 'high',
    status: 'ignored',
    currentMonthlyCost: calculateEc2IdleSavings(0.17),
    detectedAt: '2026-12-18T11:30:00Z',
    tags: { team: 'devops', exception: 'release-signing-key' },
    evidence: [
      { metric: 'CPUUtilization (Avg)', value: '1.9%', observedAt: '2026-12-26T10:30:00Z', threshold: '< 5.0%', window: '14 days', source: 'CloudWatch' },
    ],
    utilizationSeries: buildSeries(14, 1.9, 1.2, 0.5, 10),
    savings: {
      monthlyUsd: calculateEc2IdleSavings(0.17),
      formula: '$0.170/hr (c5.xlarge us-east-1) × 730 hrs/mo = $124.10/mo',
      inputs: { instanceType: 'c5.xlarge', hourlyRateUsd: 0.17, hoursPerMonth: 730 },
      priceSource: 'AWS EC2 On-Demand Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'medium',
      limitations: ['Intentionally ignored by DevOps for weekly release signing HSM access.'],
    },
    explanation: {
      text: 'Static build agent stays idle between weekly release signing runs and is marked Ignored by DevOps.',
      whyDetected: 'Marked Ignored due to HSM release signing requirement.',
      operationalContext: 'Could move to scheduled start/stop automation if policy permits.',
      caveats: 'Intentionally ignored for compliance signing.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1019',
    scanId: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    title: 'Stale EBS snapshot (900 GiB) exceeding 90-day retention policy',
    ruleId: 'snapshot_old',
    ruleName: 'Old EBS Snapshot',
    awsService: 'EBS',
    resourceId: 'snap-0119e84c20f9b3341',
    resourceName: 'kafka-broker-02-preupgrade',
    resourceType: 'EBS Snapshot (900 GiB)',
    region: 'us-east-1',
    severity: 'medium',
    status: 'open',
    currentMonthlyCost: calculateStaleSnapshotSavings(900),
    detectedAt: '2026-12-24T03:00:00Z',
    tags: { team: 'streaming', env: 'prod' },
    evidence: [
      { metric: 'Snapshot Age', value: '214 days', observedAt: '2026-12-26T10:30:00Z', threshold: '> 90 days', window: 'Point-in-time', source: 'EC2 DescribeSnapshots' },
    ],
    utilizationSeries: buildSeries(14, 0.2, 0, 0, 0),
    savings: {
      monthlyUsd: calculateStaleSnapshotSavings(900),
      formula: '900 GiB × $0.05/GB-month = $45.00/mo',
      inputs: { storedGb: 900, ratePerGbMonthUsd: 0.05 },
      priceSource: 'AWS EBS Snapshot Standard Storage Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-26T10:30:00Z',
      confidence: 'high',
      limitations: [
        'Confirm no cold-replay audit requires this May upgrade snapshot.',
        'Demo dataset only: uses illustrative full-volume sizing. Live AWS evaluations omit dollar estimates when incremental snapshot block size cannot be determined.',
      ],
    },
    explanation: {
      text: 'Pre-upgrade Kafka broker snapshot is 214 days old and three versions behind active cluster.',
      whyDetected: 'Snapshot age exceeds 90-day retention window.',
      operationalContext: 'Safe candidate for deletion under streaming retention rules.',
      caveats: 'Confirm no replay audit dependency.',
      generatedAt: '2026-12-26T10:31:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-1020',
    scanId: 'scn-2026-1224-01',
    accountId: 'acc-prod-01',
    title: 'Unassociated Elastic IP address 18.234.119.77 in us-east-1 (Resolved)',
    ruleId: 'eip_unassociated',
    ruleName: 'Unassociated Elastic IP',
    awsService: 'VPC',
    resourceId: 'eipalloc-0e918273645aabbcc',
    resourceName: 'vpn-tunnel-spare-ip',
    resourceType: 'VPC Elastic IPv4',
    region: 'us-east-1',
    severity: 'low',
    status: 'resolved',
    currentMonthlyCost: calculateUnassociatedEipSavings(),
    detectedAt: '2026-12-15T10:00:00Z',
    tags: { team: 'networking', env: 'prod' },
    evidence: [
      { metric: 'AssociationId', value: 'Released', observedAt: '2026-12-24T11:00:00Z', threshold: 'Associated', window: 'Current', source: 'EC2 DescribeAddresses' },
    ],
    utilizationSeries: buildSeries(14, 0, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnassociatedEipSavings(),
      formula: '$0.005/hr × 730 hrs/mo = $3.65/mo',
      inputs: { hourlyRateUsd: 0.005, hoursPerMonth: 730 },
      priceSource: 'AWS VPC Public IPv4 Address Pricing (us-east-1)',
      priceRetrievedAt: '2026-12-24T11:00:00Z',
      confidence: 'high',
      limitations: ['Completed during Dec 24 network cleanup.'],
    },
    explanation: {
      text: 'Spare VPN Elastic IP was released during the December 24 network cleanup.',
      whyDetected: 'Previously unassociated for 30 days.',
      operationalContext: 'No remaining references.',
      caveats: 'Completed.',
      generatedAt: '2026-12-24T11:05:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  // Staging account
  {
    id: 'fnd-2001',
    scanId: 'scn-stg-1226-01',
    accountId: 'acc-stg-02',
    title: 'Idle staging RDS db.m5.xlarge running 24/7 outside QA hours',
    ruleId: 'rds_idle',
    ruleName: 'Idle RDS Instance',
    awsService: 'RDS',
    resourceId: 'db-staging-orders-main',
    resourceName: 'staging-orders-pg',
    resourceType: 'db.m5.xlarge → db.t4g.medium',
    region: 'us-west-2',
    severity: 'critical',
    status: 'open',
    currentMonthlyCost: calculateRdsSavings(0.342, 0, 1),
    detectedAt: '2026-12-22T09:15:00Z',
    tags: { team: 'commerce', env: 'staging' },
    evidence: [
      { metric: 'CPUUtilization (Avg)', value: '2.1%', observedAt: '2026-12-26T09:15:48Z', threshold: '< 10%', window: '14 days', source: 'CloudWatch RDS' },
    ],
    utilizationSeries: buildSeries(14, 2.1, 0.8, 0.4, 8),
    savings: {
      monthlyUsd: calculateRdsSavings(0.342, 0.072, 1),
      formula: '($0.342/hr − $0.072/hr) × 730 hrs/mo = $197.10/mo',
      inputs: { currentClass: 'db.m5.xlarge', targetClass: 'db.t4g.medium', currentHrUsd: 0.342, targetHrUsd: 0.072 },
      priceSource: 'AWS RDS PostgreSQL Pricing (us-west-2)',
      priceRetrievedAt: '2026-12-26T09:15:48Z',
      confidence: 'high',
      limitations: ['Keep pre-change snapshot before modifying instance class.'],
    },
    explanation: {
      text: 'Staging orders database is sized identically to production despite low QA concurrency.',
      whyDetected: 'Peak connections never exceeded 6 over 14 days.',
      operationalContext: 'Downsizing to db.t4g.medium cuts staging RDS spend by 79%.',
      caveats: 'Keep snapshot prior to modification.',
      generatedAt: '2026-12-26T09:16:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-2002',
    scanId: 'scn-stg-1226-01',
    accountId: 'acc-stg-02',
    title: 'Idle staging GPU g4dn.xlarge left running continuously',
    ruleId: 'ec2_idle',
    ruleName: 'Idle EC2 Instance',
    awsService: 'EC2',
    resourceId: 'i-05aa8122f90e1123b',
    resourceName: 'staging-embedding-sandbox',
    resourceType: 'g4dn.xlarge',
    region: 'us-west-2',
    severity: 'critical',
    status: 'open',
    currentMonthlyCost: calculateEc2IdleSavings(0.526),
    detectedAt: '2026-12-21T18:00:00Z',
    tags: { team: 'ml-ops', env: 'staging' },
    evidence: [
      { metric: 'CPUUtilization (Avg)', value: '0.9%', observedAt: '2026-12-26T09:15:48Z', threshold: '< 5.0%', window: '14 days', source: 'CloudWatch' },
      { metric: 'NetworkOut (Avg)', value: '0.02 Mbps', observedAt: '2026-12-26T09:15:48Z', threshold: '< 1.0 Mbps', window: '14 days', source: 'CloudWatch' },
    ],
    utilizationSeries: buildSeries(14, 0.9, 0.3, 0.02, 2),
    savings: {
      monthlyUsd: calculateEc2IdleSavings(0.526),
      formula: '$0.526/hr (g4dn.xlarge us-west-2) × 730 hrs/mo = $383.98/mo',
      inputs: { instanceType: 'g4dn.xlarge', hourlyRateUsd: 0.526, hoursPerMonth: 730 },
      priceSource: 'AWS EC2 On-Demand Pricing (us-west-2)',
      priceRetrievedAt: '2026-12-26T09:15:48Z',
      confidence: 'high',
      limitations: ['Confirm no interactive notebook session is paused in memory before stopping.'],
    },
    explanation: {
      text: 'GPU sandbox instance in staging has been idle for 14 days while billing $0.526/hr.',
      whyDetected: 'Zero sustained compute or network activity detected.',
      operationalContext: 'Stopping preserves the root EBS volume while halting compute billing.',
      caveats: 'Verify no in-memory notebook work is unsaved.',
      generatedAt: '2026-12-26T09:16:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-2003',
    scanId: 'scn-stg-1226-01',
    accountId: 'acc-stg-02',
    title: 'Unattached 1.5 TB gp2 EBS volume in staging',
    ruleId: 'ebs_unattached',
    ruleName: 'Unattached EBS Volume',
    awsService: 'EBS',
    resourceId: 'vol-0d881122a44c5566e',
    resourceName: 'staging-k8s-pvc-orphan',
    resourceType: 'gp2 (1,536 GiB)',
    region: 'us-west-2',
    severity: 'high',
    status: 'open',
    currentMonthlyCost: calculateUnattachedEbsSavings(1536, 0.1),
    detectedAt: '2026-12-23T11:00:00Z',
    tags: { team: 'platform', env: 'staging' },
    evidence: [
      { metric: 'Attachment State', value: 'available (31 days)', observedAt: '2026-12-26T09:15:48Z', threshold: 'in-use', window: '31 days', source: 'EC2 DescribeVolumes' },
    ],
    utilizationSeries: buildSeries(14, 0, 0, 0, 0),
    savings: {
      monthlyUsd: calculateUnattachedEbsSavings(1536, 0.1),
      formula: '1,536 GiB × $0.10/GB-month = $153.60/mo',
      inputs: { sizeGb: 1536, volumeType: 'gp2', ratePerGbUsd: 0.1 },
      priceSource: 'AWS EBS gp2 Pricing (us-west-2)',
      priceRetrievedAt: '2026-12-26T09:15:48Z',
      confidence: 'high',
      limitations: ['Verify Kubernetes PVC metadata tag prior to snapshot-and-delete.'],
    },
    explanation: {
      text: 'Orphaned Kubernetes PersistentVolumeClaim volume retained for 31 days after namespace teardown.',
      whyDetected: 'State=available with Retain reclaim policy.',
      operationalContext: 'Safe to snapshot and delete in staging.',
      caveats: 'Verify PVC metadata tag first.',
      generatedAt: '2026-12-26T09:16:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  // Shared Analytics account
  {
    id: 'fnd-3001',
    scanId: 'scn-data-1226-01',
    accountId: 'acc-data-03',
    title: 'Underutilized r6i.4xlarge Spark driver averaging 4.6% CPU',
    ruleId: 'ec2_idle',
    ruleName: 'Idle EC2 Instance',
    awsService: 'EC2',
    resourceId: 'i-0112233445566aabb',
    resourceName: 'eu-spark-driver-01',
    resourceType: 'r6i.4xlarge → r6i.xlarge',
    region: 'eu-west-1',
    severity: 'critical',
    status: 'open',
    currentMonthlyCost: calculateEc2IdleSavings(1.132),
    detectedAt: '2026-12-22T14:00:00Z',
    tags: { team: 'analytics', env: 'shared' },
    evidence: [
      { metric: 'CPUUtilization (Avg)', value: '4.6%', observedAt: '2026-12-26T08:41:05Z', threshold: '< 5.0%', window: '14 days', source: 'CloudWatch' },
      { metric: 'MemoryUtilization (P95)', value: '18.2%', observedAt: '2026-12-26T08:41:05Z', threshold: '< 40.0%', window: '14 days', source: 'CWAgent' },
    ],
    utilizationSeries: buildSeries(14, 4.6, 1.5, 3.4, 30),
    savings: {
      monthlyUsd: calculateEc2RightsizingSavings(1.132, 0.283),
      formula: '($1.132/hr − $0.283/hr) × 730 hrs/mo = $619.77/mo',
      inputs: { currentType: 'r6i.4xlarge', targetType: 'r6i.xlarge', currentHrUsd: 1.132, targetHrUsd: 0.283 },
      priceSource: 'AWS EC2 On-Demand Pricing (eu-west-1)',
      priceRetrievedAt: '2026-12-26T08:41:05Z',
      confidence: 'high',
      limitations: ['Verify spark.driver.memory fits within 24 GB before downsizing.'],
    },
    explanation: {
      text: 'Spark driver node in eu-west-1 has 128 GB RAM provisioned while peaking below 20% memory utilization.',
      whyDetected: 'Right-sizing to r6i.xlarge keeps 32 GB RAM headroom at 25% of cost.',
      operationalContext: 'Driver coordinates executor nodes and rarely buffers full datasets.',
      caveats: 'Verify spark-defaults.conf heap settings.',
      generatedAt: '2026-12-26T08:42:00Z',
      model: 'gemini-2.5-flash',
    },
  },
  {
    id: 'fnd-3002',
    scanId: 'scn-data-1226-01',
    accountId: 'acc-data-03',
    title: 'Stale EBS snapshot archive (3,400 GiB) from Q1 warehouse export',
    ruleId: 'snapshot_old',
    ruleName: 'Old EBS Snapshot',
    awsService: 'EBS',
    resourceId: 'snap-0998877665544ccdd',
    resourceName: 'warehouse-export-2026q1',
    resourceType: 'EBS Snapshot (3,400 GiB)',
    region: 'eu-west-1',
    severity: 'high',
    status: 'open',
    currentMonthlyCost: calculateStaleSnapshotSavings(3400, 0.055),
    detectedAt: '2026-12-21T03:00:00Z',
    tags: { team: 'analytics', env: 'shared' },
    evidence: [
      { metric: 'Snapshot Age', value: '304 days', observedAt: '2026-12-26T08:41:05Z', threshold: '> 90 days', window: 'Point-in-time', source: 'EC2 DescribeSnapshots' },
    ],
    utilizationSeries: buildSeries(14, 0.2, 0, 0, 0),
    savings: {
      monthlyUsd: calculateStaleSnapshotSavings(3400, 0.055),
      formula: '3,400 GiB × $0.055/GB-month (eu-west-1) = $187.00/mo',
      inputs: { storedGb: 3400, ratePerGbMonthUsd: 0.055 },
      priceSource: 'AWS EBS Snapshot Pricing (eu-west-1)',
      priceRetrievedAt: '2026-12-26T08:41:05Z',
      confidence: 'medium',
      limitations: [
        'Confirm S3 Parquet checksum parity before deleting Q1 snapshot.',
        'Demo dataset only: uses illustrative full-volume sizing. Live AWS evaluations omit dollar estimates when incremental snapshot block size cannot be determined.',
      ],
    },
    explanation: {
      text: 'A 3.4 TB warehouse snapshot from Q1 exceeds retention thresholds with deleted source volume.',
      whyDetected: 'No AMI link and age > 90 days.',
      operationalContext: 'Dataset already mirrored to S3 Parquet lake.',
      caveats: 'Confirm checksum parity before deleting.',
      generatedAt: '2026-12-26T08:42:00Z',
      model: 'gemini-2.5-flash',
    },
  },
];

// Track per-scan finding snapshots so compareScans(a, b) computes true diffs!
const SCAN_FINDING_SNAPSHOTS: Record<string, string[]> = {
  'scn-2026-1220-01': ['fnd-1001', 'fnd-1002', 'fnd-1004', 'fnd-1010', 'fnd-1017', 'fnd-1020'],
  'scn-2026-1222-01': [
    'fnd-1001', 'fnd-1002', 'fnd-1004', 'fnd-1007', 'fnd-1008', 'fnd-1010', 'fnd-1012', 'fnd-1015', 'fnd-1017', 'fnd-1018', 'fnd-1020',
  ],
  'scn-2026-1224-01': [
    'fnd-1001', 'fnd-1002', 'fnd-1003', 'fnd-1004', 'fnd-1005', 'fnd-1007', 'fnd-1008', 'fnd-1009', 'fnd-1010', 'fnd-1011', 'fnd-1012', 'fnd-1014', 'fnd-1015', 'fnd-1016', 'fnd-1017', 'fnd-1018', 'fnd-1019', 'fnd-1020',
  ],
  'scn-2026-1226-01': [
    'fnd-1001', 'fnd-1002', 'fnd-1003', 'fnd-1004', 'fnd-1005', 'fnd-1006', 'fnd-1007', 'fnd-1008', 'fnd-1009', 'fnd-1010', 'fnd-1011', 'fnd-1012', 'fnd-1013', 'fnd-1014', 'fnd-1015', 'fnd-1016', 'fnd-1018', 'fnd-1019',
  ],
  'scn-stg-1226-01': ['fnd-2001', 'fnd-2002', 'fnd-2003'],
  'scn-data-1226-01': ['fnd-3001', 'fnd-3002'],
};

function computeScanSnapshotMetrics(scanId: string): {
  findingsCount: number;
  totalMonthlySavingsUsd: number;
} {
  const ids = SCAN_FINDING_SNAPSHOTS[scanId] ?? [];
  const byId = new Map(INITIAL_FINDINGS.map((f) => [f.id, f]));
  let total = 0;
  for (const id of ids) {
    const f = byId.get(id);
    if (!f || f.status === 'ignored') continue;
    total += f.savings.monthlyUsd;
  }
  return {
    findingsCount: ids.length,
    totalMonthlySavingsUsd: roundUsd(total),
  };
}

const INITIAL_SCANS: Scan[] = [
  {
    id: 'scn-2026-1226-01',
    accountId: 'acc-prod-01',
    startedAt: '2026-12-26T10:28:12Z',
    finishedAt: '2026-12-26T10:30:04Z',
    durationSeconds: 112,
    status: 'completed',
    progress: { stage: 'calculating_savings', percent: 100 },
    resourcesScanned: 418,
    ...computeScanSnapshotMetrics('scn-2026-1226-01'),
    triggeredBy: 'Scheduled (06:00 UTC) / Manual Refresh',
    regions: ['us-east-1', 'us-west-2', 'eu-west-1'],
  },
  {
    id: 'scn-2026-1224-01',
    accountId: 'acc-prod-01',
    startedAt: '2026-12-24T06:00:00Z',
    finishedAt: '2026-12-24T06:01:49Z',
    durationSeconds: 109,
    status: 'completed',
    progress: { stage: 'calculating_savings', percent: 100 },
    resourcesScanned: 412,
    ...computeScanSnapshotMetrics('scn-2026-1224-01'),
    triggeredBy: 'Scheduled Daily Scan',
    regions: ['us-east-1', 'us-west-2', 'eu-west-1'],
  },
  {
    id: 'scn-2026-1222-01',
    accountId: 'acc-prod-01',
    startedAt: '2026-12-22T06:00:00Z',
    finishedAt: '2026-12-22T06:01:41Z',
    durationSeconds: 101,
    status: 'completed',
    progress: { stage: 'calculating_savings', percent: 100 },
    resourcesScanned: 405,
    ...computeScanSnapshotMetrics('scn-2026-1222-01'),
    triggeredBy: 'Scheduled Daily Scan',
    regions: ['us-east-1', 'us-west-2', 'eu-west-1'],
  },
  {
    id: 'scn-2026-1221-err',
    accountId: 'acc-prod-01',
    startedAt: '2026-12-21T06:00:00Z',
    finishedAt: '2026-12-21T06:00:18Z',
    durationSeconds: 18,
    status: 'failed',
    progress: { stage: 'collecting_metrics', percent: 42 },
    error: 'CloudWatch GetMetricData throttled during discovery in us-west-2 (simulated failure).',
    resourcesScanned: 112,
    findingsCount: 0,
    totalMonthlySavingsUsd: 0,
    triggeredBy: 'Scheduled Daily Scan',
    regions: ['us-east-1', 'us-west-2', 'eu-west-1'],
  },
  {
    id: 'scn-2026-1220-01',
    accountId: 'acc-prod-01',
    startedAt: '2026-12-20T06:00:00Z',
    finishedAt: '2026-12-20T06:01:36Z',
    durationSeconds: 96,
    status: 'completed',
    progress: { stage: 'calculating_savings', percent: 100 },
    resourcesScanned: 398,
    ...computeScanSnapshotMetrics('scn-2026-1220-01'),
    triggeredBy: 'Scheduled Daily Scan',
    regions: ['us-east-1', 'us-west-2'],
  },
  {
    id: 'scn-stg-1226-01',
    accountId: 'acc-stg-02',
    startedAt: '2026-12-26T09:15:00Z',
    finishedAt: '2026-12-26T09:15:48Z',
    durationSeconds: 48,
    status: 'completed',
    progress: { stage: 'calculating_savings', percent: 100 },
    resourcesScanned: 164,
    ...computeScanSnapshotMetrics('scn-stg-1226-01'),
    triggeredBy: 'Scheduled Daily Scan',
    regions: ['us-west-2'],
  },
  {
    id: 'scn-data-1226-01',
    accountId: 'acc-data-03',
    startedAt: '2026-12-26T08:40:00Z',
    finishedAt: '2026-12-26T08:41:05Z',
    durationSeconds: 65,
    status: 'completed',
    progress: { stage: 'calculating_savings', percent: 100 },
    resourcesScanned: 129,
    ...computeScanSnapshotMetrics('scn-data-1226-01'),
    triggeredBy: 'Scheduled Daily Scan',
    regions: ['eu-west-1'],
  },
];

const INITIAL_REMEDIATION_PLANS: RemediationPlan[] = [
  {
    findingId: 'fnd-1002',
    accountId: 'acc-prod-01',
    title: 'Downsize Multi-AZ RDS db-prod-reporting-v1 from db.r6g.2xlarge to db.r6g.large',
    awsService: 'RDS',
    resourceId: 'db-prod-reporting-v1',
    region: 'us-east-1',
    severity: 'critical',
    monthlySavingsUsd: 1051.2,
    problemDescription: 'Database averages 2.8% P95 CPU and <= 1 connection over 14 days while provisioned with 64 GB Multi-AZ RAM.',
    proposedAction: 'Create a pre-change manual snapshot, then modify DB instance class to db.r6g.large during a scheduled maintenance window.',
    steps: [
      {
        description: 'Capture a manual pre-change RDS snapshot before modifying instance class.',
        kind: 'aws-cli',
        command: `aws rds create-db-snapshot \\\n  --db-instance-identifier db-prod-reporting-v1 \\\n  --db-snapshot-identifier snap-reporting-v1-pre-resize \\\n  --region us-east-1`,
      },
      {
        description: 'Downsize DB instance class to db.r6g.large in Multi-AZ mode.',
        kind: 'aws-cli',
        command: `aws rds modify-db-instance \\\n  --db-instance-identifier db-prod-reporting-v1 \\\n  --db-instance-class db.r6g.large \\\n  --apply-immediately \\\n  --region us-east-1`,
      },
      {
        description: 'Align Terraform module instance_class attribute to prevent state drift.',
        kind: 'terraform',
        command: `resource "aws_db_instance" "reporting_v1" {\n  identifier     = "db-prod-reporting-v1"\n  instance_class = "db.r6g.large" # Reduced from db.r6g.2xlarge\n  multi_az       = true\n}`,
      },
    ],
    risks: [
      'Multi-AZ failover briefly switches primary/standby (~60 seconds interruption).',
      'Memory drops from 64 GiB to 16 GiB; verify buffer pool sizing.',
    ],
    rollbackNotes: 'Modify instance_class back to db.r6g.2xlarge or restore from snap-reporting-v1-pre-resize if connection latency rises.',
    approval: 'not_reviewed',
    reviewedAt: null,
    reviewedBy: null,
  },
  {
    findingId: 'fnd-1003',
    accountId: 'acc-prod-01',
    title: 'Right-size checkout-edge-proxy-02 from c6i.4xlarge to c6i.xlarge',
    awsService: 'EC2',
    resourceId: 'i-04d819bc3301fa78e',
    region: 'us-east-1',
    severity: 'critical',
    monthlySavingsUsd: 372.3,
    problemDescription: '16-vCPU compute instance averages 4.3% CPU and 19.4% memory utilization.',
    proposedAction: 'Drain from ALB target group, stop instance, modify InstanceType to c6i.xlarge, and restart.',
    steps: [
      {
        description: 'Stop instance after draining ALB target group connections.',
        kind: 'aws-cli',
        command: `aws ec2 stop-instances --instance-ids i-04d819bc3301fa78e --region us-east-1\naws ec2 wait instance-stopped --instance-ids i-04d819bc3301fa78e --region us-east-1`,
      },
      {
        description: 'Resize instance type to c6i.xlarge and start the instance.',
        kind: 'aws-cli',
        command: `aws ec2 modify-instance-attribute --instance-id i-04d819bc3301fa78e --instance-type '{"Value": "c6i.xlarge"}' --region us-east-1\naws ec2 start-instances --instance-ids i-04d819bc3301fa78e --region us-east-1`,
      },
      {
        description: 'Update Terraform instance_type configuration.',
        kind: 'terraform',
        command: `resource "aws_instance" "checkout_edge_proxy_02" {\n  ami           = var.proxy_ami_id\n  instance_type = "c6i.xlarge" # Right-sized from c6i.4xlarge\n}`,
      },
    ],
    risks: [
      'Requires ~2 minute stop/start cycle; drain ALB target group first.',
      'Guaranteed network bandwidth shifts to 12.5 Gbps burst.',
    ],
    rollbackNotes: 'Drain target group, stop instance, and revert InstanceType to c6i.4xlarge if p99 latency increases.',
    approval: 'not_reviewed',
    reviewedAt: null,
    reviewedBy: null,
  },
  {
    findingId: 'fnd-1004',
    accountId: 'acc-prod-01',
    title: 'Snapshot and delete unattached 2 TB io2 EBS volume vol-0f19a842c0e7712b1',
    awsService: 'EBS',
    resourceId: 'vol-0f19a842c0e7712b1',
    region: 'us-east-1',
    severity: 'critical',
    monthlySavingsUsd: 321.0,
    problemDescription: '2,048 GiB io2 volume with 4,000 provisioned IOPS has been detached for 38 days.',
    proposedAction: 'Create a final point-in-time snapshot, verify completion, and delete the unattached io2 volume.',
    steps: [
      {
        description: 'Create a tagged final EBS snapshot before deleting the unattached volume.',
        kind: 'aws-cli',
        command: `aws ec2 create-snapshot \\\n  --volume-id vol-0f19a842c0e7712b1 \\\n  --description "Final archive before deleting orphan io2 volume" \\\n  --region us-east-1`,
      },
      {
        description: 'Delete the unattached io2 volume after verifying snapshot status is completed.',
        kind: 'aws-cli',
        command: `aws ec2 delete-volume --volume-id vol-0f19a842c0e7712b1 --region us-east-1`,
      },
      {
        description: 'Remove orphaned aws_ebs_volume block from Terraform state.',
        kind: 'terraform',
        command: `# Remove resource "aws_ebs_volume" "orphan_ledger_data_vol" after snapshot verification`,
      },
    ],
    risks: ['Volume deletion is irreversible; verify final snapshot status is "completed" first.'],
    rollbackNotes: 'Restore a new io2 volume from the final snapshot if historical block data is needed.',
    approval: 'approved',
    reviewedAt: '2026-12-25T16:10:00Z',
    reviewedBy: 'Elena Vance (Staff FinOps)',
  },
  {
    findingId: 'fnd-1001',
    accountId: 'acc-prod-01',
    title: 'Stop idle EC2 worker i-0a94c8e21f7b30912 (legacy-ingest-worker-04)',
    awsService: 'EC2',
    resourceId: 'i-0a94c8e21f7b30912',
    region: 'us-east-1',
    severity: 'critical',
    monthlySavingsUsd: 280.32,
    problemDescription: 'Instance CPU averaged 1.4% with 0.42 Mbps network throughput over 14 days.',
    proposedAction: 'Stop the instance for a 7-day quarantine soak before archiving to an AMI and terminating.',
    steps: [
      {
        description: 'Tag with quarantine metadata and stop the idle instance.',
        kind: 'aws-cli',
        command: `aws ec2 stop-instances --instance-ids i-0a94c8e21f7b30912 --region us-east-1`,
      },
      {
        description: 'Decommission Terraform module after 7-day soak window.',
        kind: 'terraform',
        command: `# Set count = 0 or remove legacy_ingest_worker_04 module after 7-day soak`,
      },
    ],
    risks: ['Ephemeral instance store volumes (if present) are cleared on stop; verify EBS-backed root only.'],
    rollbackNotes: 'Run aws ec2 start-instances --instance-ids i-0a94c8e21f7b30912 to resume immediately.',
    approval: 'not_reviewed',
    reviewedAt: null,
    reviewedBy: null,
  },
  {
    findingId: 'fnd-1006',
    accountId: 'acc-prod-01',
    title: 'Archive stopped EC2 instance i-0e42f9a811b3022c1 and release 1.2 TB EBS volumes',
    awsService: 'EC2',
    resourceId: 'i-0e42f9a811b3022c1',
    region: 'us-east-1',
    severity: 'high',
    monthlySavingsUsd: 96.0,
    problemDescription: 'Stopped EC2 node has retained 1.2 TB of attached gp3 EBS storage for 73 days.',
    proposedAction: 'Create a compressed AMI backup and terminate the instance so DeleteOnTermination cleans up attached storage.',
    steps: [
      {
        description: 'Create an archive AMI preserving root and data volumes.',
        kind: 'aws-cli',
        command: `aws ec2 create-image --instance-id i-0e42f9a811b3022c1 --name "archive-q3-loadgen-driver-02" --region us-east-1`,
      },
      {
        description: 'Remove module from Terraform after verifying AMI readiness.',
        kind: 'terraform',
        command: `# Remove q3_loadgen_driver_02 resource after AMI verification`,
      },
    ],
    risks: ['Confirm EBS snapshot creation completes before terminating instance.'],
    rollbackNotes: 'Launch a fresh EC2 instance from the archived AMI if regression testing resumes.',
    approval: 'not_reviewed',
    reviewedAt: null,
    reviewedBy: null,
  },
  {
    findingId: 'fnd-2002',
    accountId: 'acc-stg-02',
    title: 'Stop idle GPU sandbox g4dn.xlarge in staging',
    awsService: 'EC2',
    resourceId: 'i-05aa8122f90e1123b',
    region: 'us-west-2',
    severity: 'critical',
    monthlySavingsUsd: 383.98,
    problemDescription: 'Staging GPU node has been idle (<1% CPU) for 14 continuous days.',
    proposedAction: 'Stop the instance and configure an EventBridge stop schedule at 20:00 local time.',
    steps: [
      {
        description: 'Stop idle staging GPU sandbox instance.',
        kind: 'aws-cli',
        command: `aws ec2 stop-instances --instance-ids i-05aa8122f90e1123b --region us-west-2`,
      },
      {
        description: 'Configure scheduled stop rule in Terraform.',
        kind: 'terraform',
        command: `# Add aws_scheduler_schedule for staging GPU nightly auto-stop`,
      },
    ],
    risks: ['In-memory notebook state is lost when stopped.'],
    rollbackNotes: 'Start instance again on demand via AWS Console or CLI.',
    approval: 'not_reviewed',
    reviewedAt: null,
    reviewedBy: null,
  },
  {
    findingId: 'fnd-3001',
    accountId: 'acc-data-03',
    title: 'Right-size EU Spark driver from r6i.4xlarge to r6i.xlarge',
    awsService: 'EC2',
    resourceId: 'i-0112233445566aabb',
    region: 'eu-west-1',
    severity: 'critical',
    monthlySavingsUsd: 619.77,
    problemDescription: '128 GB memory driver uses <20% RAM and <5% CPU.',
    proposedAction: 'Update Terraform instance_type to r6i.xlarge during off-peak window.',
    steps: [
      {
        description: 'Resize EU Spark driver instance type to r6i.xlarge.',
        kind: 'aws-cli',
        command: `aws ec2 modify-instance-attribute --instance-id i-0112233445566aabb --instance-type '{"Value":"r6i.xlarge"}' --region eu-west-1`,
      },
      {
        description: 'Persist instance_type change in Terraform.',
        kind: 'terraform',
        command: `resource "aws_instance" "eu_spark_driver_01" {\n  instance_type = "r6i.xlarge"\n}`,
      },
    ],
    risks: ['Verify Spark driver heap configuration is <= 24 GB.'],
    rollbackNotes: 'Revert instance_type to r6i.4xlarge if OOM events occur.',
    approval: 'not_reviewed',
    reviewedAt: null,
    reviewedBy: null,
  },
];

const INITIAL_ACTIVITY: ActivityEvent[] = [
  {
    id: 'act-1',
    accountId: 'acc-prod-01',
    timestamp: '2026-12-26T10:30:04Z',
    actor: 'FinSight Scanner',
    action: 'Completed read-only inventory & Cost Explorer scan',
    target: '418 resources · 18 findings',
    category: 'scan',
  },
  {
    id: 'act-2',
    accountId: 'acc-prod-01',
    timestamp: '2026-12-25T16:10:00Z',
    actor: 'Elena Vance',
    action: 'Approved remediation plan',
    target: 'vol-0f19a842c0e7712b1 ($321.00/mo)',
    category: 'remediation',
  },
  {
    id: 'act-3',
    accountId: 'acc-prod-01',
    timestamp: '2026-12-25T14:00:00Z',
    actor: 'Marcus Thorne',
    action: 'Marked finding Resolved after archival & deletion',
    target: 'vol-0c44f891a20e3190b',
    category: 'finding',
  },
  {
    id: 'act-4',
    accountId: 'acc-prod-01',
    timestamp: '2026-12-24T11:00:00Z',
    actor: 'Marcus Thorne',
    action: 'Marked finding Resolved after EIP release',
    target: 'eipalloc-0e918273645aabbcc',
    category: 'finding',
  },
];

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'notif-1',
    title: 'Critical RDS underutilization detected',
    description: 'db-prod-reporting-v1 has an estimated $1,051.20/mo savings opportunity.',
    timestamp: '2026-12-26T10:30:00Z',
    severity: 'critical',
    read: false,
    linkTo: '/app/findings/fnd-1002',
  },
  {
    id: 'notif-2',
    title: 'Scan scn-2026-1226-01 completed',
    description: '418 resources evaluated in 112s across us-east-1, us-west-2, and eu-west-1.',
    timestamp: '2026-12-26T10:30:04Z',
    severity: 'info',
    read: false,
    linkTo: '/app/scans/scn-2026-1226-01',
  },
  {
    id: 'notif-3',
    title: 'Remediation approved by Elena Vance',
    description: 'Unattached io2 volume vol-0f19a842c0e7712b1 ready for manual CLI execution.',
    timestamp: '2026-12-25T16:10:00Z',
    severity: 'medium',
    read: true,
    linkTo: '/app/remediation',
  },
];

const INITIAL_RULES: DetectionRuleConfig[] = [
  {
    id: 'ebs_unattached',
    name: 'ebs_unattached',
    awsService: 'EBS',
    description: 'Detects EBS volumes in the available state with zero attached instances.',
    enabled: true,
    defaultSeverity: 'high',
    lookbackDays: 14,
    thresholdLabel: 'State = available > 7 days',
    formulaDescription: '(Size GiB × Regional GB Rate) + Provisioned IOPS Cost',
  },
  {
    id: 'eip_unassociated',
    name: 'eip_unassociated',
    awsService: 'VPC',
    description: 'Detects Elastic IPv4 addresses without an associated ENI or running instance.',
    enabled: true,
    defaultSeverity: 'low',
    lookbackDays: 7,
    thresholdLabel: 'AssociationId = null > 7 days',
    formulaDescription: '$0.005/hr × 730 hours = $3.65/mo',
  },
  {
    id: 'ec2_idle',
    name: 'ec2_idle',
    awsService: 'EC2',
    description: 'Analyzes CPU, memory, and network CloudWatch metrics over 14 days to flag idle or oversized compute.',
    enabled: true,
    defaultSeverity: 'critical',
    lookbackDays: 14,
    thresholdLabel: 'Avg CPU < 5.0% · Network < 2.0 Mbps',
    formulaDescription: '(Current Rate − Target Rate) × 730 hours',
  },
  {
    id: 'ec2_stopped_with_volumes',
    name: 'ec2_stopped_with_volumes',
    awsService: 'EC2',
    description: 'Detects stopped EC2 instances retaining attached EBS volumes and reports ongoing storage cost separately.',
    enabled: true,
    defaultSeverity: 'high',
    lookbackDays: 30,
    thresholdLabel: 'State = stopped > 30 days · Attached EBS > 100 GiB',
    formulaDescription: 'Attached EBS GiB × Regional GB Rate',
  },
  {
    id: 'snapshot_old',
    name: 'snapshot_old',
    awsService: 'EBS',
    description: 'Flags manual EBS snapshots older than the retention threshold (90 days) for human review.',
    enabled: true,
    defaultSeverity: 'medium',
    lookbackDays: 90,
    thresholdLabel: 'Age > 90 days · No active AMI link',
    formulaDescription: 'Stored GiB × $0.05/GB-month',
  },
  {
    id: 'rds_idle',
    name: 'rds_idle',
    awsService: 'RDS',
    description: 'Evaluates RDS CPU and active DatabaseConnections over 14 days for conservative downsizing.',
    enabled: true,
    defaultSeverity: 'critical',
    lookbackDays: 14,
    thresholdLabel: 'Max Connections < 5 or P95 CPU < 15%',
    formulaDescription: '(Current Hourly − Target Hourly) × 730 × Multi-AZ',
  },
];

const INITIAL_SETTINGS: SettingsState = {
  profile: {
    fullName: 'Elena Vance',
    email: 'elena.vance@acme-cloud.io',
    role: 'Principal Cloud FinOps Architect',
    timezone: 'America/Los_Angeles (UTC-8)',
  },
  preferences: {
    defaultCurrency: 'USD',
    defaultRegionFilter: 'all',
    requireApprovalBeforeComplete: true,
    compactTables: false,
  },
  notifications: {
    criticalFindingsAlert: true,
    weeklySavingsDigest: true,
    scanCompletionAlert: false,
    slackWebhookConfigured: false,
  },
  awsIntegration: {
    connectionStatus: 'Planned Integration — Not Connected',
    roleArn: 'arn:aws:iam::482910443912:role/FinSightReadOnlyAuditRole',
    externalId: 'finsight-ext-98f21a4b-mock',
    readOnlyPolicyPreview: READ_ONLY_IAM_POLICY,
  },
  security: {
    mfaEnforced: false,
    sessionTimeoutMinutes: 60,
    readOnlyModeLocked: true,
    auditRetentionDays: 365,
  },
};

function computeDailyServiceSeries(
  multiplier: number,
  daysCount: number,
  offsetDays: number,
  leaveTrailingDayNull: boolean
): {
  daily: DailyCost[];
  totals: Record<'EC2' | 'RDS' | 'EBS' | 'S3' | 'VPC', number>;
} {
  const endDate = new Date('2026-12-26T00:00:00Z');
  const daily: DailyCost[] = [];
  const totals = { EC2: 0, RDS: 0, EBS: 0, S3: 0, VPC: 0 };

  for (let i = daysCount - 1; i >= 0; i--) {
    const dayIndex = i + offsetDays;
    const d = new Date(endDate.getTime() - dayIndex * 86400000);
    const dateLabel = d.toISOString().slice(5, 10);
    // Final trailing day (2026-12-26) is still finalizing in Cost Explorer -> null (missing data, NOT $0)
    const isPendingSync = leaveTrailingDayNull && dayIndex === 0;
    const wave = Math.sin(dayIndex * 0.45) * 42 + (dayIndex % 7 < 2 ? -55 : 22);
    // Mild upward slope toward current period so prior-period comparisons are realistic and deterministic
    const trendFactor = 1 - Math.min(0.18, dayIndex * 0.0014);

    const rows: ['EC2' | 'RDS' | 'EBS' | 'S3' | 'VPC', number | null][] = [
      ['EC2', isPendingSync ? null : roundUsd((435 + wave * 0.45) * multiplier * trendFactor)],
      ['RDS', isPendingSync ? null : roundUsd((302 + wave * 0.25) * multiplier * (0.98 + trendFactor * 0.02))],
      ['EBS', isPendingSync ? null : roundUsd((138 + wave * 0.1) * multiplier)],
      ['S3', isPendingSync ? null : roundUsd((86 + wave * 0.12) * multiplier * trendFactor)],
      ['VPC', isPendingSync ? null : roundUsd((62 + wave * 0.08) * multiplier * trendFactor)],
    ];

    for (const [service, usd] of rows) {
      daily.push({ date: dateLabel, service, usd });
      if (usd !== null) {
        totals[service] = roundUsd(totals[service] + usd);
      }
    }
  }

  return { daily, totals };
}

function generateCostData(accountId: string, range: '7d' | '30d' | '90d'): CostSummary {
  const multiplier = accountId === 'acc-prod-01' ? 1 : accountId === 'acc-stg-02' ? 0.34 : 0.42;
  const daysCount = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  const endDate = new Date('2026-12-26T00:00:00Z');
  const startDate = new Date(endDate.getTime() - (daysCount - 1) * 86400000);
  const prevEndDate = new Date(startDate.getTime() - 86400000);
  const prevStartDate = new Date(prevEndDate.getTime() - (daysCount - 1) * 86400000);

  const currentSeries = computeDailyServiceSeries(multiplier, daysCount, 0, true);
  const previousSeries = computeDailyServiceSeries(multiplier, daysCount, daysCount, false);
  const daily = currentSeries.daily;

  const serviceMeta: {
    key: 'EC2' | 'RDS' | 'EBS' | 'S3' | 'VPC';
    service: string;
    topResources: ServiceSpendSummary['topResources'];
  }[] = [
    {
      key: 'EC2',
      service: 'Amazon EC2',
      topResources: [
        { resourceId: 'i-04d819bc3301fa78e', region: 'us-east-1', monthlyCost: roundUsd(496.4 * multiplier), usageType: 'BoxUsage:c6i.4xlarge' },
        { resourceId: 'i-07e4a21c90b11234a', region: 'us-east-1', monthlyCost: roundUsd(367.92 * multiplier), usageType: 'BoxUsage:r6i.2xlarge' },
        { resourceId: 'i-0a94c8e21f7b30912', region: 'us-east-1', monthlyCost: roundUsd(280.32 * multiplier), usageType: 'BoxUsage:m6i.2xlarge' },
      ],
    },
    {
      key: 'RDS',
      service: 'Amazon RDS',
      topResources: [
        { resourceId: 'db-prod-reporting-v1', region: 'us-east-1', monthlyCost: roundUsd(1401.6 * multiplier), usageType: 'Multi-AZ:db.r6g.2xlarge' },
        { resourceId: 'db-auth-audit-replica', region: 'us-west-2', monthlyCost: roundUsd(259.88 * multiplier), usageType: 'InstanceUsage:db.m6i.xlarge' },
      ],
    },
    {
      key: 'EBS',
      service: 'Amazon EBS',
      topResources: [
        { resourceId: 'vol-0f19a842c0e7712b1', region: 'us-east-1', monthlyCost: roundUsd(321.0 * multiplier), usageType: 'EBS:VolumeUsage.io2' },
        { resourceId: 'vol-09c2b114e8a30049d', region: 'us-east-1', monthlyCost: roundUsd(153.6 * multiplier), usageType: 'EBS:VolumeUsage.gp2' },
      ],
    },
    {
      key: 'S3',
      service: 'Amazon S3',
      topResources: [
        { resourceId: 's3://acme-telemetry-lake', region: 'us-east-1', monthlyCost: roundUsd(1620.0 * multiplier), usageType: 'TimedStorage-ByteHrs' },
        { resourceId: 's3://acme-clickstream-raw', region: 'us-east-1', monthlyCost: roundUsd(590.0 * multiplier), usageType: 'Requests-Tier1' },
      ],
    },
    {
      key: 'VPC',
      service: 'Amazon VPC',
      topResources: [
        { resourceId: 'nat-094a22c810e12b', region: 'us-east-1', monthlyCost: roundUsd(920.0 * multiplier), usageType: 'NatGateway-Bytes' },
        { resourceId: 'eipalloc-0a781b2294c10391f', region: 'us-east-1', monthlyCost: 3.65, usageType: 'PublicIPv4:IdleAddress' },
      ],
    },
  ];

  const totalUsd = roundUsd(
    Object.values(currentSeries.totals).reduce((sum, v) => sum + v, 0)
  );
  const previousTotalUsd = roundUsd(
    Object.values(previousSeries.totals).reduce((sum, v) => sum + v, 0)
  );

  const byService: ServiceSpendSummary[] = [
    ...serviceMeta.map((m) => {
      const usd = currentSeries.totals[m.key];
      const previousUsd = previousSeries.totals[m.key];
      const changePercent =
        previousUsd > 0 ? Number((((usd - previousUsd) / previousUsd) * 100).toFixed(1)) : 0;
      const sharePercent =
        totalUsd > 0 ? Number(((usd / totalUsd) * 100).toFixed(1)) : 0;
      return {
        service: m.service,
        usd,
        previousUsd,
        changePercent,
        sharePercent,
        topResources: m.topResources,
      };
    }),
    {
      service: 'Amazon Glacier',
      usd: 0,
      previousUsd: 0,
      changePercent: 0,
      sharePercent: 0,
      topResources: [],
    },
  ];

  const previous: PeriodTotals = {
    periodStart: prevStartDate.toISOString().slice(0, 10),
    periodEnd: prevEndDate.toISOString().slice(0, 10),
    totalUsd: previousTotalUsd,
    byService: byService.map((s) => ({
      ...s,
      usd: s.previousUsd,
      previousUsd: s.previousUsd,
      sharePercent:
        previousTotalUsd > 0 ? Number(((s.previousUsd / previousTotalUsd) * 100).toFixed(1)) : 0,
      changePercent: 0,
    })),
  };

  // Monthly trend stays grounded on 30-day totals regardless of active range selector
  const month30 = range === '30d' ? { totalUsd, previousTotalUsd } : (() => {
    const cur = computeDailyServiceSeries(multiplier, 30, 0, true);
    const prev = computeDailyServiceSeries(multiplier, 30, 30, false);
    return {
      totalUsd: roundUsd(Object.values(cur.totals).reduce((s, v) => s + v, 0)),
      previousTotalUsd: roundUsd(Object.values(prev.totals).reduce((s, v) => s + v, 0)),
    };
  })();

  const monthlyTrend: MonthlySpendPoint[] = [
    { month: 'Jul', spend: roundUsd(24120 * multiplier) },
    { month: 'Aug', spend: roundUsd(25380 * multiplier) },
    { month: 'Sep', spend: roundUsd(26140 * multiplier) },
    { month: 'Oct', spend: roundUsd(26890 * multiplier) },
    { month: 'Nov', spend: month30.previousTotalUsd },
    { month: 'Dec', spend: month30.totalUsd, projected: roundUsd((month30.totalUsd / 29) * 31) },
  ];

  return {
    accountId,
    range,
    periodStart: startDate.toISOString().slice(0, 10),
    periodEnd: endDate.toISOString().slice(0, 10),
    totalUsd,
    byService,
    daily,
    previous,
    dataFreshAt: '2026-12-26T10:30:00Z',
    monthlyTrend,
    isMockData: true,
  };
}

class MockFinSightApi implements FinSightApi {
  private findings: Finding[] = structuredClone(INITIAL_FINDINGS);
  private scans: Scan[] = structuredClone(INITIAL_SCANS);
  private scanSnapshots: Record<string, string[]> = structuredClone(SCAN_FINDING_SNAPSHOTS);
  private remediationPlans: RemediationPlan[] = structuredClone(INITIAL_REMEDIATION_PLANS);
  private rules: DetectionRuleConfig[] = structuredClone(INITIAL_RULES);
  private activity: ActivityEvent[] = structuredClone(INITIAL_ACTIVITY);
  private notifications: NotificationItem[] = structuredClone(INITIAL_NOTIFICATIONS);
  private settings: SettingsState = structuredClone(INITIAL_SETTINGS);
  private simulateErrors = false;
  private activeAccountId = 'acc-prod-01';
  private pendingScanTimers = new Set<ReturnType<typeof setTimeout>>();
  private currentUser: AuthUser | null = {
    id: 'demo-user-01',
    email: 'elena.vance@acme-cloud.io',
    fullName: 'Elena Vance',
    role: 'Principal Cloud FinOps Architect',
    mode: 'demo',
  };

  setSimulatedErrorMode(enabled: boolean): void {
    this.simulateErrors = enabled;
  }

  getSimulatedErrorMode(): boolean {
    return this.simulateErrors;
  }

  async resetDemoData(): Promise<void> {
    for (const timer of this.pendingScanTimers) {
      clearTimeout(timer);
    }
    this.pendingScanTimers.clear();
    this.findings = structuredClone(INITIAL_FINDINGS);
    this.scans = structuredClone(INITIAL_SCANS);
    this.scanSnapshots = structuredClone(SCAN_FINDING_SNAPSHOTS);
    this.remediationPlans = structuredClone(INITIAL_REMEDIATION_PLANS);
    this.rules = structuredClone(INITIAL_RULES);
    this.activity = structuredClone(INITIAL_ACTIVITY);
    this.notifications = structuredClone(INITIAL_NOTIFICATIONS);
    this.settings = structuredClone(INITIAL_SETTINGS);
    this.simulateErrors = false;
    this.activeAccountId = 'acc-prod-01';

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('finsight.findings.presets.v1');
        window.localStorage.removeItem('finsight.notifications.read.v1');
        window.localStorage.removeItem('finsight.demoWalkthrough.dismissed.v1');
      } catch {
        // Ignore storage errors in restricted contexts
      }
    }
  }

  private async simulateLatency(ms = 140, where = 'FinSight Mock API'): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
    if (this.simulateErrors) {
      throw new FinSightApiError(
        'Cost Explorer and CloudWatch telemetry request timed out in error simulation mode.',
        'SIMULATED_UPSTREAM_TIMEOUT',
        true,
        where,
        'Click Retry Request or disable "Simulate API Error" under Settings → Security & Guardrails.'
      );
    }
  }

  async me(): Promise<AuthUser | null> {
    await this.simulateLatency(60, 'Auth Session Check');
    return this.currentUser ? structuredClone(this.currentUser) : null;
  }

  async getAuthConfig(): Promise<{ google_enabled: boolean }> {
    return { google_enabled: false };
  }

  async loginWithGoogle(_credential: string): Promise<LoginResult> {
    throw new FinSightApiError(
      'Google sign-in is not available in demo mode.',
      'AUTH_GOOGLE_UNAVAILABLE',
      false,
      'Authentication',
      'Use the demo workstation or connect the live FastAPI backend.'
    );
  }

  async login(
    email: string,
    password: string,
    _totpCode?: string
  ): Promise<LoginResult> {
    await this.simulateLatency(180, 'Login Endpoint');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.includes('@') || password.length < 8) {
      throw new FinSightApiError(
        'Invalid credentials supplied.',
        'AUTH_INVALID',
        false,
        'Authentication',
        'Enter a valid work email and password of at least 8 characters.'
      );
    }
    const user: AuthUser = {
      id: 'demo-user-01',
      email: cleanEmail,
      fullName: this.settings.profile.fullName,
      role: this.settings.profile.role,
      mode: 'demo',
    };
    this.currentUser = user;
    return { accessToken: 'demo-in-memory-token', user: structuredClone(user) };
  }

  async register(input: {
    fullName: string;
    email: string;
    password: string;
    role: string;
  }): Promise<LoginResult> {
    return this.login(input.email, input.password);
  }

  async exportAccount(): Promise<Record<string, unknown>> {
    return {
      user: this.currentUser,
      findings: this.findings,
      note: 'Demo export contains in-browser sample data only.',
    };
  }

  async deleteAccount(_password: string): Promise<{ detail: string }> {
    this.currentUser = null;
    return { detail: 'Demo session cleared.' };
  }

  async getFindingsSummary(
    q: Omit<FindingQuery, 'page' | 'pageSize' | 'sort'>
  ): Promise<FindingsSummary> {
    await this.simulateLatency(80, 'Findings Summary');
    const matched = filterFindings(this.findings, q);
    const open = matched.filter((f) => f.status === 'open');
    const accepted = matched.filter((f) => f.status === 'accepted');
    const actionable = matched.filter((f) => f.status === 'open' || f.status === 'accepted');
    return {
      total: matched.length,
      openCount: open.length,
      acceptedCount: accepted.length,
      openAcceptedCount: actionable.length,
      potentialMonthlySavings: roundUsd(
        actionable.reduce((sum, f) => sum + f.savings.monthlyUsd, 0)
      ),
      regions: Array.from(new Set(matched.map((f) => f.region))).sort((a, b) =>
        a.localeCompare(b)
      ),
    };
  }

  async listFindings(q: FindingQuery): Promise<Paged<Finding>> {
    if (q.accountId) this.activeAccountId = q.accountId;
    await this.simulateLatency(150, 'Findings Query');
    return structuredClone(queryFindings(this.findings, q));
  }

  async getFinding(id: string): Promise<Finding | null> {
    await this.simulateLatency(120, `Finding Detail (${id})`);
    const found = this.findings.find((f) => f.id === id);
    return found ? structuredClone(found) : null;
  }

  async updateFindingStatus(id: string, status: FindingStatus): Promise<Finding> {
    await this.simulateLatency(130, `Update Finding Status (${id})`);
    const target = this.findings.find((f) => f.id === id);
    if (!target) {
      throw new FinSightApiError(
        `Finding ${id} was not found.`,
        'NOT_FOUND',
        false,
        'Findings Service',
        'Return to the Findings ledger and select an active finding.'
      );
    }
    target.status = status;
    target.savings = {
      ...target.savings,
      priceRetrievedAt: new Date().toISOString(),
    };
    this.activity.unshift({
      id: `act-${Date.now()}`,
      accountId: target.accountId,
      timestamp: new Date().toISOString(),
      actor: this.settings.profile.fullName,
      action: `Updated finding status to ${status}`,
      target: target.resourceId,
      category: 'finding',
    });
    return structuredClone(target);
  }

  async listScans(accountId = 'acc-prod-01'): Promise<Scan[]> {
    this.activeAccountId = accountId;
    await this.simulateLatency(130, 'Scans History');
    return structuredClone(this.scans.filter((s) => s.accountId === accountId));
  }

  async getScan(id: string): Promise<Scan | null> {
    await this.simulateLatency(90, `Scan Detail (${id})`);
    const found = this.scans.find((s) => s.id === id);
    return found ? structuredClone(found) : null;
  }

  async startScan(accountId = 'acc-prod-01', regions?: string[]): Promise<Scan> {
    this.activeAccountId = accountId;
    await this.simulateLatency(150, 'Start Read-Only Scan');
    const previous = this.scans.find((s) => s.accountId === accountId) ?? null;
    const accountFindings = this.findings.filter((f) => f.accountId === accountId);
    const openFindings = accountFindings.filter((f) => f.status === 'open' || f.status === 'accepted');
    const { potentialMonthlySavings } = summarizeOpenFindings(accountFindings);

    const now = new Date();
    const scanId = `scn-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(10 + Math.random() * 89)}`;

    const scan: Scan = {
      id: scanId,
      accountId,
      startedAt: now.toISOString(),
      status: 'running',
      progress: { stage: 'discovering', percent: 18 },
      resourcesScanned: (previous?.resourcesScanned ?? 320) + 4,
      findingsCount: openFindings.length,
      totalMonthlySavingsUsd: potentialMonthlySavings,
      triggeredBy: `Manual Run (${this.settings.profile.fullName})`,
      regions: regions && regions.length > 0 ? regions : ['us-east-1', 'us-west-2', 'eu-west-1'],
    };

    this.scans.unshift(scan);
    this.scanSnapshots[scanId] = openFindings.map((f) => f.id);

    // Advance scan through real API-polled stages via background transitions
    const transitions: { delay: number; stage: ScanStage; percent: number; complete?: boolean }[] = [
      { delay: 420, stage: 'collecting_metrics', percent: 48 },
      { delay: 840, stage: 'evaluating_rules', percent: 76 },
      { delay: 1260, stage: 'calculating_savings', percent: 94 },
      { delay: 1650, stage: 'calculating_savings', percent: 100, complete: true },
    ];

    for (const step of transitions) {
      const timer = setTimeout(() => {
        this.pendingScanTimers.delete(timer);
        const target = this.scans.find((s) => s.id === scanId);
        if (!target) return;
        target.progress = { stage: step.stage, percent: step.percent };
        if (step.complete) {
          target.status = 'completed';
          const finished = new Date();
          target.finishedAt = finished.toISOString();
          target.durationSeconds = Math.max(
            2,
            Math.round((finished.getTime() - new Date(target.startedAt).getTime()) / 1000)
          );
          this.activity.unshift({
            id: `act-${Date.now()}`,
            accountId,
            timestamp: target.finishedAt,
            actor: this.settings.profile.fullName,
            action: 'Completed simulated read-only scan',
            target: `${target.resourcesScanned} resources · ${target.findingsCount} findings`,
            category: 'scan',
          });
        }
      }, step.delay);
      this.pendingScanTimers.add(timer);
    }

    return structuredClone(scan);
  }

  async compareScans(a: string, b: string): Promise<ScanComparison> {
    await this.simulateLatency(130, `Compare Scans (${a} vs ${b})`);
    const baseIds = new Set(this.scanSnapshots[a] ?? []);
    const targetIds = new Set(this.scanSnapshots[b] ?? []);

    const byId = new Map(this.findings.map((f) => [f.id, f]));
    const newFindings: Finding[] = [];
    const resolvedFindings: Finding[] = [];
    const unchangedFindings: Finding[] = [];

    for (const id of targetIds) {
      const finding = byId.get(id);
      if (!finding) continue;
      if (baseIds.has(id)) {
        unchangedFindings.push(finding);
      } else {
        newFindings.push(finding);
      }
    }

    for (const id of baseIds) {
      if (!targetIds.has(id)) {
        const finding = byId.get(id);
        if (finding) resolvedFindings.push(finding);
      }
    }

    return structuredClone({
      baseScanId: a,
      targetScanId: b,
      newFindings,
      resolvedFindings,
      unchangedFindings,
    });
  }

  async getCostSummary(
    range: '7d' | '30d' | '90d',
    accountId = 'acc-prod-01',
    _options?: { refresh?: boolean }
  ): Promise<CostSummary> {
    this.activeAccountId = accountId;
    await this.simulateLatency(180, 'Cost Explorer Summary');
    return generateCostData(accountId, range);
  }

  async getCostChanges(
    range: '7d' | '30d' | '90d',
    accountId = 'acc-prod-01',
    _options?: { refresh?: boolean }
  ): Promise<CostChange[]> {
    this.activeAccountId = accountId;
    await this.simulateLatency(140, 'Cost Changes Waterfall');
    const summary = generateCostData(accountId, range);
    return deriveCostChanges(summary);
  }

  private buildDerivedRemediationPlan(finding: Finding): RemediationPlan {
    return {
      findingId: finding.id,
      accountId: finding.accountId,
      title: `Review ${finding.ruleName}: ${finding.resourceId}`,
      awsService: finding.awsService,
      resourceId: finding.resourceId,
      region: finding.region,
      severity: finding.severity,
      monthlySavingsUsd: finding.savings.monthlyUsd,
      problemDescription: finding.title,
      proposedAction:
        finding.explanation?.operationalContext ??
        'Verify resource ownership and capture a backup or snapshot before modifying.',
      steps: [
        {
          description: 'Inspect current resource metadata using read-only AWS CLI describe command.',
          kind: 'aws-cli',
          command: `aws ec2 describe-tags --filters "Name=resource-id,Values=${finding.resourceId}" --region ${finding.region}`,
        },
        {
          description: 'Document infrastructure change in Terraform prior to applying.',
          kind: 'terraform',
          command: `# Review ${finding.resourceId} (${finding.resourceType}) in your Terraform stack`,
        },
      ],
      risks: finding.savings.limitations,
      rollbackNotes: 'Take a snapshot or backup configuration before making any manual changes.',
      approval: 'not_reviewed',
      reviewedAt: null,
      reviewedBy: null,
    };
  }

  async getRemediationPlan(findingId: string): Promise<RemediationPlan | null> {
    await this.simulateLatency(120, `Remediation Plan (${findingId})`);
    const existing = this.remediationPlans.find((p) => p.findingId === findingId);
    if (existing) return structuredClone(existing);

    const finding = this.findings.find((f) => f.id === findingId);
    if (!finding) return null;

    return this.buildDerivedRemediationPlan(finding);
  }

  async listRemediationPlans(accountId = 'acc-prod-01'): Promise<RemediationPlan[]> {
    this.activeAccountId = accountId;
    await this.simulateLatency(150, 'Remediation Queue');
    return structuredClone(this.remediationPlans.filter((p) => p.accountId === accountId));
  }

  async reviewPlan(
    findingId: string,
    decision: RemediationApproval
  ): Promise<RemediationPlan> {
    await this.simulateLatency(140, `Review Remediation (${findingId})`);
    let plan = this.remediationPlans.find((p) => p.findingId === findingId);
    if (!plan) {
      const finding = this.findings.find((f) => f.id === findingId);
      if (!finding) {
        throw new FinSightApiError(
          `Remediation plan for finding ${findingId} was not found.`,
          'NOT_FOUND',
          false,
          'Remediation Queue',
          'Refresh the remediation list and select an existing finding plan.'
        );
      }
      plan = this.buildDerivedRemediationPlan(finding);
      this.remediationPlans.unshift(plan);
    }
    plan.approval = decision;
    plan.reviewedAt = new Date().toISOString();
    plan.reviewedBy = this.settings.profile.fullName;

    const finding = this.findings.find((f) => f.id === findingId);
    if (finding && decision === 'approved' && finding.status === 'open') {
      finding.status = 'accepted';
    } else if (finding && decision === 'rejected' && finding.status === 'accepted') {
      finding.status = 'open';
    }

    this.activity.unshift({
      id: `act-${Date.now()}`,
      accountId: plan.accountId,
      timestamp: plan.reviewedAt,
      actor: this.settings.profile.fullName,
      action: `Recorded remediation review: ${decision}`,
      target: plan.resourceId,
      category: 'remediation',
    });

    return structuredClone(plan);
  }

  async listRules(): Promise<DetectionRuleConfig[]> {
    await this.simulateLatency(110, 'Detection Rules');
    return structuredClone(this.rules);
  }

  async setRuleEnabled(id: RuleId, enabled: boolean): Promise<DetectionRuleConfig> {
    await this.simulateLatency(110, `Toggle Rule (${id})`);
    const rule = this.rules.find((r) => r.id === id);
    if (!rule) {
      throw new FinSightApiError(
        `Detection rule ${id} was not found.`,
        'NOT_FOUND',
        false,
        'Rules Configuration',
        'Reload Settings to sync available detection rules.'
      );
    }
    rule.enabled = enabled;
    return structuredClone(rule);
  }

  async explainFinding(findingId: string): Promise<FindingExplanation> {
    await this.simulateLatency(260, `AI Explanation (${findingId})`);
    const finding = this.findings.find((f) => f.id === findingId);
    if (!finding) {
      throw new FinSightApiError(
        `Unable to generate explanation because finding ${findingId} was not found.`,
        'NOT_FOUND',
        false,
        'Evidence Assistant',
        'Return to the Findings table and pick a valid finding.'
      );
    }
    if (finding.explanation) {
      return structuredClone(finding.explanation);
    }
    return {
      text: `${finding.title}. Observed across ${finding.evidence.length} telemetry metrics.`,
      generatedAt: new Date().toISOString(),
      model: 'gemini-2.5-flash',
    };
  }

  async getAccounts(): Promise<AwsAccount[]> {
    await this.simulateLatency(90, 'AWS Accounts');
    return structuredClone(ACCOUNTS);
  }

  async getOverview(accountId: string, region?: string): Promise<OverviewSummary> {
    this.activeAccountId = accountId;
    await this.simulateLatency(180, 'Overview Workspace');
    const accountFindings = this.findings.filter(
      (f) => f.accountId === accountId && (!region || region === 'all' || f.region === region)
    );
    const accountScans = this.scans.filter((s) => s.accountId === accountId);
    const latestScan = accountScans[0];
    const { potentialMonthlySavings, openFindingsCount, criticalFindingsCount } =
      summarizeOpenFindings(accountFindings);
    const costData = generateCostData(accountId, '30d');
    const dailyAgg = aggregateDailyCosts(costData.daily);

    return {
      accountId,
      potentialMonthlySavings,
      openFindingsCount,
      criticalFindingsCount,
      resourcesScanned: latestScan?.resourcesScanned ?? 0,
      lastScanAt: latestScan?.finishedAt ?? latestScan?.startedAt ?? new Date().toISOString(),
      savingsByRule: groupSavingsByRule(accountFindings),
      findingsBySeverity: groupFindingsBySeverity(accountFindings),
      spendingByService: costData.byService
        .filter((s) => s.usd > 0)
        .map((s) => ({
          service: s.service.replace('Amazon ', ''),
          spend: s.usd,
        })),
      dailyCostTrend: dailyAgg.slice(-14).map((d) => ({
        date: d.date,
        spend: d.total,
      })),
      topOpportunities: [...accountFindings]
        .filter((f) => f.status === 'open' || f.status === 'accepted')
        .sort((a, b) => b.savings.monthlyUsd - a.savings.monthlyUsd)
        .slice(0, 5),
      recentScans: accountScans.slice(0, 4),
      recentFindings: [...accountFindings]
        .sort((a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime())
        .slice(0, 5),
      recentActivity: this.activity
        .filter((a) => a.accountId === accountId || accountId === 'acc-prod-01')
        .slice(0, 5),
    };
  }

  async getNotifications(): Promise<NotificationItem[]> {
    await this.simulateLatency(80, 'Notifications');
    return structuredClone(this.notifications);
  }

  async markNotificationRead(id: string): Promise<void> {
    await this.simulateLatency(50, 'Mark Notification Read');
    const target = this.notifications.find((n) => n.id === id);
    if (target) target.read = true;
  }

  async markAllNotificationsRead(): Promise<void> {
    await this.simulateLatency(50, 'Mark All Notifications Read');
    this.notifications.forEach((n) => {
      n.read = true;
    });
  }

  async verifyAwsConnection(
    input: AwsVerifyRequest = {}
  ): Promise<AwsConnectionVerificationResponse> {
    await this.simulateLatency(180, 'Verify AWS Connection (Demo Simulation)');
    const requestedRegions =
      input.regions && input.regions.length > 0 ? input.regions : ['us-east-1'];
    return {
      status: 'unconfigured',
      roleArnConfigured: false,
      roleArnValid: false,
      externalIdConfigured: false,
      accountIdMasked: null,
      accountIdentityMatched: false,
      temporaryCredentialsAvailable: false,
      credentialsExpireAt: null,
      primaryRegion: requestedRegions[0] ?? 'us-east-1',
      availableRegions: [],
      unavailableRegions: [],
      checks: [
        {
          name: 'demo_mode_notice',
          status: 'warning',
          detail:
            'Simulated response in demo mode. No live AWS STS AssumeRole call was executed.',
        },
        {
          name: 'aws_role_arn',
          status: 'skipped',
          detail: 'Connect FinSight to the FastAPI backend with AWS_ROLE_ARN and AWS_EXTERNAL_ID to verify live access.',
        },
        {
          name: 'service_probes',
          status: 'skipped',
          detail: input.probeServices
            ? 'Read-only EC2/RDS/Pricing probes skipped in demo mode.'
            : 'Service probes not requested.',
        },
        {
          name: 'cost_explorer_probe',
          status: 'skipped',
          detail: input.includeCostExplorer
            ? 'Cost Explorer probe skipped in demo mode.'
            : 'Cost Explorer probe not requested.',
        },
      ],
      checkedAt: new Date().toISOString(),
      errorCode: 'DEMO_MODE_SIMULATED',
      summary:
        'Demo mode is active — live AWS verification was not executed. Connect to the FastAPI backend with an IAM read-only role to run STS verification.',
    };
  }

  async getSettings(): Promise<SettingsState> {
    await this.simulateLatency(100, 'Settings');
    return structuredClone(this.settings);
  }

  async updateSettings(patch: Partial<SettingsState>): Promise<SettingsState> {
    await this.simulateLatency(140, 'Update Settings');
    this.settings = {
      ...this.settings,
      ...patch,
      profile: { ...this.settings.profile, ...(patch.profile ?? {}) },
      preferences: { ...this.settings.preferences, ...(patch.preferences ?? {}) },
      notifications: { ...this.settings.notifications, ...(patch.notifications ?? {}) },
      awsIntegration: {
        ...this.settings.awsIntegration,
        ...(patch.awsIntegration ?? {}),
        connectionStatus: 'Planned Integration — Not Connected',
      },
      security: {
        ...this.settings.security,
        ...(patch.security ?? {}),
        readOnlyModeLocked: true,
      },
    };
    return structuredClone(this.settings);
  }

  async askAssistant(
    question: string,
    context: AssistantContext
  ): Promise<AssistantAnswer> {
    await this.simulateLatency(260, 'Evidence Assistant');
    const nowIso = new Date().toISOString();
    const q = question.trim().toLowerCase();

    const accountFindings = this.findings.filter((f) => f.accountId === this.activeAccountId);
    const normalizedService = context.service?.replace(/^Amazon\s+/i, '').trim();

    let targetFinding: Finding | undefined;
    if (context.findingId) {
      targetFinding = this.findings.find((f) => f.id === context.findingId);
      if (!targetFinding) {
        return {
          text: `Insufficient evidence: finding "${context.findingId}" does not exist in the current workspace dataset.`,
          evidence: [],
          generatedAt: nowIso,
        };
      }
    } else if (normalizedService) {
      targetFinding = [...accountFindings]
        .filter(
          (f) =>
            f.awsService.toLowerCase() === normalizedService.toLowerCase() &&
            (f.status === 'open' || f.status === 'accepted')
        )
        .sort((a, b) => b.savings.monthlyUsd - a.savings.monthlyUsd)[0];
    } else {
      targetFinding = [...accountFindings]
        .filter((f) => f.status === 'open' || f.status === 'accepted')
        .sort((a, b) => b.savings.monthlyUsd - a.savings.monthlyUsd)[0];
    }

    const inferCostRange = (): '7d' | '30d' | '90d' => {
      if (!context.range) return '30d';
      const startMs = Date.parse(context.range.start);
      const endMs = Date.parse(context.range.end);
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) return '30d';
      const days = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
      if (days <= 10) return '7d';
      if (days >= 60) return '90d';
      return '30d';
    };

    // Spending / Cost Explorer question
    if (
      q.includes('spending') ||
      q.includes('spend') ||
      q.includes('bill') ||
      q.includes('increase') ||
      q.includes('cost')
    ) {
      const rangeKey = inferCostRange();
      const costSummary = generateCostData(this.activeAccountId, rangeKey);
      const prevTotal = costSummary.previous?.totalUsd ?? costSummary.totalUsd;
      const deltaUsd = roundUsd(costSummary.totalUsd - prevTotal);
      const deltaPct =
        prevTotal > 0 ? (((costSummary.totalUsd - prevTotal) / prevTotal) * 100).toFixed(1) : '0.0';

      const selectedSvcSummary = normalizedService
        ? costSummary.byService.find(
            (s) =>
              s.service.toLowerCase() === context.service?.toLowerCase() ||
              s.service.replace(/^Amazon\s+/i, '').toLowerCase() === normalizedService.toLowerCase()
          )
        : undefined;

      if (normalizedService && !selectedSvcSummary) {
        return {
          text: `Insufficient evidence: no Cost Explorer billing records exist for "${context.service}" in the selected period.`,
          evidence: [],
          generatedAt: nowIso,
        };
      }

      if (selectedSvcSummary && selectedSvcSummary.usd === 0 && selectedSvcSummary.previousUsd === 0) {
        return {
          text: `Insufficient evidence of a spend increase for ${selectedSvcSummary.service}: Cost Explorer confirms $0.00 spend in both the current (${costSummary.periodStart} to ${costSummary.periodEnd}) and previous periods.`,
          evidence: [
            {
              metric: `${selectedSvcSummary.service} Period Spend`,
              value: '$0.00 (0.0%)',
              observedAt: costSummary.dataFreshAt,
              threshold: 'Prior period: $0.00',
              window: `${costSummary.periodStart} to ${costSummary.periodEnd}`,
              source: 'AWS Cost Explorer (Demo)',
            },
          ],
          generatedAt: nowIso,
        };
      }

      const changes = deriveCostChanges(costSummary).filter((c) => c.deltaUsd > 0);
      const topDrivers = changes.slice(0, 2);

      const evidence: Evidence[] = costSummary.byService
        .filter((s) => (selectedSvcSummary ? s.service === selectedSvcSummary.service : s.usd > 0))
        .slice(0, 3)
        .map((s) => ({
          metric: `${s.service} Period Spend`,
          value: `$${s.usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${s.changePercent >= 0 ? '+' : ''}${s.changePercent}%)`,
          observedAt: costSummary.dataFreshAt,
          threshold: `Prior period: $${s.previousUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          window: `${costSummary.periodStart} to ${costSummary.periodEnd}`,
          source: 'AWS Cost Explorer (Demo)',
        }));

      const driverText = topDrivers
        .map((d) => `${d.service} (+$${d.deltaUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`)
        .join(' and ');

      const scopeSummary = selectedSvcSummary
        ? `${selectedSvcSummary.service} accounted for $${selectedSvcSummary.usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${selectedSvcSummary.changePercent >= 0 ? '+' : ''}${selectedSvcSummary.changePercent}% vs prior period, ${selectedSvcSummary.sharePercent}% share of account spend).`
        : `Account expenditure changed by ${deltaUsd >= 0 ? '+' : '-'}$${Math.abs(deltaUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${deltaPct}%) from $${prevTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} to $${costSummary.totalUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`;

      return {
        text: `${scopeSummary}\n\nLargest period increases: ${driverText || 'No positive service deltas in this window'}. Service-level Cost Explorer data is reported strictly by AWS service and is never attributed to individual resources.`,
        evidence,
        generatedAt: nowIso,
      };
    }

    if (!targetFinding || targetFinding.evidence.length === 0) {
      return {
        text: normalizedService
          ? `Insufficient evidence in recorded telemetry for ${context.service ?? normalizedService}. No active finding evidence is available for this service in the selected account.`
          : 'Insufficient evidence in the current context to answer this question. Open a specific finding or select a service with active telemetry.',
        evidence: [],
        generatedAt: nowIso,
      };
    }

    const evidence = structuredClone(targetFinding.evidence);

    if (q.includes('formula') || q.includes('calculation')) {
      return {
        text: `The $${targetFinding.savings.monthlyUsd.toFixed(2)}/mo (estimated, not realized) figure for ${targetFinding.resourceId} comes from deterministic pricing arithmetic:\n\nFormula: ${targetFinding.savings.formula}\nPrice Source: ${targetFinding.savings.priceSource} (retrieved ${targetFinding.savings.priceRetrievedAt})\nConfidence: ${targetFinding.savings.confidence}\nLimitations: ${targetFinding.savings.limitations.join(' ')}`,
        evidence,
        generatedAt: nowIso,
      };
    }

    if (q.includes('risk') || q.includes('action') || q.includes('removing') || q.includes('delete')) {
      const plan =
        this.remediationPlans.find((p) => p.findingId === targetFinding.id) ??
        this.buildDerivedRemediationPlan(targetFinding);
      return {
        text: `Before acting on ${targetFinding.resourceId} (${targetFinding.resourceType}), review these operational risks:\n\n• ${plan.risks.join('\n• ')}\n\nRollback Guidance: ${plan.rollbackNotes}\n\nFinSight never executes changes. Review and run commands yourself.`,
        evidence,
        generatedAt: nowIso,
      };
    }

    if (q.includes('evidence') || q.includes('support') || q.includes('recommendation')) {
      const bullets = evidence
        .map(
          (ev) =>
            `• ${ev.metric}: ${ev.value}${ev.threshold ? ` (threshold ${ev.threshold})` : ''} over ${ev.window ?? 'observed window'} via ${ev.source ?? 'AWS API'}`
        )
        .join('\n');
      return {
        text: `Rule "${targetFinding.ruleName}" (${targetFinding.ruleId}) flagged ${targetFinding.resourceId} based on these recorded telemetry observations:\n\n${bullets}\n\nConfidence: ${targetFinding.savings.confidence}.`,
        evidence,
        generatedAt: nowIso,
      };
    }

    if (q.includes('flagged') || q.includes('why')) {
      const exp = await this.explainFinding(targetFinding.id);
      return {
        text: `${exp.text}\n\n${exp.whyDetected ? `Detection rationale: ${exp.whyDetected}\n` : ''}${exp.operationalContext ? `Operational context: ${exp.operationalContext}` : ''}`.trim(),
        evidence,
        generatedAt: nowIso,
      };
    }

    // Any question outside recorded telemetry / Cost Explorer scope -> explicit insufficient evidence
    const recognizesDomain =
      q.includes('ec2') ||
      q.includes('ebs') ||
      q.includes('rds') ||
      q.includes('eip') ||
      q.includes('snapshot') ||
      q.includes('resource') ||
      q.includes('finding') ||
      q.includes('cpu') ||
      q.includes('utilization') ||
      q.includes('alternative') ||
      q.includes('safer');

    if (!recognizesDomain) {
      return {
        text: 'Insufficient evidence: FinSight only answers questions grounded in recorded AWS resource telemetry, deterministic rule thresholds, remediation plans, and Cost Explorer summaries.',
        evidence: [],
        generatedAt: nowIso,
      };
    }

    return {
      text: `${targetFinding.resourceId} (${targetFinding.ruleName}): ${targetFinding.explanation?.text ?? targetFinding.title}`,
      evidence,
      generatedAt: nowIso,
    };
  }
}

export const mockFinSightApi = new MockFinSightApi();
