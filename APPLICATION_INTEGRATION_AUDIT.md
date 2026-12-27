# FinSight — Phase 2 Application & Backend Integration Audit

**Audit Date:** 2026-12-27
**Repository:** `https://github.com/Tejas5405/FinSight`
**Scope:** End-to-end integration audit of the existing React 19 / TypeScript / Vite frontend (`src/`) and FastAPI / SQLAlchemy / Alembic / Boto3 backend (`backend/`), targeted defect remediation, regression tests, and live multi-viewport verification.

---

## 1. Frontend Architecture Assessment

The frontend is a React 19 + TypeScript + Vite single-page application using Tailwind CSS 4, Radix UI primitives, Lucide React icons, React Router, Recharts, and TanStack Query.

**Strengths**
- Clean API adapter abstraction (`FinSightApi` interface in `src/api/client.ts`) with interchangeable `mockFinSightApi` (demo mode) and `HttpFinSightApi` (real FastAPI backend mode selected via `VITE_USE_MOCK_API` / `VITE_API_BASE_URL` in `src/api/index.ts`).
- `HttpFinSightApi` uses `credentials: "include"`, request timeouts (`AbortController`), structured `ErrorResponse` parsing, content-type validation, and network-error wrapping without storing JWTs in `localStorage` or `sessionStorage`.
- No dangerous HTML injection sinks (`dangerouslySetInnerHTML`, `innerHTML`) or browser popups (`window.open`, `alert`) were found across `src/`.
- Clear separation between deterministic savings calculations (`src/lib/savings.ts`), filtering/sorting (`src/lib/findingsFilter.ts`), query hooks (`src/hooks/useFinSightQueries.ts`), and presentation components.

**Defects Verified & Fixed**
- **`src/lib/savings.ts` (`aggregateDailyCosts`):** Previously summed only `EC2`, `RDS`, `EBS`, `S3`, and `VPC`, silently dropping real backend Cost Explorer service names (`EBS / Network`, `CloudWatch`, `KMS`, `ElastiCache`, `Unattributed`) and collapsing days containing only those services to `null`. Fixed to accumulate all non-null service rows into daily totals while preserving `null` for `Unavailable` / `usd === null` intervals.
- **`src/hooks/useFinSightQueries.ts`:** Initialized `accountId` to the mock ID `'acc-prod-01'` even when connected to the real backend, causing wasted initial requests before `/api/aws/accounts` resolved. Fixed to initialize `accountId` to `''` outside mock mode and gate account-scoped queries (`useOverviewQuery`, `useScansQuery`, `useCostsQuery`, `useCostChangesQuery`, `useRemediationPlansQuery`) with `enabled: Boolean(accountId)`.
- **`src/pages/FindingDetailPage.tsx`:** `explainFinding.data` persisted across client-side finding navigation without resetting, allowing an AI explanation generated for Finding A to display on Finding B. Fixed with a `useEffect` calling `explainFinding.reset()` when `id` changes.
- **`src/components/assistant/AiAssistantPanel.tsx`:** Chat history persisted across finding context changes. Fixed to clear `messages` and `lastFailedQuestion` when `context.findingId` changes.
- **`src/pages/PlaceholderPages.tsx`:** Technical docs referenced an outdated Multi-AZ multiplier formula (`× az_multiplier`) and deprecated env var name (`VITE_FINSIGHT_API_URL`). Updated to match the actual backend formula and `VITE_API_BASE_URL`.

**Remaining Non-Blocking Observations**
- `src/pages/RemediationPage.tsx` (`handleCopy`) sets `copiedId` even if `navigator.clipboard.writeText` rejects in restricted/headless contexts.
- `src/api/http.ts` hardcodes `sessionTimeoutMinutes: 60` (matching backend `jwt_expiry=60` default, not dynamically returned by `/api/me`).
- In demo mode (`mockFinSightApi`), the Evidence Assistant responds honestly with `"Insufficient evidence..."` when a prompt does not match a keyword-grounded evidence topic (verified on `/app/overview`).

---

## 2. Backend Architecture Assessment

