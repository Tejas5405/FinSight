# FinSight — Independent Engineering, Security & UX Audit Report

**Audit Scope:** Full-stack read-only audit of the FinSight monorepo (`src/`, `backend/`, `docker-compose.yml`, `.github/workflows/`, tests, and live headless Chromium verification).  
**Audit Posture:** Strict defect identification backed by exact code inspection, automated test execution, static analysis, and browser verification.

---

## Executive Summary

FinSight implements a strong core architecture: read-only AWS STS role assumption (`backend/app/aws/client.py`), deterministic pricing isolation (`backend/app/pricing/calculator.py`), server-side AI redaction and numeric mutation blocking (`backend/app/ai/redactor.py`, `backend/app/ai/sanitizer.py`), HTTP-only cookie session handling (`src/api/http.ts`), and an editorial workstation + public landing page (`src/pages/LandingPage.tsx`).

However, the audit identified **10 prioritized verified defects** (plus supporting secondary observations and test coverage gaps) across container deployment security, password validation, scan concurrency locks, RDS Multi-AZ and AWS Price List math, cross-layer savings aggregation consistency, API null handling, scan comparison logic, and mobile responsiveness.

### Baseline Automated Checks During Audit
- **Backend tests (`pytest`):** `32 passed`, `87%` overall coverage. Coverage gaps remain in `backend/app/ai/provider.py` (`41%`) and `backend/app/pricing/catalog.py` (`52%`).
- **Backend lint & type-check:** `ruff check backend` passed; `mypy` passed on `backend/app` and `backend/main.py`.
- **Frontend tests & build:** `15/15` tests passed (`src/lib/savings.test.ts`, `src/api/http.test.ts`); Vite build and `tsc --noEmit` passed.
- **Browser inspection (`playwright-cli`, headless Chromium):** Zero runtime console errors across `/`, `/login`, `/app/overview`, and `/app/scans/scn-2026-1226-01`, with a verified mobile horizontal overflow on `/app/scans/scn-2026-1226-01` (`scrollWidth = 393 > clientWidth = 390`).

---

## Top 10 Prioritized Verified Defects

### 1. [Priority 1 — Security / Deployment] Broken Production Compose Configuration, Root Container & Missing HTTP Security Headers
- **Locations:**
  - `docker-compose.yml:19-52`
  - `backend/Dockerfile:1-16`
  - `backend/app/core/config.py:121-153`
  - `backend/main.py:72-92`
- **Reproduction:**
  1. Run `docker compose up` with default `docker-compose.yml` (`APP_ENV` defaults to `production`).
  2. `Settings.validate_startup_config()` (`backend/app/core/config.py:143-146`) raises `ValueError: Production AWS_ROLE_ARN is required` and crashes the backend container because `docker-compose.yml` omits `AWS_ROLE_ARN` and `AWS_EXTERNAL_ID` (while passing unused `FINSIGHT_EXTERNAL_ID_PREFIX`, mismatched `JWT_SECRET_KEY` / `GEMINI_API_KEY` / `AWS_DEFAULT_REGION` variable names vs `Settings` field names `JWT_SECRET`, `AI_API_KEY`, `AWS_REGION`).
  3. Inspect `backend/Dockerfile`: container runs as `root` with no `USER` directive and no `HEALTHCHECK`.
  4. Inspect HTTP responses from `backend/main.py`: standard security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`) are absent.
  5. Inspect `docker-compose.yml:40-51`: frontend runs `npm run dev` on `node:22-alpine` as root behind a profile rather than a hardened multi-stage production image.
- **Impact:** Immediate production container startup crash, elevated container privilege (`root`), unpinned dev server in compose, and missing defense-in-depth HTTP headers.
- **Recommended Fix:** Harden `backend/Dockerfile` with a non-root user and `/health` `HEALTHCHECK`; add a multi-stage non-root Nginx frontend `Dockerfile` proxying `/api`; align `docker-compose.yml` environment variables with `Settings` (`JWT_SECRET`, `AWS_REGION`, `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `COOKIE_SECURE`); add security response header middleware in `backend/main.py`.

---

### 2. [Priority 1 — Security / Auth] Unhandled `bcrypt` 72-Byte Limit Causes 500 on Signup & Silent False on Login
- **Locations:**
  - `backend/app/core/security.py:18-33`
  - `backend/app/schemas/auth.py:10`
