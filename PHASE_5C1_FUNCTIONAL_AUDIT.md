# FinSight Portfolio Edition — Phase 5C.1 Functional Audit & Quality Assessment

**Audit Date:** 2026-12-27  
**Mode:** Audit & Diagnostic Only (Zero existing source, config, test, or doc files modified)  
**Environment:** Local preview (`http://localhost:3000`, mock/demo mode by default when `VITE_API_BASE_URL` is unset), backend Python 3.11 venv (`/tmp/fs_venv/bin/`). **No live AWS credentials, IAM Role ARN, ExternalId, or PostgreSQL `DATABASE_URL` exist in this environment.**

---

## 1. Executive Summary

FinSight is in **strong architectural and visual shape** for a Software Engineering portfolio project, with a cohesive Precision Control Room UI (Light & Dark modes), deterministic backend-authoritative savings math, read-only AWS STS AssumeRole design, strict AI guardrails, and passing automated suites (**54/54 backend tests at 89% coverage, 16/16 frontend tests, clean `ruff`, `mypy`, `tsc --noEmit`, `vite build`, and zero console/network/overflow errors across 120 rendered viewport checks**).

However, the audit uncovered **concrete truthfulness, security-alignment, and UX wiring gaps** between the React frontend and the FastAPI backend—most notably:
1. Stale IAM policy blueprint in three frontend locations (still lists unused `cloudwatch:GetMetricData`, omits required `sts:GetCallerIdentity`).
2. `HttpFinSightApi.getSettings()` reports hardcoded `mfaEnforced: true` even though MFA/TOTP does not exist on the backend, and six Settings toggles are write-only UI preferences never enforced anywhere.
3. `UtilizationTrendChart` coerces `null`/`undefined` CPU values to `0%` and renders a flat `0%` line for unattached EBS volumes.
4. Phase 5A/5A.1 `POST /api/aws/verify` is unexposed in the frontend, and scan initiation cannot pass region selection.
5. Minor error-handling, truthfulness, and production-readiness gaps (missing rate limits on AI endpoints, silent clipboard success on error, hardcoded demo copy in server mode, hardcoded demo credentials on `/login` in server mode, silent `401` expiry mid-session, non-persisted saved filter views).

**Overall Readiness Verdict:** **Portfolio Beta — High Quality Foundation, Needs Targeted Phase 5C.2 Polish** before final portfolio publication.

---

## 2. Verified Project Architecture

- **Frontend (`src/` at repo root, preserved):** React 19, TypeScript, Vite 8, Tailwind CSS 4 (`@import "tailwindcss";` + `@custom-variant dark`), Radix UI primitives, Lucide React, React Router 7, Recharts 3, TanStack Query 5.
  - Routes live in `src/App.tsx` (no `src/routes/` directory): Public (`/`, `/login`, `/signup`, `/docs`, `/legal/privacy`, `/legal/terms`) and Authenticated (`/app/overview`, `/app/findings`, `/app/findings/:id`, `/app/scans`, `/app/scans/:id`, `/app/costs`, `/app/remediation`, `/app/settings`).
  - API abstraction: `src/api/client.ts` (`FinSightApi`), `src/api/http.ts` (`HttpFinSightApi`), `src/api/mock.ts` (`mockFinSightApi`), selected in `src/api/index.ts` (defaults to mock mode when neither `VITE_USE_MOCK_API` nor `VITE_API_BASE_URL` is set).
  - State/queries: `src/hooks/useAuth.tsx`, `src/hooks/useFinSightQueries.ts`, `src/hooks/useTheme.tsx`.
  - `vite.config.ts:15-29` intentionally copies `src/assets` into `dist/src/assets` during build so root-relative `/src/assets/...` URLs resolve in `dist/`.