The backend is a FastAPI application (`backend/main.py`) backed by SQLAlchemy, Alembic, PostgreSQL (with SQLite compatibility in tests), Boto3, SlowAPI rate limiting, and server-side Google Gemini integration via `google-genai`.

**Strengths**
- Clean layered separation: routes (`app/api/routes/`), Pydantic Contract V2 schemas (`app/schemas/`), repositories (`app/repositories/`), domain services (`app/services/`), AWS read-only client/collector (`app/aws/`), deterministic rules (`app/rules/`), pricing catalog/calculator (`app/pricing/`), AI redaction/guardrails (`app/ai/`), and remediation templates (`app/remediation/`).
- Production startup validation (`Settings.validate_startup_config`) rejects placeholder `JWT_SECRET`, SQLite `DATABASE_URL`, wildcard `CORS_ORIGINS`, `COOKIE_SECURE=False`, invalid `AWS_ROLE_ARN`, short `AWS_EXTERNAL_ID`, and missing `AI_API_KEY` when `AI_PROVIDER != "none"`.
- Consistent security headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`) and structured JSON error responses (`ErrorResponse`) with zero secret leakage in exception handlers or failed scan messages.
- Tenant isolation enforced across every query via `user_id` scoping (verified by automated tests).

**Defects Verified & Fixed**
- **`backend/app/repositories/scan_repository.py` (`build_overview`):** `AnalysisHistory` query was not scoped by `account_id` and silently rewrote `"ai"` events to `"scan"`. Fixed to filter by `(AnalysisHistory.account_id == account_id) | (AnalysisHistory.account_id.is_(None))` and `AnalysisHistory.category.in_({"scan", "finding", "remediation", "rule"})`.
- **`backend/app/services/scan_service.py` (`_persist_scan_results`):** Repeat scans updated `savings_monthly_usd`, `savings_formula`, and evidence rows without clearing cached `explanation_json`, risking stale dollar figures in AI explanations. Fixed to clear `explanation_json` whenever a finding is re-opened or its savings amount or formula changes.
- **`backend/app/ai/assistant_service.py` (`_gather_assistant_evidence`):** Fetched the latest `CostSnapshot` for `user.id` regardless of `context.range`. Fixed to infer `range_key` (`7d` / `30d` / `90d`) from `context.range` when supplied and scope the query accordingly.

---

## 3. API Contract Compatibility

Every `HttpFinSightApi` method maps to an implemented FastAPI endpoint with matching HTTP method, path, payload structure, and error handling:

| Domain | Frontend Method | FastAPI Endpoint | Status |
|---|---|---|---|
| Auth | `me()` | `GET /api/me` | Compatible (401 -> `null`) |
| Auth | `login()` | `POST /api/auth/login` | Compatible (HttpOnly cookie set) |
| Auth | `logout()` | `POST /api/auth/logout` | Compatible (`204 No Content`) |
| Accounts | `getAccounts()` | `GET /api/aws/accounts` | Compatible |
| Overview | `getOverview()` | `GET /api/overview` | Compatible (activity scoping fixed) |
| Scans | `listScans()` | `GET /api/scans` | Compatible |
| Scans | `startScan()` | `POST /api/scans` | Compatible (`202 Accepted`, `409 Conflict` guard) |
| Scans | `getScan()` | `GET /api/scans/{id}` | Compatible |
| Scans | `compareScans()` | `GET /api/scans/compare` | Compatible |
| Findings | `listFindings()` | `GET /api/findings` | Compatible (filters, sort, pagination) |
| Findings | `getFinding()` | `GET /api/findings/{id}` | Compatible (404 -> `null`) |
| Findings | `updateFindingStatus()` | `PATCH /api/findings/{id}/status` | Compatible |
| Costs | `getCostSummary()` | `GET /api/costs` | Compatible (daily aggregation fixed) |
| Costs | `getCostChanges()` | `GET /api/costs/changes` | Compatible |
| Remediation | `listRemediationPlans()` | `GET /api/remediation` | Compatible |
| Remediation | `getRemediationPlan()` | `GET /api/remediation/{id}` | Compatible |
| Remediation | `reviewPlan()` | `PATCH /api/remediation/{id}/review` | Compatible |
| Rules | `listRules()` | `GET /api/rules` | Compatible |
| Rules | `setRuleEnabled()` | `PATCH /api/rules/{id}` | Compatible |
| AI | `explainFinding()` | `POST /api/ai/explain` | Compatible |
| AI | `askAssistant()` | `POST /api/ai/assistant` | Compatible (`CostSnapshot` range scoping fixed) |

**Minor Optional Backend Params Not Yet Surfaced in UI**
- `GET /api/costs` and `GET /api/costs/changes` accept optional `refresh: bool`.
- `PATCH /api/rules/{rule_id}` accepts optional `lookbackDays`.

---

## 4. Authentication Assessment

- Password hashing uses `bcrypt` with explicit >72-byte validation returning `422 VALIDATION_ERROR`.
- `POST /api/auth/login` sets an `HttpOnly`, `Secure` (configurable for local dev), `SameSite=lax` cookie (`finsight_access_token`). No JWT is ever stored in `localStorage` or `sessionStorage`.
- Protected endpoints reject missing, invalid, malformed, expired, and wrong-type (`refresh`) JWTs with `401`.
- Cross-tenant access checks confirm User B cannot view User A's scans, findings, comparisons, remediation plans, or AI explanations (`404` on foreign IDs).
- **No signup backend route exists** (intentionally out of scope for this phase).

**Security Hardening Fixes Applied**
- **`src/pages/AuthPages.tsx`:** Validated `?redirect=` query parameter to allow only single-slash relative internal paths (`startsWith('/') && !startsWith('//') && !includes('\\')`), falling back to `/app/overview`. Verified live in Playwright (`/login?redirect=https://evil.example.com` redirected to `/app/overview`).
- **`backend/main.py`:** Added CSRF `Origin` validation middleware rejecting cross-origin cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` requests with `403 FORBIDDEN` when an untrusted `Origin` header is present, while allowing configured `CORS_ORIGINS` and non-cookie `Authorization: Bearer` API clients. Covered by automated regression test.

**Note:** `POST /api/auth/login` still returns `accessToken` in the JSON body alongside the `HttpOnly` cookie to satisfy the Contract V2 client interface; the frontend ignores the body token and relies exclusively on the cookie.

---

## 5. AWS Integration Assessment

All AWS verification was performed exclusively via **Botocore Stubber** and **Moto** mocks; no live AWS resources were accessed or modified.

- Static scan across `backend/app/aws/` and `backend/app/pricing/` confirmed **zero mutating AWS SDK calls** (`delete_`, `terminate_`, `release_`, `modify_`, `stop_`, `create_`, `reboot_`, `detach_`, `disassociate_`, `put_bucket`, `update_bucket`).
- `ReadOnlyAwsSessionFactory` assumes IAM roles via `sts:AssumeRole` with `ExternalId`, fails cleanly when `AWS_ROLE_ARN` is missing or access is denied, and never leaks `AWS_EXTERNAL_ID` in failed scan records.
- `AwsResourceCollector` handles EC2 pagination (`NextToken`), surfaces `UnauthorizedOperation` as `AwsPermissionError`, degrades gracefully when `ec2:DescribeImages` is denied, and collects CloudWatch `p95` `ExtendedStatistics` without fabricating missing values (`None` preserved when metrics are absent).
- Multi-region collection, repeat-scan deduplication, scan diff comparison, concurrent scan conflict guard (`409`), and tenant isolation all pass automated Moto/Stubber tests.

---

## 6. Financial Calculation Integrity

All six deterministic rules were audited against both `backend/app/pricing/calculator.py` and `src/lib/savings.ts`:

| Rule ID | Formula Behavior | Missing-Data Handling | Status |
|---|---|---|---|
| `ebs_unattached` | `(size_gb * storage_rate) + (billable_iops * iops_rate)` (`gp3` subtracts 3,000 free IOPS; `io2` bills all IOPS) | Returns `unavailable` / `$0.00` if region rate missing | Verified |
| `eip_unassociated` | `hourly_rate * 730` from Pricing API | Returns `unavailable` / `$0.00` (no hardcoded `$3.65`) | Verified |
| `ec2_idle` | `max(0, current_hr - target_hr) * 730` | Returns `unavailable` for unmapped classes or missing rates | **Fixed** `c6i.4xlarge` typo |
| `ec2_stopped_with_volumes` | Separates `$0` compute from attached EBS storage spend | Preserves per-volume pricing lookups | Verified |
| `snapshot_old` | Never computes `VolumeSize * $0.05` | Always returns `unavailable` / `$0.00` without CUR attribution | Verified |
| `rds_idle` | `max(0, current_hr - target_hr) * 730` (Multi-AZ catalog rate used once, never double-multiplied) | Returns `unavailable` if engine/class rate missing | **Fixed** `licenseModel` filter |

**Financial Defects Verified & Fixed**
- **`backend/app/pricing/calculator.py`:** `EC2_DOWNSIZE_MAP["c6i.4xlarge"]` pointed to `"c6i.xlarge"` (4x step-down), inconsistent with every other `*.4xlarge` entry (`m5`, `m6i`, `c5`, `r5`). Corrected to `"c6i.2xlarge"` with unit test.
- **`backend/app/pricing/catalog.py`:** `fetch_rds_hourly_rate` omitted `licenseModel`, risking BYOL rates on commercial engines or ambiguous matching on open-source engines. Added `TERM_MATCH` filtering (`"No license required"` for PostgreSQL, MySQL, MariaDB, Aurora; `"License included"` for SQL Server / Oracle) verified with Botocore Stubber exact-parameter assertions.
- **`src/lib/savings.ts`:** `aggregateDailyCosts` now includes all normalized backend service names rather than dropping non-core services.
- **Advisory note:** `backend/app/remediation/templates.py` cites `~$0.05/GB-month` solely as prose context in a risk note (not used in any calculation).
- **Triage note:** Repeat scans transition disappeared `"open"` findings to `"resolved"` while preserving `"accepted"` triage choices; teams should verify removed resources before leaving accepted items active.

---

## 7. AI Security Assessment

- **Server-side isolation:** `GeminiAiProvider` runs exclusively in FastAPI; `AI_API_KEY` / `GEMINI_API_KEY` is never exposed in frontend env vars, API responses, or logs.
- **Redaction & injection containment:** `redact_payload` strips AWS account IDs, IAM ARNs, access keys (`AKIA...`), emails, private IPs, and external IDs before calling the LLM. Untrusted resource metadata is wrapped inside `<untrusted_cloud_metadata>` delimiters.
- **Numeric mutation blocking & fallback:** Tested adversarial responses attempting to inject `$999.00/mo` or prompt-inject `$9000` are rejected; deterministic fallback responses replace invalid, timed-out, rate-limited (`429`), or tampered LLM outputs without modifying stored `savings_monthly_usd`.
- **Auditability & freshness:** AI operations are recorded in `AnalysisHistory` with `category="ai"` (now excluded from non-AI overview activity categories). Cached `explanation_json` is invalidated when repeat scans change savings/formulas or re-open resolved findings.
- **Range scoping:** Fixed `_gather_assistant_evidence` to filter `CostSnapshot` by the requested `context.range` window (`7d` / `30d` / `90d`).

---

## 8. UX and Responsive Defects

Live headless Chromium inspection (`playwright-cli`) tested **11 routes** (`/`, `/login`, `/signup`, `/app/overview`, `/app/findings`, `/app/findings/:id`, `/app/scans`, `/app/scans/:id`, `/app/costs`, `/app/remediation`, `/app/settings`) across **5 viewports** (`1440×900`, `1280×720`, `1024×768`, `768×1024`, `390×844`) — **55 route/viewport checks total**.

- **Console/runtime errors:** `0` errors across all 55 checks (excluding ignored Vite HMR messages).
- **Empty/broken routes:** `0`.
- **Horizontal overflow found & fixed:**
  - `/app/scans/scn-2026-1226-01` overflowed at `1024×768` (`scrollWidth: 1034 > 1024`) and `768×1024` (`scrollWidth: 779 > 768`). Fixed in `src/pages/ScanDetailPage.tsx` by stacking the header summary grid until `xl`, adding `min-w-0` / `overflow-hidden`, and allowing long scan IDs/region lists to wrap. **Re-verified passing:** `1440×900`, `1024×768`, `768×1024`, and `390×844` all satisfy `scrollWidth <= innerWidth`.
- **Tight layout found & fixed:**
  - At `1440×900` with the docked Evidence Assistant panel open on `/app/overview`, KPI figures (`$29,840.00/30d`) pressed against card edges and the chart header wrapped tightly beside the 3-tab toggle. Fixed in `src/pages/OverviewPage.tsx` using responsive font sizing + flex wrapping (`flex-wrap items-baseline gap-x-1`, `sm:flex-wrap` header). **Re-verified visually** via updated screenshot capture.
- **Visual inspection:** Reviewed rendered captures for Landing, Overview (light, dark, assistant open, mobile `390px`), Findings (desktop + mobile), Finding Detail, Costs, Remediation, Settings, and Scan Detail (`768px`).

---

## 9. Tests Performed

All commands below were executed against the final edited codebase:

| Check | Command | Result |
|---|---|---|
| Frontend production build | `compile_applet` (`vite build`) | **Passed** (`Build succeeded`) |
| Frontend TypeScript check | `lint_applet` (`tsc --noEmit`) | **Passed** (0 errors) |
| Frontend unit & HTTP tests | `npx --yes tsx --test src/lib/savings.test.ts src/api/http.test.ts` | **Passed** (`16 passed, 0 failed`) |
| Backend lint | `ruff check backend` | **Passed** (`All checks passed!`) |
| Backend type check | `mypy --config-file /dev/null --ignore-missing-imports backend/app backend/main.py` | **Passed** (`53 source files`, 0 issues) |
| Backend pytest suite | `pytest -v backend/tests` | **Passed** (`39 passed, 1 warning`) |
| Live browser matrix | `playwright-cli` across 11 routes × 5 viewports + fix re-verification + open-redirect check | **Passed** (0 console errors, 0 remaining overflows) |

*(The single pytest warning is an upstream Starlette/AnyIO deprecation notice for `anyio.abc.BlockingPortal`.)*

**New Regression Tests Added**
- `src/lib/savings.test.ts`: `aggregateDailyCosts` summing backend normalized services (`EBS / Network`, `CloudWatch`, `Unattributed`) and preserving `null` for `Unavailable`.
- `backend/tests/test_pricing_and_savings.py`: `c6i.4xlarge -> c6i.2xlarge` mapping and RDS `licenseModel` `TERM_MATCH` filter verification via Botocore Stubber.
- `backend/tests/test_auth.py`: CSRF `Origin` validation rejecting untrusted cross-origin cookie mutations (`403`), permitting trusted `CORS_ORIGINS`, and allowing Bearer-authenticated clients.
- `backend/tests/test_phase2_regressions.py`: Overview activity `account_id` scoping + `"ai"` exclusion, repeat-scan stale `explanation_json` invalidation, and AI assistant `CostSnapshot` `context.range` scoping.

---

## 10. Remaining Implementation Priorities

1. **Multi-account CostSnapshot scoping in AI Assistant:** Scope `_gather_assistant_evidence` by `account_id` once `AssistantContext` supports multi-account selection or multiple live AWS accounts are connected.
2. **Expose optional backend controls in UI:** Add Cost Explorer force-refresh (`refresh=true`) on `/app/costs` and rule `lookbackDays` configuration on `/app/settings` when needed.
3. **Clipboard error feedback:** Surface a subtle inline fallback message in `src/pages/RemediationPage.tsx` when `navigator.clipboard.writeText` is unavailable instead of marking the command as copied.
4. **Live-stack E2E smoke test:** Execute a full Compose/PostgreSQL + FastAPI + React + read-only sandbox AWS role smoke test in a staging environment with real AWS IAM credentials (outside this container, where no Docker daemon or live AWS credentials are present).
5. **Dynamic session metadata:** Optionally expose server-configured `jwt_expiry` minutes from `/api/me` instead of hardcoding `sessionTimeoutMinutes: 60` in `src/api/http.ts`.
