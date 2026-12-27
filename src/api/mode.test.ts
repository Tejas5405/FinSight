import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveApiMode } from './mode';

test('explicit VITE_USE_MOCK_API=true enables demo mode in production and dev', () => {
  const prod = resolveApiMode({ rawUseMock: 'true', rawBaseUrl: '', isProd: true });
  assert.equal(prod.mode, 'demo');
  assert.equal(prod.isMockApiMode, true);
  assert.equal(prod.isMisconfigured, false);
  assert.equal(prod.error, null);

  const dev = resolveApiMode({ rawUseMock: ' TRUE ', rawBaseUrl: 'https://api.example.com/', isProd: false });
  assert.equal(dev.mode, 'demo');
  assert.equal(dev.isMockApiMode, true);
  assert.equal(dev.apiBaseUrl, 'https://api.example.com');
  assert.equal(dev.isMisconfigured, false);
});

test('explicit VITE_USE_MOCK_API=false forces live mode even with empty base URL (same-origin proxy)', () => {
  const result = resolveApiMode({ rawUseMock: 'false', rawBaseUrl: '', isProd: true });
  assert.equal(result.mode, 'live');
  assert.equal(result.isMockApiMode, false);
  assert.equal(result.apiBaseUrl, '');
  assert.equal(result.isMisconfigured, false);
  assert.equal(result.error, null);
});

test('production build with unset env vars never silently falls back to mock data', () => {
  const result = resolveApiMode({ rawUseMock: undefined, rawBaseUrl: '', isProd: true });
  assert.equal(result.mode, 'live');
  assert.equal(result.isMockApiMode, false);
  assert.equal(result.isMisconfigured, true);
  assert.match(result.error ?? '', /VITE_USE_MOCK_API/);
});

test('non-empty VITE_API_BASE_URL enables live mode and strips trailing slashes', () => {
  const result = resolveApiMode({
    rawUseMock: undefined,
    rawBaseUrl: 'https://finsight-backend.onrender.com///',
    isProd: true,
  });
  assert.equal(result.mode, 'live');
  assert.equal(result.isMockApiMode, false);
  assert.equal(result.apiBaseUrl, 'https://finsight-backend.onrender.com');
  assert.equal(result.isMisconfigured, false);
  assert.equal(result.error, null);
});

test('invalid VITE_USE_MOCK_API value fails closed with explicit error', () => {
  const result = resolveApiMode({ rawUseMock: 'maybe', rawBaseUrl: '', isProd: false });
  assert.equal(result.mode, 'live');
  assert.equal(result.isMockApiMode, false);
  assert.equal(result.isMisconfigured, true);
  assert.match(result.error ?? '', /Invalid VITE_USE_MOCK_API/);
});

test('development server with unset env vars defaults to demo mode for local preview', () => {
  const result = resolveApiMode({ rawUseMock: undefined, rawBaseUrl: undefined, isProd: false });
  assert.equal(result.mode, 'demo');
  assert.equal(result.isMockApiMode, true);
  assert.equal(result.isMisconfigured, false);
  assert.equal(result.error, null);
});
