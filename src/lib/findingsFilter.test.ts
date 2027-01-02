import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFindingsDrilldownUrl,
  CANONICAL_AWS_SERVICES,
  mapCostServiceToFindingFilter,
  normalizeFindingsServiceAndRule,
  parseCanonicalRuleId,
  parseCanonicalService,
  queryFindings,
} from './findingsFilter';
import { mockFinSightApi } from '../api/mock';
import type { Finding } from '../types';

test('canonical AWS services match frontend/backend contract without EIP service alias', () => {
  assert.deepEqual([...CANONICAL_AWS_SERVICES], ['EC2', 'EBS', 'VPC', 'RDS', 'S3']);
  assert.equal(parseCanonicalService('VPC'), 'VPC');
  assert.equal(parseCanonicalService(' vpc '), 'VPC');
  assert.equal(parseCanonicalService('EC2'), 'EC2');
  assert.equal(parseCanonicalService('EIP'), 'all');
  assert.equal(parseCanonicalService('LAMBDA'), 'all');
  assert.equal(parseCanonicalService(null), 'all');
  assert.equal(parseCanonicalService(''), 'all');
});

test('normalizeFindingsServiceAndRule maps legacy EIP filter narrowly to VPC + eip_unassociated', () => {
  assert.deepEqual(normalizeFindingsServiceAndRule({ service: 'VPC' }), {
    service: 'VPC',
    ruleId: 'all',
  });
  assert.deepEqual(normalizeFindingsServiceAndRule({ service: ' vpc ' }), {
    service: 'VPC',
    ruleId: 'all',
  });
  assert.deepEqual(normalizeFindingsServiceAndRule({ service: 'EIP' }), {
    service: 'VPC',
    ruleId: 'eip_unassociated',
  });
  assert.deepEqual(normalizeFindingsServiceAndRule({ service: ' eip ', ruleId: 'eip_unassociated' }), {
    service: 'VPC',
    ruleId: 'eip_unassociated',
  });
  // Conflicting non-EIP rule must not be silently merged with VPC/EIP
  assert.deepEqual(normalizeFindingsServiceAndRule({ service: 'EIP', ruleId: 'ec2_idle' }), {
    service: 'all',
    ruleId: 'ec2_idle',
  });
  // Unknown service/rule values fail safely to 'all'
  assert.deepEqual(normalizeFindingsServiceAndRule({ service: 'UNKNOWN', ruleId: 'bad_rule' }), {
    service: 'all',
    ruleId: 'all',
  });
  assert.equal(parseCanonicalRuleId(' EIP_UNASSOCIATED '), 'eip_unassociated');
});

test('mapCostServiceToFindingFilter and buildFindingsDrilldownUrl handle VPC and EIP accurately', () => {
  assert.deepEqual(mapCostServiceToFindingFilter('Amazon VPC'), { service: 'VPC' });
  assert.deepEqual(mapCostServiceToFindingFilter('Amazon Virtual Private Cloud'), {
    service: 'VPC',
  });
  assert.equal(buildFindingsDrilldownUrl('Amazon VPC'), '/app/findings?service=VPC');
  assert.equal(
    buildFindingsDrilldownUrl('Amazon Virtual Private Cloud'),
    '/app/findings?service=VPC'
  );
  assert.equal(
    buildFindingsDrilldownUrl('Elastic IP'),
    '/app/findings?service=VPC&rule=eip_unassociated'
  );
  assert.equal(buildFindingsDrilldownUrl('Amazon EC2'), '/app/findings?service=EC2');
  assert.equal(buildFindingsDrilldownUrl('Amazon EBS'), '/app/findings?service=EBS');
  assert.equal(buildFindingsDrilldownUrl('Amazon RDS'), '/app/findings?service=RDS');
  assert.equal(buildFindingsDrilldownUrl('Amazon S3'), '/app/findings?service=S3');
  // Unmapped / bundled services must not be silently merged into another service
  assert.equal(mapCostServiceToFindingFilter('EBS / Network'), null);
  assert.equal(mapCostServiceToFindingFilter('Amazon Glacier'), null);
  assert.equal(buildFindingsDrilldownUrl('Amazon Glacier'), '/app/findings');
  assert.equal(buildFindingsDrilldownUrl('EC2 - Other'), '/app/findings');
});