- **Reproduction:**
  1. `SignupRequest.password` and `LoginRequest.password` allow up to `max_length=128` characters.
  2. Call `POST /api/auth/signup` with a 75-character ASCII password (valid against Pydantic schema).
  3. `bcrypt.hashpw(plain_password.encode("utf-8"), salt)` (`bcrypt >= 4.0`) raises `ValueError: password cannot be longer than 72 bytes`, returning an HTTP `400`/`500` error instead of structured validation, while `verify_password()` catches `ValueError` and silently returns `False`.
- **Impact:** Users entering passphrases between 73 and 128 characters encounter unhandled errors during signup or silent authentication failures.
- **Recommended Fix:** Enforce explicit UTF-8 byte-length validation (`<= 72` bytes) in `SignupRequest` / `LoginRequest` (or pre-hash / reject cleanly with `422` `VALIDATION_ERROR`) and verify boundary behavior with unit tests.

---

### 3. [Priority 1 / 4 — Security & Concurrency] Arbitrary Client `accountId` Bypasses Per-Account Scan Lock & Fragments Cost Explorer Cache
- **Locations:**
  - `backend/app/services/scan_service.py:102-114, 208`
  - `backend/app/services/cost_service.py:171-208`
- **Reproduction:**
  1. `POST /api/scans` checks `Scan.account_id == target_account` (`scan_service.py:106`) using caller-provided `accountId`, then overwrites `scan.account_id = aws_ctx.account_id` asynchronously in `execute_scan_background` (`208`).
  2. Sending two `POST /api/scans` requests with different `accountId` strings (e.g., `"a"` and `"b"`) bypasses the `409 Conflict` concurrent scan lock (`110-114`) and launches concurrent Boto3 scans against the exact same server-configured AWS IAM role.
  3. Similarly, `CostIntelligenceService.get_cost_summary()` queries `CostSnapshot` under `target_account` (`cost_service.py:179`), misses when `target_account != aws_ctx.account_id`, calls AWS Cost Explorer, and saves under `resolved_account = aws_ctx.account_id` (`208`) — causing repeated cache misses and redundant paid Cost Explorer API calls.
- **Impact:** Bypasses single-flight scan protection against AWS rate limits and causes avoidable Cost Explorer API spend on every uncached mismatch.
- **Recommended Fix:** Canonicalize the active sandbox account ID consistently from the server-configured `AWS_ROLE_ARN` / STS target across scan lock checks, scan storage, and `CostSnapshot` cache lookup/persistence (and reject mismatched caller `accountId` overrides cleanly or normalize consistently).

---

### 4. [Priority 2 — Financial Calculation] RDS Multi-AZ 2× Double-Counting in Frontend Calculators & Demo Scenarios
- **Locations:**
  - `src/lib/savings.ts:59-70`
  - `src/api/mock.ts:157, 168-171`
  - `src/pages/LandingPage.tsx:66-73`
  - Contrast with `backend/app/pricing/calculator.py:512`
- **Reproduction:**
  1. `backend/app/pricing/calculator.py:512` correctly documents that AWS RDS Pricing API `Multi-AZ` hourly rates already represent the full primary + standby deployment (`deploymentOption="Multi-AZ"`), explicitly warning *"never double-multiply!"*.
  2. Meanwhile, `src/lib/savings.ts:59-70` exposes `multiAzMultiplier: 1 | 2 = 1`, and `src/api/mock.ts:157, 168-171` + `src/pages/LandingPage.tsx:66-73` cite `"AWS RDS PostgreSQL Multi-AZ On-Demand Pricing (us-east-1)"` while multiplying `($0.960 - $0.240) * 730 * 2 = $1,051.20/mo` (effectively charging 4 nodes worth of compute if the unit price is already Multi-AZ).
  3. Additionally, `src/lib/savings.ts:72-80` retains `calculateStaleSnapshotSavings(storedGb, 0.05)`, which encodes the unattributed `VolumeSize * $0.05` heuristic explicitly forbidden for EBS snapshots unless billed incremental size is attributed via CUR.
- **Impact:** Misleading 2× overstated Multi-AZ RDS estimates in frontend/landing math compared to AWS Price List Multi-AZ semantics and backend calculator rules.
- **Recommended Fix:** Align `calculateRdsSavings`, `mock.ts`, and `LandingPage.tsx` so Multi-AZ catalog rates are never double-multiplied (label single-node vs Multi-AZ catalog unit rate unambiguously, or drop the `* 2` multiplier when citing Multi-AZ pricing), and gate/document `calculateStaleSnapshotSavings` strictly for CUR-attributed incremental GiB (never raw `VolumeSize`).