- **Backend (`backend/app/`):** Python 3.12+ (tested on 3.11.2 in container venv), FastAPI, Pydantic v2, SQLAlchemy 2.0, PostgreSQL, Alembic, Boto3, SlowAPI rate limiter, server-side Gemini integration.
  - Routers (`backend/app/api/routes/`): `auth.py`, `overview.py` (`/api/overview`, `/api/aws/accounts`, `/api/aws/verify`), `findings.py`, `scans.py`, `costs.py`, `remediation.py`, `rules.py`, `ai.py`.
  - Security & Guardrails: `backend/app/aws/verifier.py` (STS AssumeRole + ExternalId fail-closed checks), `backend/app/ai/assistant_service.py` (redaction, prompt-injection check, output dollar-value safety verifier, deterministic fallback), `backend/app/services/scan_service.py` (tenant-scoped, 409 concurrency guard, stale scan reaper, partial region failure protection).
- **Live AWS Verification:** `NOT VERIFIED` in this environment (no AWS credentials, IAM role, or PostgreSQL instance present). All backend integration/sandbox tests run against mocked/stubbed Boto3 and SQLite/test DB sessions.

---

## 3. Functional Workflow Audit (A–H)

| Workflow | Status | Summary & Evidence |
|---|---|---|
| **A. Authentication** (`/login`, `/signup`, `useAuth`, `auth.py`) | **PARTIAL** | HttpOnly cookie login/logout/`/api/me` contract aligns; open-redirect check is solid (`src/pages/AuthPages.tsx:138-141`). **Gaps:** `/login` pre-fills demo credentials even in real-API mode (`src/pages/AuthPages.tsx:128-129`); `/signup` has no backend endpoint (honestly guarded in real mode, local sessionStorage user in mock mode); mid-session `401` expiry has no global redirect interceptor; `me()` outage/500 silently sets `user=null` (`src/hooks/useAuth.tsx:66-74`). |
| **B. Overview** (`/app/overview`, `overview.py`) | **PASS** (minor gaps) | KPIs, daily cost chart with null gap handling, service drill-down, cost-change waterfall, Investigate First queue, formula disclosures, and Recent Scan Activity all render cleanly across Light/Dark & 5 viewports. **Gaps:** `momDeltaPercent` coerces missing/zero prior period to `0%` (`src/pages/OverviewPage.tsx:150-154`); region-scoped KPI summary truncates at `pageSize: 200` (`src/pages/OverviewPage.tsx:64-70`); `overview.py:54` marks account `"connected"` if any historical scan exists even when `AWS_ROLE_ARN` is unset. |
| **C. Findings** (`/app/findings`, `/app/findings/:id`, `findings.py`) | **PARTIAL** | Filtering, sorting, pagination, inline status change, formula audit disclosure, and 8-section Finding Detail page all align cleanly with `backend/app/api/routes/findings.py`. **Gaps:** `UtilizationTrendChart` coerces `null`/`undefined` CPU to `0%` and plots a flat `0%` line for unattached EBS volumes (`src/charts/OverviewCharts.tsx:412`, verified visually on `fnd-1004`); custom Saved Views are ephemeral `useState` (`src/pages/FindingsPage.tsx:120`); summary total triggers a duplicate `pageSize: 200` query and truncates >200 rows (`src/pages/FindingsPage.tsx:144-155`); `disabled={updateStatus.isPending}` locks every row dropdown (`src/pages/FindingsPage.tsx:532`); `?service=` URL param is not supported/synced. |
| **D. Scans** (`/app/scans`, `/app/scans/:id`, `scans.py`) | **PARTIAL** | List, start, polling progress, compare, and detail routes align with `backend/app/api/routes/scans.py`. **Gaps:** Hardcoded `(demo dataset)` / `simulated read-only AWS scan` copy renders in real-API mode (`src/pages/ScansPage.tsx:123,320`); `startScan()` cannot send `regions` (`src/api/http.ts:365-371`); `ScanDetailPage` failed-scan `Retry` button navigates back to `/app/scans` instead of retrying (`src/pages/ScanDetailPage.tsx:196-204`); top-bar `region` selector has no effect; `Unchanged Findings` falls back to `latest.findingsCount` when only 1 scan exists (`src/pages/ScansPage.tsx:294`). |
| **E. Costs** (`/app/costs`, `costs.py`) | **PARTIAL** | Cost summary, period comparison, daily gap preservation (`connectNulls={false}`), waterfall chart, and service breakdown align cleanly with `backend/app/api/routes/costs.py`. **Gaps:** `periodDeltaPercent` coerces `prevTotal <= 0` to `0%` (`src/pages/CostsPage.tsx:88-92`); header shows `Region scope: {region}` even though Cost Explorer queries are account-wide and never filtered by region (`src/pages/CostsPage.tsx:112`); `"Inspect Findings..."` link drops selected service filter (`src/pages/CostsPage.tsx:399-405`). |
| **F. Remediation** (`/app/remediation`, `remediation.py`) | **PARTIAL** | Queue, ordered CLI/Terraform tabs, risks, rollback notes, and human approve/reject flow align with `backend/app/api/routes/remediation.py`. **Gaps:** `handleCopy` reports `"Copied"` even if clipboard write fails (`src/pages/RemediationPage.tsx:85-93`); no UI control to reset approval back to `not_reviewed` (supported by backend); `pageSize: 100` lookup map drops Formula disclosures beyond 100 findings (`src/pages/RemediationPage.tsx:44`); backend `GET /api/remediation/{finding_id}` mutates DB (`ensure_plan_for_finding` + `db.commit()` at `backend/app/services/remediation_service.py:134-135`). |
| **G. Settings** (`/app/settings`, `rules.py`, `overview.py`) | **FAIL** (truthfulness & wiring gaps) | Rule toggles and theme switcher work, and demo-mode banner is honest. **Critical truthfulness gaps:** `HttpFinSightApi.getSettings()` hardcodes `mfaEnforced: true`, `sessionTimeoutMinutes: 60`, `auditRetentionDays: 90` (`src/api/http.ts:577-582`) with zero MFA implementation in `backend/app/`; all 6 UI preference/notification toggles are write-only (`localStorage` / memory) and never read or enforced anywhere; stale IAM policy in `src/api/http.ts:32-54` + `src/pages/SettingsPage.tsx:133` + `src/pages/LandingPage.tsx:84-106`; Phase 5A/5A.1 `POST /api/aws/verify` is NOT wired into the frontend; notification read state resets on every page reload (`src/api/http.ts:163`). |
| **H. Evidence Assistant** (`AiAssistantPanel.tsx`, `ai.py`) | **PASS** (minor gaps) | Answers cleanly in demo mode with explicit `Evidence used` citations and AI-boundary safety banner; backend has redaction, prompt-injection defense, dollar-number verifier, and deterministic fallback (`backend/app/ai/assistant_service.py`). **Gaps:** `/api/ai/explain` and `/api/ai/assistant` have **no rate limiting** (`backend/app/api/routes/ai.py`); `AssistantContext` omits `accountId` for multi-account Q&A scoping (`backend/app/ai/assistant_service.py:493-507`); `AnalysisHistory` omits `account_id` on general assistant queries (`backend/app/ai/assistant_service.py:372-382`). |

