import test from 'node:test';
import assert from 'node:assert/strict';
import { mockFinSightApi } from './mock';
import { roundUsd } from '../lib/savings';

test('demo dataset covers all 6 detection rules, severities, regions, and statuses', async () => {
  await mockFinSightApi.resetDemoData();
  const accounts = await mockFinSightApi.getAccounts();
  assert.equal(accounts.length, 3);

  const allFindings = [];
  for (const acc of accounts) {
    const res = await mockFinSightApi.listFindings({ accountId: acc.id, page: 1, pageSize: 100 });
    allFindings.push(...res.items);
  }

  assert.equal(allFindings.length, 25);

  const ruleIds = new Set(allFindings.map((f) => f.ruleId));
  for (const required of [
    'ec2_idle',
    'rds_idle',
    'ebs_unattached',
    'ec2_stopped_with_volumes',
    'snapshot_old',
    'eip_unassociated',
  ]) {
    assert.ok(ruleIds.has(required as never), `Missing rule ${required}`);
  }

  const severities = new Set(allFindings.map((f) => f.severity));
  assert.deepEqual([...severities].sort(), ['critical', 'high', 'low', 'medium']);

  const regions = new Set(allFindings.map((f) => f.region));
  assert.deepEqual([...regions].sort(), ['eu-west-1', 'us-east-1', 'us-west-2']);

  const statuses = new Set(allFindings.map((f) => f.status));
  assert.deepEqual([...statuses].sort(), ['accepted', 'ignored', 'open', 'resolved']);
});

test('non-compute demo findings emit null telemetry and snapshots carry demo sizing disclaimer', async () => {
  await mockFinSightApi.resetDemoData();
  const accounts = await mockFinSightApi.getAccounts();
  const nonComputeRules = new Set([
    'ebs_unattached',
    'snapshot_old',
    'eip_unassociated',
    'ec2_stopped_with_volumes',
  ]);

  for (const acc of accounts) {
    const res = await mockFinSightApi.listFindings({ accountId: acc.id, page: 1, pageSize: 100 });
    for (const f of res.items) {
      if (nonComputeRules.has(f.ruleId)) {
        for (const pt of f.utilizationSeries) {
          assert.equal(pt.cpuPercent, null, `${f.id} (${f.ruleId}) must have null cpuPercent`);
          assert.equal(pt.networkMbps, null, `${f.id} (${f.ruleId}) must have null networkMbps`);
          assert.equal(pt.iops, null, `${f.id} (${f.ruleId}) must have null iops`);
        }
      }
      if (f.ruleId === 'snapshot_old') {
        assert.ok(
          f.savings.limitations.some((l) => l.includes('Demo dataset only')),
          `${f.id} snapshot finding must include demo full-volume sizing disclaimer`
        );
      }
    }
  }
});

test('overview potential savings matches latest completed scan across all demo accounts', async () => {
  await mockFinSightApi.resetDemoData();
  const accounts = await mockFinSightApi.getAccounts();

  for (const acc of accounts) {
    const ov = await mockFinSightApi.getOverview(acc.id);
    const scans = await mockFinSightApi.listScans(acc.id);
    const latestCompleted = scans.find((s) => s.status === 'completed');
    assert.ok(latestCompleted, `Expected completed scan for ${acc.id}`);
    assert.equal(
      ov.potentialMonthlySavings,
      latestCompleted.totalMonthlySavingsUsd,
      `Overview vs latest scan savings mismatch for ${acc.id}`
    );
  }
});

test('cost summary daily sums, service sums, and prior periods match across 7d, 30d, and 90d', async () => {
  await mockFinSightApi.resetDemoData();
  const accounts = await mockFinSightApi.getAccounts();

  for (const acc of accounts) {
    for (const range of ['7d', '30d', '90d'] as const) {
      const expectedDays = range === '7d' ? 7 : range === '30d' ? 30 : 90;
      const cost = await mockFinSightApi.getCostSummary(range, acc.id);
      assert.equal(cost.isMockData, true);

      const distinctDates = new Set(cost.daily.map((d) => d.date));
      assert.equal(distinctDates.size, expectedDays);

      // Final day (12-26) stays null (pending Cost Explorer sync), never coerced to $0
      const trailingRows = cost.daily.filter((d) => d.date === '12-26');
      assert.equal(trailingRows.length, 5);
      for (const r of trailingRows) {
        assert.equal(r.usd, null, `${acc.id} ${range} trailing ${r.service} must be null`);
      }

      const dailySum = roundUsd(cost.daily.reduce((s, d) => s + (d.usd ?? 0), 0));
      const serviceSum = roundUsd(cost.byService.reduce((s, sv) => s + sv.usd, 0));
      assert.equal(dailySum, cost.totalUsd, `dailySum mismatch for ${acc.id} ${range}`);
      assert.equal(serviceSum, cost.totalUsd, `serviceSum mismatch for ${acc.id} ${range}`);

      // Glacier stays confirmed $0.00
      const glacier = cost.byService.find((s) => s.service === 'Amazon Glacier');
      assert.ok(glacier);
      assert.equal(glacier.usd, 0);
      assert.equal(glacier.previousUsd, 0);

      // Previous period matches exact window length right before periodStart
      assert.ok(cost.previous);
      const prevSum = roundUsd(cost.previous.byService.reduce((s, sv) => s + sv.usd, 0));
      assert.equal(prevSum, cost.previous.totalUsd);
      const curStart = Date.parse(cost.periodStart);
      const prevEnd = Date.parse(cost.previous.periodEnd);
      const prevStart = Date.parse(cost.previous.periodStart);
      assert.equal(Math.round((curStart - prevEnd) / 86400000), 1);
      assert.equal(Math.round((prevEnd - prevStart) / 86400000) + 1, expectedDays);
    }
  }
});

test('resetDemoData restores mutated findings, rules, and error simulation flag', async () => {
  await mockFinSightApi.resetDemoData();
  await mockFinSightApi.updateFindingStatus('fnd-1001', 'ignored');
  await mockFinSightApi.setRuleEnabled('ec2_idle', false);
  mockFinSightApi.setSimulatedErrorMode(true);

  await mockFinSightApi.resetDemoData();

  assert.equal(mockFinSightApi.getSimulatedErrorMode(), false);
  const f1 = await mockFinSightApi.getFinding('fnd-1001');
  assert.equal(f1?.status, 'open');
  const rules = await mockFinSightApi.listRules();
  assert.equal(rules.find((r) => r.id === 'ec2_idle')?.enabled, true);
});
