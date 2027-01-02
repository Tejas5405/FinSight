import { chromium } from 'playwright';

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const EMAIL = `e2e.${Date.now()}@finsight.dev`;
const PASSWORD = 'E2eUserPass!2026';

const failures = [];

function isExpectedFailure(url, status) {
  if (status === 401) return true;
  if (status === 404 && url.includes('/api/')) return true;
  return false;
}

async function assertPage(page, path, text) {
  const response = await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  if (!response || (response.status() >= 400 && response.status() !== 404)) {
    failures.push(`${path} returned ${response ? response.status() : 'no response'}`);
  }
  const body = (await page.locator('body').innerText()).trim();
  if (!body) failures.push(`${path} rendered a blank page`);
  if (text && !body.includes(text)) failures.push(`${path} missing expected text: ${text}`);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400 && !isExpectedFailure(url, res.status())) {
      failures.push(`HTTP ${res.status()} ${url}`);
    }
  });

  await assertPage(page, '/', 'FinSight');
  await assertPage(page, '/login', 'Sign in to FinSight');
  if (await page.getByText(/or continue with Google|Sign in with Google/i).count()) {
    failures.push('login showed Sign in with Google while VITE_GOOGLE_CLIENT_ID is unset');
  }
  await assertPage(page, '/signup', 'Create your FinSight workspace');
  if (await page.getByText(/or continue with Google|Sign up with Google/i).count()) {
    failures.push('signup showed Sign in with Google while VITE_GOOGLE_CLIENT_ID is unset');
  }
  await assertPage(page, '/forgot-password', 'Reset your password');
  await assertPage(page, '/reset-password', 'Choose a new password');
  await assertPage(page, '/docs', 'Deterministic FinOps');
  await page.goto(`${BASE}/docs?doc=architecture`, { waitUntil: 'networkidle' });
  await page.getByText('ARCHITECTURE.md').first().waitFor({ timeout: 10000 });
  await assertPage(page, '/legal/privacy', 'Privacy Policy');
  await assertPage(page, '/legal/terms', 'Terms of Use');
  await assertPage(page, '/this-route-does-not-exist', 'Page not found');

  await page.goto(`${BASE}/signup`, { waitUntil: 'networkidle' });
  await page.locator('#signup-name').fill('E2E User');
  await page.locator('#signup-email').fill(EMAIL);
  await page.locator('#signup-password').fill(PASSWORD);
  await page.getByRole('button', { name: /Get Started/i }).click();
  await page.waitForURL(/\/app\//, { timeout: 15000 });

  for (const [path, text] of [
    ['/app/overview', 'Overview'],
    ['/app/findings', 'Findings'],
    ['/app/scans', 'Scans'],
    ['/app/costs', 'Costs'],
    ['/app/remediation', 'Remediation'],
    ['/app/settings', 'Settings'],
  ]) {
    await assertPage(page, path, text);
  }

  await page.goto(`${BASE}/app/findings`, { waitUntil: 'networkidle' });
  await page.getByLabel('Filter findings by text or resource ID').fill('vol-');
  await page.waitForTimeout(400);

  const findingLink = page.locator('a[href*="/app/findings/"]').first();
  if (await findingLink.count()) {
    await findingLink.click();
    await page.waitForTimeout(500);
    const detail = (await page.locator('body').innerText()).trim();
    if (!detail) failures.push('finding detail rendered a blank page');
  }

  await page.goto(`${BASE}/app/scans`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Run Scan/i }).first().click();
  await page.waitForTimeout(2000);
  const scanLink = page.locator('a[href*="/app/scans/"]').first();
  if (await scanLink.count()) {
    await scanLink.click();
    await page.waitForTimeout(500);
  }

  await page.goto(`${BASE}/app/costs`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Refresh from AWS/i }).click();
  await page.waitForTimeout(800);
  const serviceDrill = page.locator('a[href*="/app/findings?service="]').first();
  if (await serviceDrill.count()) {
    await serviceDrill.click();
    await page.waitForTimeout(400);
  }

  await page.goto(`${BASE}/app/settings`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Enable MFA/i }).click();
  await page.getByText(/Secret:/i).waitFor({ timeout: 8000 });

  await page.goto(`${BASE}/app/overview`, { waitUntil: 'networkidle' });
  const assistant = page.getByRole('button', { name: /Evidence Assistant|Hide Assistant/i });
  if (await assistant.count()) {
    await assistant.click();
    await page.waitForTimeout(300);
  } else {
    failures.push(`overview missing assistant button: ${(await page.locator('body').innerText()).slice(0, 240)}`);
  }

  await page.getByLabel('Open profile menu').click();
  await page.getByText('Sign Out').click();
  await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/login', { timeout: 8000 });

  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.locator('#login-email').fill(EMAIL);
  await page.locator('#login-password').fill(PASSWORD);
  await page.getByRole('button', { name: /Sign In/i }).click();
  await page.waitForURL(/\/app\//, { timeout: 15000 });

  await browser.close();

  const unexpectedConsole = consoleErrors.filter(
    (line) => !/401|Unauthorized|Failed to load resource/i.test(line)
  );
  if (unexpectedConsole.length) {
    failures.push(`console errors: ${unexpectedConsole.slice(0, 8).join(' | ')}`);
  }

  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('e2e smoke passed');
}

try {
  await main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