---

## 4. Frontend Audit

- **Responsive Matrix (Playwright CLI, Light & Dark modes):** Tested **12 routes** (`/`, `/login`, `/docs`, `/app/overview`, `/app/findings`, `/app/findings/fnd-1002`, `/app/findings/fnd-1004`, `/app/scans`, `/app/scans/scn-2026-1226-01`, `/app/costs`, `/app/remediation`, `/app/settings`) across **5 viewports** (`1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`) in both Light and Dark themes (120 checks total):
  - **Horizontal overflow:** `0` failures (`overflowFindings: []`).
  - **Broken images (`naturalWidth === 0`):** `0` failures.
  - **Console errors / warnings:** `0` (only standard React DevTools `[INFO]` message).
  - **Uncaught page errors / failed network requests (`>=400`):** `0`.
  - **Interactive checks:** Evidence Assistant opened & answered with `Evidence used` block; EBS Finding Detail (`fnd-1004`) inspected visually (confirmed flat `0%` line bug!).
- **Visual Inspection Notes:**
  - Light (`Cloud Canvas`) and Dark (`Abyss Navy`) modes render cohesively with strong typographic hierarchy and clear contrast (`findings-real-dark-1440.png`, `overview-light-1440.png`, `landing-light-1440.png`, `overview-mobile-390.png`).
  - Minor polish: right-most x-axis label `12-26` on `OverviewPage` daily spend chart hugs the right margin; `OverviewCharts.tsx` charts lack explicit empty states when `data.length === 0`.
