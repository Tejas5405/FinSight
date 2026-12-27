# FinSight Phase 5C.2 — Controlled Functional & Security Fixes Report

**Date:** 2026-12-27  
**Baseline Reference:** `PHASE_5C1_FUNCTIONAL_AUDIT.md`  
**Scope:** Incremental, targeted fixes across Batches 1, 2, and 3. Existing architecture, routes, Precision Control Room design system (`Cloud Canvas` light / `Abyss Navy` dark), and root `src/` layout were preserved.

> **Live AWS Verification Notice:** **Live AWS verification was NOT executed.** No AWS credentials, IAM Role ARN, ExternalId, or hosted PostgreSQL database (`DATABASE_URL`) are present in this environment. Automated tests use `moto`, `botocore.stub.Stubber`, mocks, and SQLite.

---

## 1. Non-Negotiable Invariants Preserved

- AWS access remains strictly read-only; no AWS mutation permissions or execution paths were added.
- AI explains deterministic backend evidence only; it never calculates or modifies savings.
- Deterministic backend financial calculations remain authoritative (zero formula changes in backend pricing or `src/lib/savings.ts`).
- Missing telemetry and missing cost baselines remain unavailable (`null` / `N/A` / `—`), never coerced to `0` or `+0%`.
- MFA enforcement is reported honestly as `false` / `NOT ENFORCED` (single-factor cookie auth).
- No secrets exist in frontend code.
- Existing authentication, CSRF, tenant isolation, and rate-limiting protections were preserved and strengthened on AI endpoints.
- Demo-mode simulations remain explicitly labeled as simulated/unconfigured.

---

## 2. Summary of Fixes Implemented

### Batch 1 — Truthfulness & Security Accuracy

#### 1.1 Canonical Least-Privilege Read-Only IAM Policy
- **Original Defect:** Stale IAM policy copies in `src/api/http.ts`, `src/api/mock.ts`, `src/pages/LandingPage.tsx`, and prose in `src/pages/SettingsPage.tsx` drifted from `AWS_ONBOARDING_GUIDE.md` (included unused `cloudwatch:GetMetricData` / `ce:GetCostForecast` and omitted `sts:GetCallerIdentity`).
- **Files Changed:** `src/lib/iamPolicy.ts` (new single source of truth), `src/api/http.ts`, `src/api/mock.ts`, `src/pages/LandingPage.tsx`, `src/pages/SettingsPage.tsx`.
- **Implementation:** Created `READ_ONLY_IAM_POLICY` mirroring `AWS_ONBOARDING_GUIDE.md` (`Sid: FinSightReadOnlyDiscoveryAndTelemetry`, 11 read-only actions including `sts:GetCallerIdentity`, `cloudwatch:GetMetricStatistics`, and `pricing:GetProducts`), imported across all three consumers, and updated Settings prose.
- **Verification:** Playwright confirmed `sts:GetCallerIdentity` present and `cloudwatch:GetMetricData` / `ce:GetCostForecast` absent on both `/` and `/app/settings`.
- **Remaining Limitations:** None for policy parity. Users must still manually attach the policy to their IAM role in AWS.

#### 1.2 Utilization Chart Null / Unavailable Handling
- **Original Defect:** `UtilizationTrendChart` coerced `null`/`undefined` CPU points to `0%`, plotting a flat `0%` line for non-compute resources (e.g., EBS volume `fnd-1004`). Additionally, `src/api/mock.ts` emitted fake `cpuPercent: 0.2` via `Math.max(0.2, ...)` for non-compute findings.
- **Files Changed:** `src/charts/OverviewCharts.tsx`, `src/api/mock.ts`.
- **Implementation:** Updated `UtilizationTrendChart` to check for finite numeric CPU values; when none exist it renders an explicit unavailable state (`data-testid="chart-utilization-unavailable"`) noting missing telemetry is never plotted as `0%`. Set `connectNulls={false}` and updated tooltip formatting to show `'No data (telemetry unavailable)'` for null points while preserving valid measured `0%` readings. Updated `buildSeries()` in `src/api/mock.ts` to emit `null` telemetry when `variance === 0 && networkBase === 0 && iopsBase === 0`.
- **Verification:** Playwright confirmed `fnd-1004` displays the unavailable state (visually inspected screenshot `fnd-1004-ebs-light-1440.png`) and EC2 `fnd-1001` continues rendering its live CPU area chart.
- **Remaining Limitations:** None.