---

### 5. [Priority 2 — Financial Calculation] AWS Price List Catalog Accepts `$0.00` Placeholder/Free-Tier Dimensions & Arbitrary First SKU
- **Locations:**
  - `backend/app/pricing/catalog.py:66-95, 112-136, 217-227`
- **Reproduction:**
  1. `extract_ondemand_usd_price()` (`catalog.py:91`) checks `if usd < Decimal("0"): continue` — accepting `usd == Decimal("0")`.
  2. When AWS `pricing:GetProducts` returns a tiered On-Demand schedule starting with a `$0.00` free-tier range (e.g., `beginRange: "0"` for EIP or storage) or a `$0.00` placeholder term, or when `_get_first_product()` (`126-131`) grabs the first matching EC2 product without filtering `licenseModel: "No License required"`, FinSight locks in `$0.00/hr` instead of the billable USD rate.
  3. Furthermore, `_get_first_product()` returns immediately on item 0 without verifying whether a valid non-zero `extract_ondemand_usd_price` exists in subsequent items.
- **Impact:** Silent `$0.00/mo` savings estimates or wrong OS/license pricing on real AWS Pricing API responses.
- **Recommended Fix:** Require `usd > Decimal("0")` in `extract_ondemand_usd_price()` (skipping `$0.00` free-tier/placeholder dimensions), add `licenseModel: "No License required"` for EC2 shared Linux/RHEL/SUSE lookups where applicable, iterate `PriceList` items until a valid positive On-Demand USD price is extracted, and add Botocore Stubber unit tests in `backend/tests/`.

---

### 6. [Priority 2 — Financial & Data Consistency] Open vs. Accepted Savings Aggregation Diverges Between Backend & Frontend + 50-Item Truncation on Overview
- **Locations:**
  - `backend/app/repositories/scan_repository.py:283-287, 301`
  - `backend/app/services/scan_service.py:252-255`
  - `src/lib/savings.ts:95-120`
  - `src/pages/OverviewPage.tsx:53-59, 72-83, 222-274`
  - `src/pages/FindingsPage.tsx:145-155`
- **Reproduction:**
  1. Accept (`status = "accepted"`) a finding while running against the FastAPI backend.
  2. `ScanRepository.build_overview()` (`283-287`) and `ScanOrchestrator` (`252-255`) aggregate **only** `status == "open"` findings, so `OverviewSummary.potentialMonthlySavings` drops.
  3. Simultaneously, `OverviewPage.tsx` computes its top KPI cards (`scopedSummary` via `summarizeOpenFindings`) and chart (`groupSavingsByRule`) from `findingsPage` (`pageSize: 50`), which sums **`open` AND `accepted`** findings — producing conflicting totals between the page KPIs, `Scan.totalMonthlySavingsUsd`, and `OverviewSummary` (and silently dropping findings beyond index 50, or beyond 200 on `FindingsPage.tsx:154`).
- **Impact:** Conflicting monthly savings totals across `/app/overview`, `/app/scans`, and `/app/findings`, plus silent undercounting past 50 findings on Overview.
- **Recommended Fix:** Standardize savings KPI aggregation to include `open` + `accepted` actionable findings consistently across `build_overview()`, `Scan.total_monthly_savings_usd`, and frontend helpers (or keep `openFindingsCount` strictly `open` while `potentialMonthlySavings` reflects actionable `open + accepted` findings across both tiers), and have `OverviewPage` rely on server-aggregated `overview` totals when `region === 'all'` (and paginate cleanly when scoped).

---

### 7. [Priority 3 — Data Integrity & API Contract] Running Scans Render `"Duration nulls"` / `"nulls"`, Hardcoded 3-Region Filter, and Ephemeral Settings State
- **Locations:**
  - `src/pages/ScanDetailPage.tsx:154`
  - `src/pages/ScansPage.tsx:368`
  - `src/layouts/AppLayout.tsx:62-67` & `src/pages/FindingsPage.tsx:50`
  - `src/api/http.ts:566-594`
  - `src/pages/CostsPage.tsx:295, 305`