- **Network Request Hygiene:** `AppLayout.tsx:74-77` calls `useAccountsQuery()`, `useOverviewQuery()`, `useNotificationsQuery()`, and `useSettingsQuery()`. In HTTP mode, `getNotifications()` (`src/api/http.ts:494-497`) duplicates `/api/aws/accounts` + `/api/overview`, and `getSettings()` (`src/api/http.ts:547`) duplicates `/api/me` + `/api/aws/accounts` — causing redundant requests on every mount.
- **Asset & Copy Hygiene:** `src/layouts/AppLayout.tsx:53` uses a raw `/src/assets/images/...` string (works via `vite.config.ts:15-29` copy plugin, though ES `import` is cleaner for hashing/caching). `AppLayout.tsx:402,409,418,425,428` has hardcoded `'Elena Vance'` / `'elena.vance@acme-cloud.io'` fallbacks when user/settings are absent.
- **Demo Data Truthfulness Check:** Mock snapshot findings (`fnd-1019`, `fnd-1015`) estimate monthly cost from full snapshot GiB size (and `fnd-1019` displays `High confidence`), whereas the real backend `snapshot_old.py` intentionally refuses to estimate from full volume size.
- **Code Hygiene:** `grep` across `src/` found `0` `TODO`/`FIXME`/`HACK`, `0` `dangerouslySetInnerHTML`/`innerHTML`/`eval(`, `0` `console.log`, and `0` leaked `GEMINI_API_KEY`/`AI_API_KEY`. Root `package.json` includes unused/template server dependencies (`@google/genai`, `express`, `dotenv`) and has no `test` script (frontend tests run via `npx tsx --test`).

---

## 5. Backend Integration Audit

All 8 frontend adapter route groups in `src/api/http.ts` were compared line-by-line against FastAPI routes in `backend/app/api/routes/`:

| Endpoint | Method | Frontend Adapter | Backend Route | Contract Alignment |
|---|---|---|---|---|
| `/api/me` | `GET` | `http.ts:291` | `auth.py:50` | **Aligned** |
| `/api/auth/login` | `POST` | `http.ts:303` | `auth.py:15` | **Aligned** (`20/minute` rate limit) |
| `/api/auth/logout` | `POST` | `http.ts:312` | `auth.py:38` | **Aligned** (`204 No Content`) |
| `/api/overview` | `GET` | `http.ts:487` | `overview.py:28` | **Aligned** |
| `/api/aws/accounts` | `GET` | `http.ts:482` | `overview.py:45` | **Aligned** (semantic bug: `overview.py:54` treats any historical scan as `"connected"`) |
| `/api/aws/verify` | `POST` | **MISSING** | `overview.py:67` | **Unwired** (`10/minute` rate limit, verified in backend tests) |
| `/api/findings` | `GET` | `http.ts:316` | `findings.py:37` | **Aligned** (query params & `Paged<Finding>` match) |
| `/api/findings/{id}` | `GET` | `http.ts:339` | `findings.py:69` | **Aligned** |
| `/api/findings/{id}/status` | `PATCH` | `http.ts:351` | `findings.py:85` | **Aligned** |
| `/api/scans` | `GET` | `http.ts:359` | `scans.py:32` | **Aligned** |
| `/api/scans` | `POST` | `http.ts:366` | `scans.py:42` | **Partial** (`regions` omitted by frontend; `202 Accepted` & `409 Conflict` supported) |
| `/api/scans/compare` | `GET` | `http.ts:386` | `scans.py:60` | **Aligned** |
| `/api/scans/{id}` | `GET` | `http.ts:376` | `scans.py:78` | **Aligned** |
| `/api/costs` | `GET` | `http.ts:394` | `costs.py:22` | **Aligned** |
| `/api/costs/changes` | `GET` | `http.ts:405` | `costs.py:43` | **Aligned** |
| `/api/remediation` | `GET` | `http.ts:425` | `remediation.py:19` | **Aligned** (side-effecting GET writes missing plan rows) |
| `/api/remediation/{id}` | `GET` | `http.ts:415` | `remediation.py:29` | **Aligned** (side-effecting GET writes missing plan rows) |
| `/api/remediation/{id}/review` | `PATCH` | `http.ts:434` | `remediation.py:39` | **Aligned** (`not_reviewed` unexposed in UI) |
| `/api/rules` | `GET` | `http.ts:442` | `rules.py:14` | **Aligned** |
| `/api/rules/{id}` | `PATCH` | `http.ts:449` | `rules.py:25` | **Aligned** |
| `/api/ai/explain` | `POST` | `http.ts:457` | `ai.py:24` | **Aligned** (no rate limiter) |
| `/api/ai/assistant` | `POST` | `http.ts:466` | `ai.py:38` | **Aligned** (no rate limiter; `accountId` absent in context) |