test('queryFindings keeps VPC findings intact and separates non-EIP VPC findings from EIP rule filter', () => {
  const baseFinding: Omit<Finding, 'id' | 'awsService' | 'ruleId' | 'ruleName' | 'title' | 'resourceId'> = {
    scanId: 'scn-test',
    accountId: 'acc-test',
    resourceType: 'VPC Resource',
    region: 'us-east-1',
    severity: 'low',
    status: 'open',
    currentMonthlyCost: 3.65,
    detectedAt: '2026-12-26T00:00:00Z',
    tags: {},
    evidence: [],
    utilizationSeries: [],
    savings: {
      monthlyUsd: 3.65,
      formula: '0.005 * 730',
      inputs: { hourlyRateUsd: 0.005 },
      priceSource: 'AWS Pricing',
      priceRetrievedAt: '2026-12-26T00:00:00Z',
      confidence: 'high',
      limitations: [],
    },
  };

  const fixtures: Finding[] = [
    {
      ...baseFinding,
      id: 'f-eip',
      awsService: 'VPC',
      ruleId: 'eip_unassociated',
      ruleName: 'Unassociated Elastic IP',
      title: 'Idle EIP',
      resourceId: 'eipalloc-1',
    },
    {
      ...baseFinding,
      id: 'f-vpc-other',
      awsService: 'VPC',
      ruleId: 'ec2_idle',
      ruleName: 'Other VPC Check',
      title: 'Other VPC Resource',
      resourceId: 'nat-1',
    },
    {
      ...baseFinding,
      id: 'f-ec2',
      awsService: 'EC2',
      ruleId: 'ec2_idle',
      ruleName: 'Idle EC2',
      title: 'Idle Instance',
      resourceId: 'i-1',
    },
  ];

  // Canonical VPC query returns both VPC findings without changing awsService
  const vpcOnly = queryFindings(fixtures, { service: 'VPC', page: 1, pageSize: 10 });
  assert.deepEqual(
    vpcOnly.items.map((f) => f.id).sort(),
    ['f-eip', 'f-vpc-other']
  );

  // Legacy EIP filter narrows specifically to VPC + eip_unassociated
  const normalizedEip = normalizeFindingsServiceAndRule({ service: 'EIP' });
  const eipOnly = queryFindings(fixtures, {
    service: normalizedEip.service,
    ruleId: normalizedEip.ruleId,
    page: 1,
    pageSize: 10,
  });
  assert.deepEqual(
    eipOnly.items.map((f) => f.id),
    ['f-eip']
  );
  assert.equal(eipOnly.items[0].awsService, 'VPC');
});

test('mockFinSightApi returns VPC Elastic IP findings when filtered by service=VPC and ruleId=eip_unassociated', async () => {
  await mockFinSightApi.resetDemoData();
  const vpcFindings = await mockFinSightApi.listFindings({
    accountId: 'acc-prod-01',
    service: 'VPC',
    page: 1,
    pageSize: 50,
  });
  assert.ok(vpcFindings.total > 0, 'Expected VPC findings in acc-prod-01 demo dataset');
  for (const item of vpcFindings.items) {
    assert.equal(item.awsService, 'VPC');
  }

  const normalized = normalizeFindingsServiceAndRule({ service: 'EIP' });
  const eipFindings = await mockFinSightApi.listFindings({
    accountId: 'acc-prod-01',
    service: normalized.service,
    ruleId: normalized.ruleId,
    page: 1,
    pageSize: 50,
  });
  assert.ok(eipFindings.total > 0);
  for (const item of eipFindings.items) {
    assert.equal(item.awsService, 'VPC');
    assert.equal(item.ruleId, 'eip_unassociated');
  }

  // Distinct services remain isolated (EC2 query returns zero VPC findings)
  const ec2Findings = await mockFinSightApi.listFindings({
    accountId: 'acc-prod-01',
    service: 'EC2',
    page: 1,
    pageSize: 50,
  });
  assert.ok(ec2Findings.total > 0);
  assert.ok(ec2Findings.items.every((item) => item.awsService === 'EC2'));
});