#### 1.3 Missing Cost Baseline Handling
- **Original Defect:** `OverviewPage.tsx` and `CostsPage.tsx` defaulted missing `costSummary.previous` to `0`, rendering `+0%` and `$0.00` instead of unavailable baseline states; `OverviewPage` also displayed `"Loading comparison baseline..."` when loaded with no baseline.
- **Files Changed:** `src/pages/OverviewPage.tsx`, `src/pages/CostsPage.tsx`.
- **Implementation:** Computed nullable `momDeltaPercent` / `periodDeltaPercent` and `prevTotal`. Distinguishes loading state, missing prior period (`Unavailable` / `—`), zero prior baseline with positive current spend (`N/A` / `zero prior baseline`), zero-to-zero (`0%`), and normal positive comparisons.
- **Verification:** TypeScript (`tsc --noEmit`), build, and Playwright rendering of `/app/costs` with normal demo baseline passed.
- **Remaining Limitations:** Automated browser check did not force a missing-baseline HTTP response; verified statically via type checks and logic inspection.

#### 1.4 Honest MFA Status, Settings Persistence Labeling & Clipboard Errors
- **Original Defect:** `mfaEnforced` was hardcoded `true` despite no MFA/TOTP implementation in the backend. Browser-local preferences (notifications, approval toggle) were not clearly separated from server-persisted detection rules. `copyIamPolicy` showed `"Copied"` even when clipboard write failed.
- **Files Changed:** `src/api/http.ts`, `src/api/mock.ts`, `src/pages/SettingsPage.tsx`.
- **Implementation:** Set `mfaEnforced: false` in both adapters; added explicit `NOT ENFORCED` indicator (`Single-factor cookie auth — MFA not implemented`) in Settings; labeled Notification Preferences and Approval Required toggle as browser-local only (no server sync or email/Slack delivery) while labeling Detection Rules as server-persisted (`PATCH /api/rules/{id}`) in API mode or in-memory in demo mode; fixed `copyIamPolicy` to display an error alert rather than fake success when clipboard write fails or is unavailable.
- **Verification:** Playwright confirmed `mfaLabel === "NOT ENFORCED"` and visually verified Settings in Light & Dark modes.
- **Remaining Limitations:** MFA/TOTP enforcement remains unimplemented and out of scope for Phase 5C.2.

#### 1.5 AI Endpoint Rate Limiting
- **Original Defect:** `POST /api/ai/explain` and `POST /api/ai/assistant` lacked per-endpoint SlowAPI rate limiting.
- **Files Changed:** `backend/app/api/routes/ai.py`, `backend/tests/test_ai_service.py`.
- **Implementation:** Applied `@limiter.limit("15/minute")` using the shared `app.core.rate_limit.limiter` to both routes with `request: Request, response: Response` parameters. Added `test_ai_endpoints_require_auth_and_enforce_rate_limit` verifying HTTP 401 unauthenticated and HTTP 429 on the 16th call per minute for both endpoints (resetting limiter state for test isolation).
- **Verification:** `pytest` passed (`test_ai_service.py`: 4/4 passed; full suite: 56/56 passed).
- **Remaining Limitations:** SlowAPI uses in-process memory by default; multi-worker deployments should configure a shared backing store or edge rate limiting at Nginx/WAF.

---

### Batch 2 — Backend Integration & Authentication

