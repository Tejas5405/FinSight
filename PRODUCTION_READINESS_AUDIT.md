# FinSight — Production Readiness Audit (Phase 4)

**Audit Date:** December 27, 2026  
**Scope:** Full-stack inspection, targeted hardening, AWS/FinOps validation, security review, and deployment readiness for the existing FinSight monorepo.  
**Design & Architecture Preserved:** Phase 1/2 FastAPI + PostgreSQL + React 19 integration and Phase 3 **Precision Control Room** Light & Dark UI remain intact. No frontend redesign or speculative features were introduced.

---

## 1. Repository & Workspace State

| Area | Status | Notes |
| --- | --- | --- |
| Frontend (`src/`) | Verified | React 19, TypeScript, Vite, Tailwind CSS 4, Precision Control Room Light & Dark themes intact. Zero UI changes required. |
| Phase 3 V2 Design Docs | Present | All 6 V2 specs verified at root: `DESIGN_SYSTEM_V2.md`, `COLOR_SYSTEM.md`, `APPLICATION_LAYOUT_SPEC.md`, `COMPONENT_LIBRARY.md`, `DATA_VISUALIZATION_GUIDELINES.md`, `UX_SPEC_V2.md`. |
| Phase 2 Integration Audit | Present | `APPLICATION_INTEGRATION_AUDIT.md` and `AUDIT_REPORT.md` present. |
| Backend (`backend/`) | Hardened & Verified | FastAPI, SQLAlchemy, Alembic (`0001_initial_schema`, `0002_scan_finding_snapshots`), Boto3, deterministic pricing, Gemini guardrails. |
| Containerization | Present & Hardened | Multi-stage `Dockerfile` (frontend + Nginx non-root), `backend/Dockerfile` (Python 3.12-slim non-root UID 1001), `docker-compose.yml` with persistent Postgres volume and healthchecks. |
| CI Workflows | Present | `.github/workflows/frontend-ci.yml`, `backend-ci.yml`, and `security.yml` with minimal `contents: read` permissions. |
| Environment Templates | Present | Root `.env.example` and `backend/.env.example` with non-secret placeholders only. |
| **GitHub Repository Parity** | **Cannot Verify Locally** | Workspace `/app/applet` contains no `.git` directory (`fatal: not a git repository`). Live diffing against `https://github.com/Tejas5405/FinSight` must be performed outside this container. |

---

## 2. End-to-End User Journey Verification