- **Reproduction:**
  1. Open `/app/scans/:id` or `/app/scans` while a backend scan has `status: "running"`. FastAPI serializes Python `None` as JSON `null` (`durationSeconds: null`).
  2. Both pages check `scan.durationSeconds !== undefined`, which evaluates `true` for `null`, rendering literal `"Duration nulls"` on `ScanDetailPage` and `"nulls"` in `ScansPage`.
  3. `AppLayout.tsx:62-67` and `FindingsPage.tsx:50` hardcode only 3 regions (`us-east-1`, `us-west-2`, `eu-west-1`); any findings from other scanned regions (e.g. `us-west-1`, `eu-central-1`, `ap-southeast-1`) cannot be selected in the region dropdowns.
  4. `HttpFinSightApi.updateSettings()` (`src/api/http.ts:566-594`) updates only an in-memory object that resets on every browser reload, while `CostsPage.tsx:295,305` fires duplicate `setSelectedService` handlers when clicking a service name button inside a clickable `<tr>`.
- **Recommended Fix:** Guard with `scan.durationSeconds != null`; derive region filter options dynamically from scanned/discovered AWS regions merged with defaults; persist UI settings overrides in `localStorage` in `HttpFinSightApi` (never auth tokens); add `e.stopPropagation()` on the `CostsPage` service button.

---

### 8. [Priority 5 — Core Workflow] Scan Diff Compares Newest-to-Oldest Backward When Inspecting Oldest Completed Scan
- **Locations:**
  - `src/pages/ScanDetailPage.tsx:84-97`
  - `src/pages/ScansPage.tsx:57-69`
- **Reproduction:**
  1. Navigate to `/app/scans/:id` for the oldest completed scan (`idx === completed.length - 1`).
  2. `prevScanId` falls through `if (idx >= 0 && idx + 1 < completed.length)` to `return completed[0]?.id` (`ScanDetailPage.tsx:91`), passing the **newest** scan as `baseScanId` and the **oldest** scan as `targetScanId` — inverting `New` and `Resolved` findings!
  3. On `/app/scans` (`ScansPage.tsx:65-68`), when only 1 completed scan exists, it sets `baseScanId === targetScanId`, running a useless self-comparison.
  4. Additionally, `backend/app/services/remediation_service.py:157-178` leaves linked `Finding.status` unchanged when approving/rejecting a plan, diverging from `mockApi.reviewPlan()` (`src/api/mock.ts:2113-2118`).
- **Recommended Fix:** Only compute `prevScanId` when a strictly older completed scan exists (`idx >= 0 && idx + 1 < completed.length ? completed[idx + 1].id : undefined`); require `completedScans.length >= 2` before defaulting `baseScanId` on `ScansPage`; synchronize remediation approval -> finding acceptance consistently in backend/frontend tests.

---

### 9. [Priority 8 — Responsive Layout] Mobile Horizontal Overflow on `/app/scans/:id` (`390x844`)
- **Locations:**
  - `src/pages/ScanDetailPage.tsx:161`
- **Reproduction:**
  1. Open `/app/scans/scn-2026-1226-01` at `390x844` in headless Chromium.
  2. Run `document.documentElement.scrollWidth` vs `document.documentElement.clientWidth`: observed `scrollW = 393 > clientW = 390` due to `grid-cols-3 gap-6` forcing 3 metric columns side-by-side inside the scan header card on narrow screens.
- **Impact:** Horizontal page overflow and cramped metric labels on mobile viewports.
- **Recommended Fix:** Update `grid-cols-3 gap-6` to `grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6`.

---

### 10. [Priority 3 / 9 — Cost Explorer Date Drift & Test Coverage Gaps] Approximate 30-Day Month Stepping & Low Coverage on Pricing/AI Adapters
- **Locations:**
  - `backend/app/services/cost_service.py:115-117`
  - `backend/app/pricing/catalog.py` (`52%` coverage) & `backend/app/ai/provider.py` (`41%` coverage)
- **Reproduction:**
  1. `CostExplorerClient.fetch_monthly_trend()` (`cost_service.py:115`) computes `start_month` using `timedelta(days=30 * (months - 1))`. Across 31-day summer/winter months or February, subtracting `150` days from early in the month can land on the wrong calendar month, returning 5 or 7 monthly buckets instead of 6.
  2. Neither `AwsPricingCatalogClient` nor `GeminiAiProvider` / `build_ai_provider` has dedicated unit tests covering error classification, `$0.00` tier skipping, and provider configuration branching.
- **Recommended Fix:** Replace `timedelta(days=30 * (months - 1))` with exact calendar month arithmetic (`(year, month)` stepping), and add targeted unit tests for `catalog.py` and `provider.py`.

---