#### 2.1 Wired `POST /api/aws/verify` into Frontend
- **Original Defect:** Backend implemented `POST /api/aws/verify`, but frontend lacked types, API client methods, React Query hook, and UI controls.
- **Files Changed:** `src/types/index.ts`, `src/api/client.ts`, `src/api/http.ts`, `src/api/mock.ts`, `src/hooks/useFinSightQueries.ts`, `src/pages/SettingsPage.tsx`, `src/api/http.test.ts`.
- **Implementation:** Added contract types matching `backend/app/schemas/finsight.py` (`AwsVerifyRequest`, `AwsConnectionVerificationResponse`, `AwsConnectionCheckItem`, status unions). Implemented `verifyAwsConnection()` in `HttpFinSightApi` (`POST /api/aws/verify`) and a clearly labeled simulated `unconfigured` / `DEMO_MODE_SIMULATED` response in `MockFinSightApi`. Added `useVerifyAwsConnectionMutation()` and a verification panel in Settings with optional `probeServices` and `includeCostExplorer` checkboxes, masked account ID display, per-check breakdown, and explicit note that verification does not start or replace a scan. Added unit test in `src/api/http.test.ts`.
- **Verification:** `src/api/http.test.ts` passed (17/17 frontend tests total). Playwright clicked **Verify Connection** in demo mode and confirmed `unconfigured` / `DEMO_MODE_SIMULATED` result rendered cleanly in Light & Dark modes.
- **Remaining Limitations:** Live AWS STS execution was not tested against a real AWS account.

#### 2.2 Fixed Misleading `/api/aws/accounts` `"connected"` Status
- **Original Defect:** `backend/app/api/routes/overview.py:54` used `has_role = bool(settings.aws_role_arn.strip()) or bool(scans)`, marking accounts `"connected"` simply because historical scans existed.
- **Files Changed:** `backend/app/api/routes/overview.py`, `src/api/http.ts`, `backend/tests/test_phase5a_sandbox_pilot.py`.
- **Implementation:** Removed `or bool(scans)` and returned `status="sandbox-role"` with `name="aws-sandbox-role-configured"` when `AWS_ROLE_ARN` is set or `"aws-sandbox-unconfigured"` when unset (preserving `AwsAccountSchema.status` enum compatibility without falsely claiming live STS verification). Updated `HttpFinSightApi.getSettings()` connection label accordingly. Added regression test `test_aws_accounts_does_not_claim_connected_from_historical_scans`.
- **Verification:** `pytest` passed (`test_phase5a_sandbox_pilot.py`: 7/7 passed).
- **Remaining Limitations:** None.

#### 2.3 Gated Pre-Filled Login Credentials to Demo Mode
- **Original Defect:** `LoginPage` pre-filled `elena.vance@acme-cloud.io` / `FinSightDemo!2026` even in server-connected API mode.
- **Files Changed:** `src/pages/AuthPages.tsx`.
- **Implementation:** Called `useAuth()` prior to state initialization and pre-filled email/password strictly when `isMockMode === true`.
- **Verification:** `tsc --noEmit` and build succeeded.
- **Remaining Limitations:** None.

#### 2.4 Backend Outage State & Global 401 Handling
- **Original Defect:** `useAuth.tsx` silently converted non-401 network/5xx errors from `me()` into `null` (redirecting to `/login`), and TanStack Query had no non-retryable 4xx filter or global `401` session-expiry handler.
- **Files Changed:** `src/hooks/useAuth.tsx`, `src/App.tsx`.
- **Implementation:** Exposed `authError` and `retryAuth` from `AuthProvider`; `RequireAuth` displays a retryable `"Unable to reach FinSight API"` error state instead of redirecting on backend outage. Configured TanStack Query to skip retries on `401`/`403`/`404`/`409`/`422` errors and dispatch a non-looping `'finsight:unauthorized'` window event handled by `AuthProvider` to clear expired sessions once.
- **Verification:** `tsc --noEmit` and build succeeded.
- **Remaining Limitations:** End-to-end backend-outage browser simulation requires running the FastAPI backend proxy and stopping it; not executed here.

