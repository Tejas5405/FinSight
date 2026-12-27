# FinSight — Phase 5C.3 Portfolio Demo Readiness Report

**Date:** 2026-12-27  
**Milestone:** Phase 5C.3 — Portfolio Demo Readiness (incremental improvement; Precision Control Room design preserved)  
**AWS Live Validation Status:** **Not yet performed** (no live AWS credentials, `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, or hosted PostgreSQL instance exist in this environment).

---

## 1. Summary of Changes Implemented

### A. Deterministic Demo Data Consistency (`src/api/mock.ts`, `src/api/client.ts`)
Three concrete inconsistencies discovered during inspection were fixed so Overview, Findings, Scans, and Costs agree mathematically across all accounts and time ranges:

1. **Cost Range Consistency (`7d`, `30d`, `90d`):**  
   Previously, `generateCostData()` generated `daysCount` daily rows but returned hardcoded 30-day `byService` totals and hardcoded `2026-11-01..2026-11-30` previous-period metadata. Now:
   - Daily series are generated deterministically per service (`EC2`, `RDS`, `EBS`, `S3`, `VPC`) for **both** the current window and the exact preceding window of identical length.
   - `byService` totals, `totalUsd`, `previous.totalUsd`, `sharePercent`, and `changePercent` are derived directly from the daily rows so `sum(daily non-null) === sum(byService.usd) === totalUsd` to the cent across all 3 accounts (`acc-prod-01`, `acc-stg-02`, `acc-data-03`) and all 3 ranges (`7d`, `30d`, `90d`).
   - Trailing finalizing day (`2026-12-26`) remains `null` (never coerced to `$0.00`).
   - `Amazon Glacier` remains confirmed `$0.00` current and prior.
   - The 6-month `monthlyTrend` derives `Nov` and `Dec` consistently from 30-day series regardless of the active range selector.

2. **Scan Snapshot Totals Aligned with Overview & Findings:**  
   Previously, `INITIAL_SCANS` had hardcoded `totalMonthlySavingsUsd` values that drifted from `SCAN_FINDING_SNAPSHOTS` (e.g., `scn-2026-1226-01` showed `$3,172.09` vs Overview `$3,271.34`, and `scn-2026-1224-01` drifted by `$205.62`). Now `computeScanSnapshotMetrics()` derives `findingsCount` and `totalMonthlySavingsUsd` directly from `SCAN_FINDING_SNAPSHOTS` + `INITIAL_FINDINGS` (excluding `ignored` items), matching Overview down to the penny (`$3,271.34` on `acc-prod-01`, `$734.68` on `acc-stg-02`, `$806.77` on `acc-data-03`).

3. **Uniform Snapshot Sizing Disclaimers:**  
   Added the `"Demo dataset only: uses illustrative full-volume sizing. Live AWS evaluations omit dollar estimates when incremental snapshot block size cannot be determined."` limitation to `fnd-1007` and `fnd-3002`, matching `fnd-1015` and `fnd-1019` across all 4 `snapshot_old` demo findings.

4. **Safe Demo Reset (`resetDemoData()`):**  
   Added optional `resetDemoData?(): Promise<void>` on `FinSightApi` and implemented it on `MockFinSightApi`:
   - Cancels any in-flight simulated scan timers (`pendingScanTimers`).
   - Restores `findings`, `scans`, `scanSnapshots`, `remediationPlans`, `rules`, `activity`, `notifications`, `settings`, `simulateErrors = false`, and `activeAccountId = 'acc-prod-01'`.
   - Clears `localStorage` keys: `finsight.findings.presets.v1`, `finsight.notifications.read.v1`, and `finsight.demoWalkthrough.dismissed.v1`.

### B. Recruiter-Friendly Demo UX
- **Guided Demo Walkthrough (`src/components/shared/DemoWalkthroughCard.tsx`):** Compact, dismissible card mounted on `OverviewPage` strictly in demo mode (`isMockApiMode`), with direct step links through:
  1. Inspect Findings (all 6 rules, regions & filters)
  2. Audit Formula & Evidence (`fnd-1002`)
  3. See N/A Telemetry Handling (`fnd-1004`)
  4. Review Remediation Plan (`/app/remediation`)
  5. Compare Historical Scans (`/app/scans`)
  6. Explore Cost Drivers (`/app/costs`)
  Includes quick **Try Assistant**, **Reset Demo**, and dismiss (`×`) controls persisted via `localStorage`, plus a **Demo Tour** reopen button in the Overview header when dismissed.
- **Settings Reset Control (`src/pages/SettingsPage.tsx`):** Added **Reset Demo Dataset** inside *Security & Guardrails* (demo mode only) with inline `"Restored"` confirmation and TanStack Query cache invalidation.
- **Auth & Docs Clarity (`src/pages/AuthPages.tsx`, `src/pages/PlaceholderPages.tsx`):**
  - Added an explicit demo-mode note on Login explaining no live AWS account or real credentials are required.
  - Updated `/docs` to reference the new architecture, database, API, and ADR documents and transparently state current validation scope.
- **Existing Guardrails Confirmed:** Persistent demo banner in `AppLayout.tsx`, honest `"estimated, not guaranteed or realized savings"` disclaimers across Landing & Overview, and `mfaEnforced: false` (`NOT ENFORCED`) in Settings remain intact.

### C. Technical Documentation & Architecture Diagrams
- **`/README.md`** — Rewritten to cover all 16 portfolio sections: overview, problem statement, key features, stack, architecture summary + Mermaid diagram, workflow, security, AWS read-only integration, deterministic savings, AI boundaries, local setup, env config, test commands, Docker deployment, known limitations, and screenshots/demo URL placeholders.
- **`/ARCHITECTURE.md`** — Includes all 4 required Mermaid diagrams matching real code:
  - A. High-level architecture (React → Nginx → FastAPI → PostgreSQL / AWS / LLM)
  - B. AWS STS `AssumeRole` + `ExternalId` authentication sequence
  - C. Scan lifecycle & drift comparison pipeline
  - D. AI evidence boundary, redaction & sanitization guardrails
- **`/DATABASE_DESIGN.md`** — Documents all 10 SQLAlchemy tables (`users`, `detection_rules`, `scans`, `findings`, `finding_evidence`, `scan_finding_snapshots`, `cost_snapshots`, `pricing_records`, `remediation_plans`, `analysis_history`), ER diagram, constraints, indexes, and Alembic migrations (`0001_initial_schema.py`, `0002_scan_finding_snapshots.py`).
- **`/API_DOCUMENTATION.md`** — Catalogs every actual FastAPI route, rate limit (`20/min` login, `10/min` aws verify, `15/min` AI), cookie/Bearer auth, CSRF origin protection, security headers, health/readiness endpoints, and error envelope.
- **`/ENGINEERING_DECISIONS.md`** — Seven concise ADRs capturing key design trade-offs (deterministic math vs. AI, read-only STS, `null` telemetry, CUR snapshot omission, `HttpOnly` cookies, decoupled `FinSightApi`, and deferred MFA/multi-tenancy).

---

## 2. Files Created & Modified

**Created:**
- `src/components/shared/DemoWalkthroughCard.tsx`
- `src/api/mock.test.ts`
- `ARCHITECTURE.md`
- `DATABASE_DESIGN.md`
- `API_DOCUMENTATION.md`
- `ENGINEERING_DECISIONS.md`
- `PHASE_5C3_PORTFOLIO_READINESS_REPORT.md`

**Modified:**
- `src/api/client.ts`
- `src/api/mock.ts`
- `src/pages/OverviewPage.tsx`
- `src/pages/SettingsPage.tsx`
- `src/pages/AuthPages.tsx`
- `src/pages/PlaceholderPages.tsx`
- `README.md`

---

## 3. Demo Dataset Coverage Summary

| Dimension | Coverage |
| :--- | :--- |
| **Accounts** | 3 (`acc-prod-01`, `acc-stg-02`, `acc-data-03`) |
| **Total Findings** | 25 (`20` prod, `3` staging, `2` data) |
| **Detection Rules (all 6)** | `ec2_idle` (7), `ebs_unattached` (6), `snapshot_old` (4), `rds_idle` (3), `eip_unassociated` (3), `ec2_stopped_with_volumes` (2) |
| **Severities (all 4)** | `critical` (7), `high` (8), `medium` (6), `low` (4) |
| **Regions (3)** | `us-east-1` (15), `us-west-2` (7), `eu-west-1` (3) |
| **Statuses (all 4)** | `open` (21), `resolved` (2), `accepted` (1), `ignored` (1) |
| **Historical Scans** | 7 (`6` completed with immutable snapshots + `1` simulated failed scan) |
| **Null Telemetry Integrity** | All non-compute rules emit `null` CPU / network / IOPS; trailing Cost Explorer day (`12-26`) emits `null`; Glacier emits confirmed `$0.00` |
| **Snapshot Disclaimers** | All 4 `snapshot_old` findings carry explicit `"Demo dataset only"` full-volume sizing caveats |

---

## 4. Verification & Test Results

| Check | Command / Tool | Result |
| :--- | :--- | :--- |
| **Frontend Unit & Demo Consistency Tests** | `npx --yes tsx --test src/lib/savings.test.ts src/api/http.test.ts src/api/mock.test.ts` | **22/22 passed** |
| **TypeScript Check** | `lint_applet` (`tsc --noEmit`) | **0 errors** |
| **Production Build** | `compile_applet` | **Build succeeded** |
| **Backend Lint** | `/tmp/fs_venv/bin/ruff check backend` | **All checks passed** |
| **Backend Type Check** | `/tmp/fs_venv/bin/mypy --config-file /dev/null --ignore-missing-imports backend/app backend/main.py` | **0 issues in 55 files** |
| **Backend Test Suite + Coverage** | `PYTHONPATH=backend /tmp/fs_venv/bin/pytest -q --cov=backend/app backend/tests` | **56 passed, 89% coverage** (1 upstream Starlette deprecation warning) |
| **Browser QA Round 1 (`1440×900` Light/Dark + `390×844`)** | `playwright-cli` across `/docs`, `/login`, `/app/overview`, `/app/findings/fnd-1007`, `/app/findings/fnd-1004`, `/app/scans`, `/app/costs`, `/app/remediation`, `/app/settings` | **All assertions passed**, `0` console errors, `0` page errors, `0` failed requests, `0` horizontal overflow |
| **Visual Critique & Round 2 Polish** | Tightened `DemoWalkthroughCard` desktop action row alignment and pinned mobile `×` close button top-right; re-verified `r2-overview-light.png` & `r2-overview-mobile.png` | **Passed** (`1440===1440`, `390===390`, clean above-the-fold KPI/chart density) |

---

## 5. Recruiter Readiness Assessment (Honest Entry-Level SWE Perspective)

### Strengths
- **Product polish & restraint:** Clean, cohesive Light/Dark Precision Control Room UI that looks like real enterprise B2B software instead of a generic template.
- **Serious engineering fundamentals:** Clear API adapter separation (`mock.ts` vs `http.ts`), decimal financial math, `null`-vs-`0` truthfulness, `HttpOnly` cookie auth with CSRF checks, rate limiting, security headers, 10-table SQLAlchemy schema with Alembic migrations, and CI workflows.
- **Strong judgment & honesty:** Refuses to fake live AWS connections, refuses to fabricate snapshot savings without CUR attribution, keeps AI strictly bounded behind redaction/sanitization, and transparently labels MFA as not implemented.
- **Strong automated test discipline:** Both frontend (`node:test`) and backend (`pytest` + 89% coverage, `ruff`, `mypy`) verify core invariants cleanly.
- **Effortless evaluation:** A recruiter can land, click **Explore Demo Workstation**, walk all 6 core scenarios via the **Interactive Portfolio Walkthrough**, switch themes/ranges, and click **Reset Demo** without installing PostgreSQL or touching AWS.

### Areas to Improve Before Production / Senior Interviews
- **Live AWS sandbox proof:** Until FinSight runs end-to-end against a real non-production AWS account with captured sanitized results, the strongest engineering claim remains "ready for sandbox pilot" rather than "battle-tested on live AWS."
- **Hosted live deployment:** Add a live demo URL and real deployed backend health check once hosted.
- **MFA & auth lifecycle:** Password reset, signup flow against PostgreSQL, refresh/revocation strategy, and TOTP/WebAuthn MFA are still unimplemented.
- **Background scan worker:** Long-running multi-region scans should eventually move from in-process FastAPI handling to a dedicated queue/worker (e.g., Celery/SQS/Redis worker) for production reliability.
- **CUR & Savings Plans / RI coverage:** Needed for accurate incremental snapshot pricing and non-On-Demand net savings.

---

## 6. Known Limitations & Remaining Tasks Before Deployment

1. **Provision a non-production AWS sandbox IAM read-only role** (using `AWS_ONBOARDING_GUIDE.md` and `src/lib/iamPolicy.ts`), set `AWS_ROLE_ARN` + `AWS_EXTERNAL_ID`, and execute `POST /api/aws/verify` followed by a real read-only scan.
2. **Provision hosted PostgreSQL 16** and run `alembic upgrade head` against it with strong `JWT_SECRET`, `COOKIE_SECURE=true`, and exact `CORS_ORIGINS`.
3. **Add deployed portfolio demo URL** into `README.md` Section 16 (and refresh screenshots if deploying custom branding/data).
4. **Harden production operations** before multi-user rollout: MFA, signup/password reset, background scan worker, structured log shipping/alerting, and AWS CUR integration.