---

## 6. Security Review

**Strengths Verified:**
- Zero AWS mutation calls; strictly read-only IAM posture and STS AssumeRole with ExternalId enforcement (`backend/app/aws/verifier.py`).
- Server-side only AI calls with payload redaction, `<untrusted_cloud_metadata>` isolation, prompt-injection defense, and output dollar-amount verification (`backend/app/ai/assistant_service.py`).
- HttpOnly cookies (no JWTs in `localStorage`/`sessionStorage`), tenant-isolated queries (`user_id == current_user.id`), open-redirect validation on login (`src/pages/AuthPages.tsx:138-141`).
- Zero XSS sinks (`dangerouslySetInnerHTML`/`innerHTML`/`eval`) or secret keys found in `src/`.

**Gaps Identified:**
- **No rate limiting** on `POST /api/ai/explain` or `POST /api/ai/assistant` (`backend/app/api/routes/ai.py`) — exposes LLM quota/cost exhaustion risk for authenticated sessions.
- **Misleading security claim** in UI: `mfaEnforced: true` is hardcoded in `src/api/http.ts:578` despite zero MFA/TOTP support in `backend/app/`.
- **Stale IAM policy blueprint** in frontend (`src/api/http.ts:32-54`, `src/pages/LandingPage.tsx:84-106`, `src/pages/SettingsPage.tsx:133`) grants unused `cloudwatch:GetMetricData` and omits required `sts:GetCallerIdentity` (users copying the policy from the UI will fail `verify` / identity checks!).
- **Hardcoded demo password** (`FinSightDemo!2026`) pre-filled in `/login` even when `isMockMode === false` (`src/pages/AuthPages.tsx:128-129`).
- **Mid-session `401` expiry** is not intercepted globally to redirect back to `/login`.

---

## 7. Test Execution Results (Executed Fresh in Phase 5C.1)

| Check | Command | Actual Result |
|---|---|---|
| Backend lint, typecheck & pytest + coverage | `/tmp/fs_venv/bin/ruff check backend && /tmp/fs_venv/bin/mypy --config-file /dev/null --ignore-missing-imports backend/app backend/main.py && PYTHONPATH=backend /tmp/fs_venv/bin/pytest -v --cov=backend/app --cov-report=term-missing backend/tests` | **Exit 0 — 54 passed, 1 upstream Starlette deprecation warning (`anyio.abc.BlockingPortal`), 89% total coverage (3,393 stmts, 372 missed)** |
| Frontend unit tests | `npx --yes tsx --test src/lib/savings.test.ts src/api/http.test.ts` | **Exit 0 — 16 passed, 0 failed** |
| Frontend production build | `compile_applet` (`npm run build`) | **Build succeeded** |
| Frontend TypeScript check | `lint_applet` (`tsc --noEmit`) | **Linting completed successfully (0 errors)** |
| Live browser audit (Playwright CLI) | 12 routes × 5 viewports (`1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`) × Light & Dark modes | **0 horizontal overflows, 0 broken images, 0 console errors/warnings, 0 page errors, 0 failed network requests** (plus visual confirmation of EBS `0%` chart defect) |

---

## 8. Issues Grouped by Priority (P0–P3)

### P0 — Critical Truthfulness / Blocking Broken Copy
*(No crashers or data-loss bugs found; highest-severity items are truthfulness & contract accuracy issues.)*

*(None strictly blocking demo launch; see P1 below.)*