#### 2.5 Scan Page Copy, Optional Regions & Failed Scan Action Label
- **Original Defect:** `ScansPage.tsx` always displayed `(demo dataset)` and `simulated` copy even in API mode, fell back to `latest.findingsCount` for `Unchanged Findings` when no prior comparison existed, and `ScanDetailPage.tsx` used the default `"Retry Request"` button label to navigate back to Scan History.
- **Files Changed:** `src/api/client.ts`, `src/api/http.ts`, `src/api/mock.ts`, `src/hooks/useFinSightQueries.ts`, `src/pages/ScansPage.tsx`, `src/pages/ScanDetailPage.tsx`, `src/components/shared/StatusIndicators.tsx`.
- **Implementation:** Gated demo/simulated strings behind `isMockApiMode`; rendered `—` for New/Resolved/Unchanged diff cards when fewer than 2 completed scans exist; added optional `regions?: string[]` parameter to `startScan()` (covered by unit test); added optional `retryLabel` prop on `ErrorStateCard` and set `"Return to Scan History"` on `ScanDetailPage`.
- **Verification:** Unit tests (`src/api/http.test.ts`), `tsc --noEmit`, and build passed.
- **Remaining Limitations:** None.

---

### Batch 3 — Data Scope & UX Polish

#### 3.1 Cost Explorer Region Scope & `?service=` Drill-Down
- **Original Defect:** `CostsPage` displayed `Region scope: {region}` even though Cost Explorer queries are account-wide, and linked to `/app/findings` without filtering by the selected service. `FindingsPage` ignored `?service=`.
- **Files Changed:** `src/pages/CostsPage.tsx`, `src/pages/FindingsPage.tsx`.
- **Implementation:** Replaced misleading region label with `"Account-wide total (Cost Explorer is not region-filtered)"`. Normalized clicked service names (`EC2`, `RDS`, `EBS`, `EIP`, `S3`) into `/app/findings?service=...` links and synced `?service=` in `FindingsPage`.
- **Verification:** Playwright confirmed disclaimer text, drill link `/app/findings?service=EC2`, and URL filter propagation.
- **Remaining Limitations:** None.

#### 3.2 Remediation Clipboard Errors & `"Reset review"` Action
- **Original Defect:** `RemediationPage.handleCopy` reported `"Copied"` even on clipboard error, and offered no UI button to reset a plan back to `not_reviewed` (already supported by the backend).
- **Files Changed:** `src/pages/RemediationPage.tsx`.
- **Implementation:** Tracked `copyErrorId` and displayed inline error alerts on failure without faking success. Added `"Reset review"` button wired to `'not_reviewed'` when `selectedPlan.approval !== 'not_reviewed'`.
- **Verification:** Playwright confirmed `"Reset review"` appeared after clicking `"Approve plan"` and cleared approval state back to `not_reviewed` when clicked.
- **Remaining Limitations:** None.

#### 3.3 Browser-Local Saved Filter Views & Row-Scoped Status Disable
- **Original Defect:** Custom Saved Filter Views were lost on page reload, and updating one finding row's status disabled status dropdowns across all visible rows.
- **Files Changed:** `src/pages/FindingsPage.tsx`.
- **Implementation:** Persisted custom filter presets in `localStorage` (`finsight.findings.presets.v1`) and labeled them `"Saved views (browser-local):"`. Scoped status `<Select>` `disabled` to `updateStatus.isPending && updateStatus.variables?.id === finding.id`.
- **Verification:** Playwright saved `"P5C2 Check"`, reloaded the page, and confirmed it persisted.
- **Remaining Limitations:** Presets are browser-local only and not synced to the backend.

#### 3.4 Deduplicated Mount API Calls & Neutral Profile Fallbacks
- **Original Defect:** `AppLayout.tsx` called `useNotificationsQuery()` (duplicating `/api/aws/accounts` + `/api/overview`) and `useSettingsQuery()` (duplicating `/api/me` + `/api/aws/accounts`), and hardcoded `'Elena Vance'` / `'elena.vance@acme-cloud.io'` fallbacks.
- **Files Changed:** `src/layouts/AppLayout.tsx`.
- **Implementation:** Derived header notifications directly from the shared `overview` query cache with read IDs persisted in `localStorage` (`finsight.notifications.read.v1`), removed unused notification/settings query calls from `AppLayout`, and replaced hardcoded demo name/email fallbacks with `'Workspace User'` / `''`.
- **Verification:** `tsc --noEmit`, build, and Playwright header/notification verification passed with zero console errors.
- **Remaining Limitations:** None.