| Step | Status | Reality / Evidence |
| --- | --- | --- |
| 1. Open FinSight public landing page (`/`) | Verified | Renders cleanly at all 5 viewports (`1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`) in Light & Dark modes with zero overflow and zero console errors. |
| 2. Create user account (self-service signup) | **Incomplete (Not Implemented)** | No `POST /api/auth/register` backend route exists. Real-API mode informs users that accounts are provisioned by an administrator (`app/core/seed.py` in dev/test only). Demo mode simulates a local session. |
| 3. Authenticate (Sign in / HttpOnly Cookie / Logout) | Verified | `POST /api/auth/login` sets `HttpOnly`, `Secure`, `SameSite=lax` cookie (`finsight_access_token`). Protected routes enforce JWT validation. Rate limited at `20/minute` per IP. |
| 4. Connect AWS account in-app & test connection | **Incomplete (Server-Side Only)** | No `POST /api/aws/accounts` or connection-test UI workflow exists. AWS integration is configured exclusively server-side via `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, and `AWS_SCAN_REGIONS`. |
| 5. Run read-only AWS scan | Verified (Mock/Stubbed) | Full pipeline (`discovering -> collecting_metrics -> evaluating_rules -> calculating_savings -> completed`) verified via `moto` + `botocore.stub.Stubber`. **No live AWS sandbox available in this environment.** |
| 6. Handle partial region / metric errors | Hardened & Verified | Region failures and per-instance CloudWatch metric failures are isolated without aborting valid regions or falsely resolving open findings in failed regions. |
| 7. Investigate findings & transparent savings math | Verified | Deterministic formulas, pricing source attribution, `unavailable` fallbacks (never fabricated dollars), and `gp3` throughput limitation disclosure verified by unit tests. |
| 8. Cost Explorer trends & comparisons | Verified | Missing calendar dates remain `null` (never `$0.00`); `topResources` remains `[]` without CUR attribution. |
| 9. AI explanations & assistant | Verified | Server-side redaction, strict prompt-injection isolation, and post-generation verification rejecting fabricated `$`, `USD`, `dollars`, and passive-voice execution claims. |
| 10. Human-reviewed remediation queue | Verified | Approve/reject workflow persists reviewer identity, timestamp, and audit history. Zero automatic AWS write actions exist. |
| 11. Export reports (CSV / JSON) | **Not Implemented** | Recommended as a future milestone; not claimed as complete. |

---

## 3. Targeted Phase 4 Code Changes Applied

1. **`backend/app/aws/client.py`** — Added `expires_at` and `is_expired()` on `AssumedSessionContext`, warns when `AWS_EXTERNAL_ID` is omitted outside production, and rejects account ID mismatches between `AWS_ROLE_ARN` and STS `AssumedRoleUser.Arn` (`AWS_ACCOUNT_MISMATCH`).
2. **`backend/app/rules/base.py`** — Added `region_errors`, `metric_errors`, and `successful_regions` to `ScanInventory`.
3. **`backend/app/aws/collector.py`** — Added `AWS_REGION_RE` validation for explicit regions, isolated regional collector failures (failing only when all regions fail), added `(region, resource_id)` deduplication, isolated per-instance EC2/RDS CloudWatch metric errors into `inventory.metric_errors`, and moved `import re` to top-level imports.
4. **`backend/app/services/scan_service.py`** — Scoped stale-finding resolution strictly to `inventory.successful_regions` so failed regions never falsely mark open findings as resolved; records partial region/metric warnings on scan status/history.
5. **`backend/app/ai/sanitizer.py`** — Extended monetary verification regex to cover `USD <amount>`, `<amount> USD`, and `<amount> dollar(s)`, plus passive-voice prohibited execution claims (`"has been deleted"`, `"was terminated"`, etc.).
6. **`backend/app/pricing/calculator.py`** — Disclosed `gp3` provisioned throughput (>125 MB/s) exclusion in `limitations` because `DescribeVolumes` does not report throughput.
7. **`backend/app/core/rate_limit.py`, `backend/app/api/routes/auth.py`, `backend/main.py`, `backend/app/schemas/common.py`** — Extracted shared `limiter` for `20/minute` per-IP login limiting; sanitized `X-Request-ID`; added `Referer` origin fallback for cookie-authenticated CSRF checks; added production `Strict-Transport-Security`; allowed/exposed `X-Request-ID` and `X-Requested-With` in CORS; added non-secret `GET /health/ready`.
8. **`nginx.conf`** — Added `Permissions-Policy` header and forwarded `proxy_set_header X-Request-ID $request_id;`.
9. **`backend/tests/test_phase4_production_readiness.py`** — Added 9 targeted Phase 4 regression tests covering all fixes above.

---

## 4. Verification Results (Actual Commands Executed)

| Suite | Command | Result |
| --- | --- | --- |
| Backend Lint | `/tmp/fs_venv/bin/ruff check backend` | **Pass** (`All checks passed!`) |
| Backend Typecheck | `/tmp/fs_venv/bin/mypy --config-file /dev/null --ignore-missing-imports backend/app backend/main.py` | **Pass** (`Success: no issues found in 54 source files`) |
| Backend Tests + Coverage | `PYTHONPATH=backend /tmp/fs_venv/bin/pytest -v --cov=backend/app --cov-report=term-missing backend/tests` | **Pass** (`48 passed, 1 warning`, **89%** total coverage) |
| Frontend Unit Tests | `npx --yes tsx --test src/lib/savings.test.ts src/api/http.test.ts` | **Pass** (`16 passed, 0 failed`) |
| Frontend Build | `compile_applet` | **Pass** (`Build succeeded`) |
| Frontend Typecheck | `lint_applet` (`tsc --noEmit`) | **Pass** (`Linting completed successfully`) |
| Dependency Audit | `npm audit --audit-level=high` | **Pass** (`found 0 vulnerabilities`) |
| Browser Responsive Sweep | `playwright-cli` across 5 viewports × Light/Dark | **Pass** (10/10 `overflow: false`, `Errors: 0, Warnings: 0`) |

*Note on backend warnings:* One upstream deprecation warning (`anyio.abc.BlockingPortal` inside `starlette/testclient.py`).

---

## 5. Known Architectural Limitations & Remaining Blockers

1. **No Live AWS Sandbox Validation:** All AWS discovery, STS assumption, CloudWatch, Cost Explorer, and Pricing tests ran via `moto` and `botocore.stub.Stubber`. Perform a staging smoke scan against a non-production AWS account before onboarding customer accounts.
2. **In-Process Background Scans & Rate Limiting:** `FastAPI BackgroundTasks` + `reap_stale_running_scans(stale_minutes=15)` and in-memory `slowapi` storage are suitable for single-node MVP deployments only. Multi-worker production deployments should migrate scans to a durable queue (SQS/Celery/Arq) and back rate limiting with shared storage or edge WAF rules.
3. **Single Server-Configured AWS Role:** Multi-tenant customer AWS onboarding (`POST /api/aws/accounts`, encrypted ExternalId per tenant) and self-service registration are not yet implemented.
4. **No `backend/pyproject.toml`:** CI currently invokes `mypy --config-file /dev/null --ignore-missing-imports app main.py`. Adding a formal `backend/pyproject.toml` is a low-risk cleanup for future maintenance.
5. **No Local Git Metadata:** Push/diff parity with `https://github.com/Tejas5405/FinSight` could not be verified from this environment.

---

## 6. Verdict

**Single-node Staging / Internal Production Pilot: READY** (once provisioned with real PostgreSQL, TLS ingress, production secrets, and a verified read-only AWS IAM Role).  
**Multi-tenant Public SaaS: NOT YET READY** (requires self-service auth/RBAC, per-tenant encrypted AWS role onboarding, durable scan worker queue, and live AWS sandbox smoke testing).