### P1 — High Priority (Fix First in Phase 5C.2)
| ID | File & Location | Problem | User Impact | Evidence / Repro | Recommended Fix | Dependencies |
|---|---|---|---|---|---|---|
| **P1-1** | `src/api/http.ts:32-54`, `src/pages/LandingPage.tsx:84-106`, `src/pages/SettingsPage.tsx:133` | Stale IAM policy blueprint includes unused `cloudwatch:GetMetricData` and **omits required `sts:GetCallerIdentity`**. | Users copying the policy from UI fail least-privilege audit and `sts:GetCallerIdentity` verification. | Verified vs `AWS_ONBOARDING_GUIDE.md` & `backend/app/aws/verifier.py`. | Centralize a single shared IAM policy constant matching `AWS_ONBOARDING_GUIDE.md` and update `SettingsPage.tsx` copy. | None |
| **P1-2** | `src/charts/OverviewCharts.tsx:412` | `UtilizationTrendChart` coerces `null`/`undefined` CPU to `0%` and renders a flat `0%` line when CPU data is absent (e.g., unattached EBS volume). | Violates FinOps missing-telemetry invariant; misleads engineers into reading missing/N/A metrics as `0%`. | Observed visually on `/app/findings/fnd-1004` (`finding-detail-ebs-dark.png`). | Show explicit `"No CPU telemetry / N/A for this resource type"` state when no numeric `cpuPercent` points exist; set `connectNulls={false}` and render `"No data"` for null tooltip values. | None |
| **P1-3** | `src/api/http.ts:577-582`, `src/pages/SettingsPage.tsx:270-354` | Hardcodes `mfaEnforced: true` (zero MFA code in `backend/app/`), `sessionTimeoutMinutes: 60`, `auditRetentionDays: 90`; all 6 Settings toggles are write-only and never enforced. | Erodes trust during security review; toggles appear functional but do nothing. | Confirmed via `grep` across `backend/app/` and `src/`. | Set `mfaEnforced: false` (or display `"Not implemented — single-factor"`), label local UI prefs honestly, remove/disable unimplemented alert toggles or persist/wire them cleanly. | None |
| **P1-4** | `backend/app/api/routes/ai.py:24-50` | `POST /api/ai/explain` and `POST /api/ai/assistant` lack `@limiter.limit(...)` rate limiting. | Authenticated session can spam Gemini API calls causing quota exhaustion / cost spikes. | Route file lacks `limiter` import (unlike `auth.py` and `overview.py`). | Add per-user/IP rate limits via existing SlowAPI `limiter` (e.g., `15/minute`). | None |
| **P1-5** | `src/pages/OverviewPage.tsx:150-154`, `src/pages/CostsPage.tsx:88-92` | `momDeltaPercent` / `periodDeltaPercent` default to `0` (`+0%`) when `previous.totalUsd <= 0`. | Masks missing prior-period baseline as flat `0%` change. | Direct code inspection. | Return `null` when prior baseline is missing/zero and display `—` / `"Baseline unavailable"`. | None |