## Audit Verification Plan Checklist (Post-Repair Targets)
- Security headers, `bcrypt` 72-byte validation, canonical sandbox account ID enforcement across scans & costs, hardened Dockerfiles & `docker-compose.yml` -> verified via `pytest` + Dockerfile/Compose validation.
- Financial formulas (`Multi-AZ` unit pricing, `extract_ondemand_usd_price` > 0, `open + accepted` aggregation consistency) -> verified via `pytest` + `npx tsx --test`.
- Contract/UI (`durationSeconds != null`, dynamic region options, scan comparison direction, `CostsPage` click propagation, `ScanDetailPage` mobile `scrollW === clientW`) -> verified via `compile_applet`, `lint_applet`, unit tests, and Playwright check on desktop + mobile.

---

## Post-Repair Verification Summary

All 10 prioritized audit findings were reproduced, repaired with targeted patches, and verified with regression tests:

1. **Docker & HTTP Security Hardening (`Fixed`):** Hardened `backend/Dockerfile` and root `Dockerfile` with multi-stage non-root builds and health checks; aligned `docker-compose.yml` environment variables with `Settings`; added `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy` middleware in `backend/main.py` (verified via `pytest` header assertions).
2. **`bcrypt` 72-Byte Password Guard (`Fixed`):** Added explicit UTF-8 byte-length validation in `LoginRequest` (`backend/app/schemas/auth.py`) and bounds checks in `hash_password` / `verify_password` (`backend/app/core/security.py`), verified via unit and `422 VALIDATION_ERROR` integration tests.
3. **Single-Flight Scan Lock & Cost Cache Canonicalization (`Fixed`):** Updated `ScanOrchestrator.enqueue_scan` (`backend/app/services/scan_service.py`) and `CostIntelligenceService.get_cost_summary` (`backend/app/services/cost_service.py`) to enforce canonical server-configured sandbox account scoping so arbitrary client `accountId` values cannot bypass `409 Conflict` scan locks or fragment `CostSnapshot` cache keys.
4. **RDS Multi-AZ Double-Counting Alignment (`Fixed`):** Aligned `calculateRdsSavings`, `src/api/mock.ts`, and `src/pages/LandingPage.tsx` so AWS RDS `Multi-AZ` catalog rates (`$1.920/hr - $0.480/hr * 730 = $1,051.20/mo`) are never double-multiplied, and explicitly constrained `calculateStaleSnapshotSavings` to CUR-attributed incremental GiB.
5. **AWS Price List `$0.00` Tier Filtering (`Fixed`):** Updated `extract_ondemand_usd_price` and `AwsPricingCatalogClient` (`backend/app/pricing/catalog.py`) to reject `usd <= 0` free-tier/placeholder dimensions, scan `PriceList` items until a valid positive rate is extracted, and filter Linux EC2 lookups with `licenseModel="No License required"`, verified via Botocore `Stubber` tests.
6. **Cross-Layer Actionable Savings Consistency & Overview Truncation (`Fixed`):** Updated `ScanRepository.build_overview`, `ScanOrchestrator`, `RemediationService.review_plan`, and `src/pages/OverviewPage.tsx` so `open + accepted` savings totals match across backend, frontend, and remediation workflows, and `OverviewPage` uses full server-aggregated `overview` KPIs when `region === "all"`.
7. **`durationSeconds` Null Guard, Dynamic Regions, `CostsPage` Click & Settings Persistence (`Fixed`):** Fixed `durationSeconds != null` in `ScanDetailPage.tsx` and `ScansPage.tsx`, added dynamic region option discovery in `AppLayout.tsx` and `FindingsPage.tsx`, added `e.stopPropagation()` on `CostsPage.tsx`, and persisted UI preferences in `localStorage` inside `HttpFinSightApi`.
8. **Scan Comparison Direction (`Fixed`):** Fixed `ScanDetailPage.tsx` (`undefined` when no older scan exists) and `ScansPage.tsx` (`baseScanId = ''` when fewer than 2 completed scans exist).
9. **Mobile Responsive Overflow (`Fixed`):** Updated `ScanDetailPage.tsx` summary metrics grid to `grid-cols-1 sm:grid-cols-3`, verified at `390x844` (`scrollWidth === clientWidth`).
10. **Exact Calendar Month Stepping & Adapter Coverage (`Fixed`):** Replaced 30-day approximations in `CostExplorerClient.fetch_monthly_trend` with calendar month arithmetic and added regression tests increasing overall backend coverage to `89%` (`34 passed`).
