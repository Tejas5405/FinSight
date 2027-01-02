import test from 'node:test';
import assert from 'node:assert/strict';
import { FinSightApiError } from './client';
import { HttpFinSightApi, resolveApiBaseUrl } from './http';

test('resolveApiBaseUrl strips trailing slashes and whitespace', () => {
  assert.equal(resolveApiBaseUrl('  http://127.0.0.1:8000///  '), 'http://127.0.0.1:8000');
  assert.equal(resolveApiBaseUrl(''), '');
});

test('HttpFinSightApi sends credentials: include and maps listFindings filters cleanly', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const client = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000/',
    fetchFn: async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(
        JSON.stringify({
          items: [],
          total: 0,
          page: 2,
          pageSize: 10,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const paged = await client.listFindings({
    accountId: '123456789012',
    search: 'vol-0abc',
    severity: 'high',
    status: 'all',
    service: 'all',
    region: 'us-east-1',
    ruleId: 'ebs_unattached',
    sort: { field: 'savings', dir: 'desc' },
    page: 2,
    pageSize: 10,
  });

  assert.equal(paged.total, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init?.credentials, 'include');
  assert.equal(calls[0].init?.method, 'GET');

  const url = new URL(calls[0].url);
  assert.equal(url.pathname, '/api/findings');
  assert.equal(url.searchParams.get('accountId'), '123456789012');
  assert.equal(url.searchParams.get('search'), 'vol-0abc');
  assert.equal(url.searchParams.get('severity'), 'high');
  assert.equal(url.searchParams.get('status'), null);
  assert.equal(url.searchParams.get('service'), null);
  assert.equal(url.searchParams.get('region'), 'us-east-1');
  assert.equal(url.searchParams.get('ruleId'), 'ebs_unattached');
  assert.equal(url.searchParams.get('sortField'), 'savings');
  assert.equal(url.searchParams.get('sortDir'), 'desc');
  assert.equal(url.searchParams.get('page'), '2');
  assert.equal(url.searchParams.get('pageSize'), '10');
});

test('HttpFinSightApi parses structured FastAPI ErrorResponse and handles 401/404 gracefully', async () => {
  const client = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    fetchFn: async (input) => {
      const url = String(input);
      if (url.endsWith('/api/me')) {
        return new Response(
          JSON.stringify({
            detail: 'Not authenticated',
            code: 'UNAUTHORIZED',
            where: '/api/me',
            retryable: false,
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/findings/missing')) {
        return new Response(
          JSON.stringify({
            detail: 'Finding not found.',
            code: 'NOT_FOUND',
            where: '/api/findings/missing',
            retryable: false,
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          detail: 'A scan is already running for this account.',
          code: 'CONFLICT',
          where: '/api/scans',
          retryable: false,
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const me = await client.me();
  assert.equal(me, null);

  const missing = await client.getFinding('missing');
  assert.equal(missing, null);

  await assert.rejects(
    () => client.startScan('123456789012'),
    (err: unknown) => {
      assert.ok(err instanceof FinSightApiError);
      assert.equal(err.code, 'CONFLICT');
      assert.equal(err.where, '/api/scans');
      assert.equal(err.retryable, false);
      assert.match(err.message, /already running/);
      return true;
    }
  );
});

test('HttpFinSightApi handles request timeouts, network errors, and non-JSON payloads cleanly', async () => {
  const timeoutClient = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    timeoutMs: 25,
    fetchFn: (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      }),
  });

  await assert.rejects(
    () => timeoutClient.listRules(),
    (err: unknown) => {
      assert.ok(err instanceof FinSightApiError);
      assert.equal(err.code, 'REQUEST_TIMEOUT');
      assert.equal(err.retryable, true);
      return true;
    }
  );

  const networkClient = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    fetchFn: async () => {
      throw new TypeError('Failed to fetch');
    },
  });

  await assert.rejects(
    () => networkClient.listRules(),
    (err: unknown) => {
      assert.ok(err instanceof FinSightApiError);
      assert.equal(err.code, 'NETWORK_ERROR');
      assert.equal(err.retryable, true);
      return true;
    }
  );

  const htmlClient = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    fetchFn: async () =>
      new Response('<html>502 Bad Gateway</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
  });

  await assert.rejects(
    () => htmlClient.listRules(),
    (err: unknown) => {
      assert.ok(err instanceof FinSightApiError);
      assert.equal(err.code, 'INVALID_CONTENT_TYPE');
      return true;
    }
  );
});

test('HttpFinSightApi sends POST /api/aws/verify and optional regions on startScan', async () => {
  const calls: { url: string; method?: string; body?: string }[] = [];
  const client = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    fetchFn: async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method, body: init?.body ? String(init.body) : undefined });
      if (url.endsWith('/api/aws/verify')) {
        return new Response(
          JSON.stringify({
            status: 'verified',
            roleArnConfigured: true,
            roleArnValid: true,
            externalIdConfigured: true,
            accountIdMasked: '****9012',
            accountIdentityMatched: true,
            temporaryCredentialsAvailable: true,
            credentialsExpireAt: '2026-12-27T18:00:00Z',
            primaryRegion: 'us-east-1',
            availableRegions: ['us-east-1'],
            unavailableRegions: [],
            checks: [{ name: 'sts_get_caller_identity', status: 'passed', detail: 'Matched' }],
            checkedAt: '2026-12-27T17:00:00Z',
            errorCode: null,
            summary: 'Verification succeeded.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          id: 'scan-1',
          accountId: '123456789012',
          startedAt: '2026-12-27T17:00:00Z',
          status: 'running',
          resourcesScanned: 0,
          findingsCount: 0,
          totalMonthlySavingsUsd: 0,
          triggeredBy: 'Manual',
          regions: ['us-east-1', 'us-west-2'],
        }),
        { status: 202, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const verification = await client.verifyAwsConnection({
    probeServices: true,
    includeCostExplorer: false,
  });
  assert.equal(verification.status, 'verified');
  assert.equal(verification.accountIdMasked, '****9012');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), {
    probeServices: true,
    includeCostExplorer: false,
  });

  await client.startScan('123456789012', ['us-east-1', 'us-west-2']);
  assert.equal(calls[1].method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].body ?? '{}'), {
    accountId: '123456789012',
    regions: ['us-east-1', 'us-west-2'],
  });
});

test('HttpFinSightApi loads and patches server settings instead of localStorage', async () => {
  const calls: { url: string; method?: string; body?: string }[] = [];
  const client = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    fetchFn: async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method, body: init?.body ? String(init.body) : undefined });
      if (url.endsWith('/api/me')) {
        return new Response(
          JSON.stringify({
            id: 'user-1',
            email: 'elena@finsight.dev',
            fullName: 'Elena Vance',
            role: 'Staff FinOps Engineer',
            mode: 'authenticated',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/aws/accounts')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/settings') && init?.method === 'PATCH') {
        return new Response(
          JSON.stringify({
            timezone: 'America/Chicago',
            defaultRegionFilter: 'us-west-2',
            requireApprovalBeforeComplete: false,
            compactTables: true,
            criticalFindingsAlert: false,
            weeklySavingsDigest: true,
            scanCompletionAlert: true,
            mfaEnabled: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          timezone: calls.some((c) => c.method === 'PATCH') ? 'America/Chicago' : 'UTC',
          defaultRegionFilter: calls.some((c) => c.method === 'PATCH') ? 'us-west-2' : 'all',
          requireApprovalBeforeComplete: !calls.some((c) => c.method === 'PATCH'),
          compactTables: calls.some((c) => c.method === 'PATCH'),
          criticalFindingsAlert: !calls.some((c) => c.method === 'PATCH'),
          weeklySavingsDigest: true,
          scanCompletionAlert: true,
          mfaEnabled: calls.some((c) => c.method === 'PATCH'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const initial = await client.getSettings();
  assert.equal(initial.profile.timezone, 'UTC');
  assert.equal(initial.security.mfaEnforced, false);
  assert.ok(calls.some((c) => c.url.endsWith('/api/settings') && c.method === 'GET'));

  const updated = await client.updateSettings({
    profile: { fullName: 'Elena Vance', email: 'elena@finsight.dev', role: 'Staff', timezone: 'America/Chicago' },
    preferences: {
      defaultCurrency: 'USD',
      defaultRegionFilter: 'us-west-2',
      requireApprovalBeforeComplete: false,
      compactTables: true,
    },
  });
  assert.equal(updated.profile.timezone, 'America/Chicago');
  assert.equal(updated.preferences.compactTables, true);
  assert.equal(updated.security.mfaEnforced, true);
  const patchCall = calls.find((c) => c.method === 'PATCH');
  assert.ok(patchCall);
  assert.equal(JSON.parse(patchCall?.body ?? '{}').timezone, 'America/Chicago');
});

test('HttpFinSightApi register accepts a generic success without a user profile', async () => {
  const client = new HttpFinSightApi({
    baseUrl: 'http://localhost:8000',
    fetchFn: async () =>
      new Response(JSON.stringify({ user: null, mfaRequired: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  const result = await client.register({
    fullName: 'Taken User',
    email: 'taken@finsight.dev',
    password: 'TakenPass!2026',
    role: 'Cloud FinOps Engineer',
  });
  assert.equal(result.user ?? null, null);
});