### P2 — Medium Priority (Core UX & Full-Stack Completeness)
| ID | File & Location | Problem | User Impact | Recommended Fix | Dependencies |
|---|---|---|---|---|---|
| **P2-1** | `src/api/client.ts`, `src/api/http.ts`, `src/pages/SettingsPage.tsx` | Phase 5A/5A.1 `POST /api/aws/verify` is not wired into the frontend. | Users in real-API mode cannot verify IAM role / ExternalId / region connectivity from the UI. | Add `verifyAwsConnection()` to `FinSightApi` + `"Verify AWS Connection"` panel/button in Settings (honestly hidden/disabled in demo mode). | P1-1 |
| **P2-2** | `backend/app/api/routes/overview.py:54` | `has_role = bool(settings.aws_role_arn.strip()) or bool(scans)` marks account `"connected"` if any historical scan exists, even if `AWS_ROLE_ARN` is currently unset. | Misrepresents disconnected backend state as `"connected"`. | Derive `status` from active `AWS_ROLE_ARN` (separate historical scan presence field if needed). | None |
| **P2-3** | `src/pages/AuthPages.tsx:128-129`, `src/hooks/useAuth.tsx:66-74` | `/login` pre-fills demo credentials even in real-API mode; `me()` outage/500 silently redirects to `/login`; no global mid-session `401` expiry redirect. | Confusing login UX & poor error visibility in real backend deployments. | Only pre-fill demo credentials when `isMockMode === true`; distinguish `401` from network/5xx errors in `AuthProvider`; add TanStack Query global `401` handler. | None |
| **P2-4** | `src/pages/ScansPage.tsx:123,320`, `src/pages/ScanDetailPage.tsx:196-204`, `src/api/http.ts:365-371` | Hardcoded `(demo dataset)` / `simulated` copy in real-API mode; failed scan `Retry` button only navigates back; `startScan()` omits `regions`. | Confusing copy in live deployments and inability to scope scans by region from UI. | Gate demo copy behind `isMockApiMode`; wire actual retry action on failed scan detail; add optional `regions` arg to `startScan()`. | None |
| **P2-5** | `src/pages/CostsPage.tsx:112,399-405`, `src/pages/FindingsPage.tsx:126-129` | Costs header claims `Region scope: {region}` despite account-wide Cost Explorer query; `"Inspect Findings"` link drops selected service filter; `FindingsPage` ignores `?service=`. | Subtle data-scope dishonesty & broken cross-page drill-down. | Display `"All regions (Cost Explorer account total)"` on CostsPage; pass `?service=` and sync filter state in `FindingsPage`. | None |
| **P2-6** | `src/pages/FindingsPage.tsx:144-155`, `src/pages/OverviewPage.tsx:64-70`, `src/pages/RemediationPage.tsx:44` | Client-side summary/lookup queries cap at `pageSize: 100–200`, silently truncating savings totals or Formula disclosures on larger accounts; Findings fires a redundant parallel request per filter change. | Under-counted totals or missing Formula controls when >100–200 findings exist. | Add summary/aggregate metadata to backend `Paged[Finding]` or dedicated endpoint; reuse cached finding data. | None |
| **P2-7** | `src/pages/RemediationPage.tsx:85-93,397-415` | `handleCopy` shows `"Copied"` even when clipboard fails; no UI button to revert approval back to `not_reviewed`. | False-positive copy confirmation; users cannot undo review decision in UI. | Show error feedback on clipboard failure; add `"Reset review"` control wired to `'not_reviewed'`. | None |
| **P2-8** | `src/pages/FindingsPage.tsx:120,532` | Custom Saved Filter Views are lost on reload (`useState`); `disabled={updateStatus.isPending}` locks every row dropdown during one row's update. | Lost user workflow state & unnecessary table lock. | Persist custom presets in `localStorage`; track pending finding ID individually (`updateStatus.variables?.id`). | None |

### P3 — Low Priority (Polish & Hygiene)
| ID | File & Location | Problem | Recommended Fix |
|---|---|---|---|
| **P3-1** | `src/layouts/AppLayout.tsx:74-77`, `src/api/http.ts:494-497,547` | Duplicate `/api/aws/accounts`, `/api/overview`, and `/api/me` requests on workspace mount from `getNotifications()` and `getSettings()`; notification read state resets on page reload. | Derive notifications/settings from shared React Query caches and persist read IDs in `localStorage` (or add backend endpoint). |
| **P3-2** | `src/layouts/AppLayout.tsx:53,402,409,418,425,428` | Raw `/src/assets/...` path (works via Vite copy plugin, skips hashing); hardcoded `'Elena Vance'` fallbacks. | Switch avatar to ES `import`; replace fallback name/email with neutral `'Workspace User'` / empty string. |
| **P3-3** | `backend/app/services/remediation_service.py:134-135`, `backend/app/ai/assistant_service.py:372-382,493-507` | Side-effecting `GET /api/remediation/{id}` commits DB writes; `AssistantContext` omits `accountId`; `AnalysisHistory` omits `account_id` on general Q&A. | Lazily create plans on review/scan or document idempotent upsert; include optional `accountId` in `AssistantContext`. |
| **P3-4** | `src/charts/OverviewCharts.tsx`, `src/api/mock.ts`, `package.json` | Missing chart empty states & slight `12-26` right-edge clipping on Overview daily chart; mock snapshot findings (`fnd-1019`/`fnd-1015`) estimate from full volume size unlike backend `snapshot_old.py`; unused template deps (`@google/genai`, `express`, `dotenv`) & no `npm test` script. | Add empty-state UI + right chart padding; align mock snapshot copy/formula note with backend policy; add `"test"` script & prune unused deps if confirmed unneeded. |