#### 3.5 Mock Snapshot Disclaimer
- **Original Defect:** Mock snapshot findings (`fnd-1015`, `fnd-1019`) used illustrative full-volume sizing without explicitly distinguishing demo sizing from live backend policy (`snapshot_old.py`).
- **Files Changed:** `src/api/mock.ts`.
- **Implementation:** Added explicit disclaimer limitations on `fnd-1015` and `fnd-1019`.
- **Verification:** Code check and unit tests passed.
- **Remaining Limitations:** None.

---

## 3. API Contract & Financial Formula Changes

- **Backend API Contracts:** No breaking changes. `POST /api/ai/explain` and `POST /api/ai/assistant` now enforce `15/minute` rate limiting (returning standard HTTP `429`). `GET /api/aws/accounts` preserves `AwsAccountSchema` (`status: "sandbox-role"`, honest `name` reflecting `AWS_ROLE_ARN` configuration only).
- **Frontend Client Contract:** Added `verifyAwsConnection(input?: AwsVerifyRequest)` and optional `regions?: string[]` on `startScan(accountId?, regions?)` to match existing FastAPI schemas.
- **Financial Formulas:** **Unchanged.** All deterministic backend pricing calculators and `src/lib/savings.ts` formulas remain identical.

---

## 4. Final Automated Verification Results

| Check | Command / Tool | Actual Result |
|---|---|---|
| Backend lint | `/tmp/fs_venv/bin/ruff check backend` | **Passed** (`All checks passed!`) |
| Backend type check | `/tmp/fs_venv/bin/mypy --config-file /dev/null --ignore-missing-imports backend/app backend/main.py` | **Passed** (`Success: no issues found in 55 source files`) |
| Backend pytest + cov | `PYTHONPATH=backend /tmp/fs_venv/bin/pytest -v --cov=backend/app --cov-report=term-missing backend/tests` | **Passed** (`56 passed, 1 upstream Starlette deprecation warning, 89% coverage`) |
| Frontend unit tests | `npx --yes tsx --test src/lib/savings.test.ts src/api/http.test.ts` | **Passed** (`17/17 passed`) |
| Production build | `compile_applet` | **Passed** (`Build succeeded`) |
| TypeScript check | `lint_applet` (`tsc --noEmit`) | **Passed** (`0 errors`) |
| Playwright browser QA | `playwright-cli` across Light & Dark modes + 5 viewports (`1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`) | **Passed** (`0 overflows, 0 console errors, 0 page errors, 0 failed requests`; visually verified `fnd-1004` N/A chart, Settings IAM/Verify in Light & Dark, Costs in Dark) |

---

## 5. Remaining Known Limitations & Manual Actions

1. **Live AWS Sandbox Validation (Manual Action Required):** Configure a dedicated non-production AWS IAM role using `AWS_ONBOARDING_GUIDE.md`, set `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, and `AWS_REGION` on the FastAPI backend, then run **Verify Connection** in Settings (and a read-only scan) to validate real STS AssumeRole, CloudWatch, Pricing, and Cost Explorer responses.
2. **PostgreSQL Validation (Manual Action Required):** Point `DATABASE_URL` at a real PostgreSQL instance and run Alembic migrations + backend smoke tests prior to production deployment.
3. **MFA / TOTP:** Not implemented; FinSight currently uses single-factor HttpOnly cookie authentication and reports `mfaEnforced: false`.
4. **Shared Rate-Limit Storage:** For multi-worker deployments, back SlowAPI with Redis or enforce equivalent edge limits at Nginx/WAF.
5. **Notification Delivery & Server-Synced UI Preferences:** Email/Slack notification delivery and server-side storage of UI preferences remain out of scope and are now clearly labeled as browser-local only.