---

## 9. Completed vs Incomplete Features

**Completed & Verified:**
- Public marketing/docs site (`/`, `/docs`, legal placeholders) with Light/Dark theme toggle.
- Precision Control Room workstation shell (`Cloud Canvas` Light & `Abyss Navy` Dark) responsive across 5 viewports (`390px`–`1440px`).
- Deterministic savings calculator library + backend pricing catalog & unit-price audit disclosure UI.
- 6 deterministic AWS waste detection rules (with missing-telemetry null guards on backend).
- Read-only STS AssumeRole + ExternalId backend verifier (`POST /api/aws/verify`) + secret/key redaction.
- AI Evidence Assistant & Finding Explanation service with redaction, prompt-injection checks, output dollar verifier, and deterministic fallback.
- Automated backend tests (54 passing, 89% coverage), frontend unit tests (16 passing), `ruff`, `mypy`, `tsc --noEmit`, `vite build`.

**Incomplete / Not Verified:**
- Live AWS sandbox pilot & end-to-end validation against real AWS credentials/Cost Explorer/CloudWatch (`NOT VERIFIED`).
- Frontend UI wiring for `POST /api/aws/verify` and scan region selection.
- Real self-service user registration / password reset / MFA / TOTP.
- Server-side persistence for UI notification preferences, alert delivery (Slack/email), and saved filter views.
- Live PostgreSQL + Docker Compose end-to-end smoke run in this container (no DB service available).

---

## 10. Recommended Phase 5C.2 Implementation Sequence

1. **Batch 1 — Truthfulness & Security Accuracy (P1-1 through P1-5):**
   - Centralize & sync the read-only IAM policy (`sts:GetCallerIdentity`, drop `cloudwatch:GetMetricData`) across `src/api/http.ts`, `src/pages/LandingPage.tsx`, and `src/pages/SettingsPage.tsx`.
   - Fix `UtilizationTrendChart` (`null` handling + N/A state for non-CPU resources like EBS).
   - Fix `momDeltaPercent` / `periodDeltaPercent` missing-baseline `0%` coercion on `OverviewPage` & `CostsPage`.
   - Remove hardcoded `mfaEnforced: true` and honestly label/clean up unimplemented Settings toggles.
   - Add SlowAPI rate limiting to `backend/app/api/routes/ai.py`.
2. **Batch 2 — Real Backend Integration & Auth Hardening (P2-1 through P2-4):**
   - Wire `POST /api/aws/verify` into `src/api/http.ts` & `SettingsPage.tsx`.
   - Fix `overview.py:54` `"connected"` status bug.
   - Fix `AuthPages.tsx` pre-filled demo credentials (mock mode only) + `AuthProvider` 401/outage handling.
   - Fix `ScansPage` demo-only copy, failed-scan retry action, and optional `regions` scan parameter.
3. **Batch 3 — Data Scope, Drill-Down & Interaction Fixes (P2-5 through P2-8):**
   - Fix `CostsPage` region label & `?service=` drill-down to `FindingsPage`.
   - Fix `RemediationPage` clipboard error handling & `"Reset review"` (`not_reviewed`) action.
   - Persist custom Saved Filter Views in `localStorage` & scope finding status dropdown loading state per row.
   - Address >100–200 row truncation on KPI/summary/remediation lookup queries.
4. **Batch 4 — Hygiene & Portfolio Polish (P3-1 through P3-4):**
   - Deduplicate `getNotifications`/`getSettings` network calls & persist notification read IDs.
   - Align mock snapshot finding disclaimer with backend policy; add chart empty states & right-axis padding.
   - Re-run full verification (`ruff`, `mypy`, `pytest --cov`, `tsx --test`, `compile_applet`, `lint_applet`, Playwright browser sweep).
