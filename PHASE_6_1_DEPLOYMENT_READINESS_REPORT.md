# FinSight — Phase 6.1 Low-Cost Deployment Readiness Report

**Date:** 2026-12-27  
**Target Hosting:** Vercel Hobby (Frontend) + Render Free Web Service (Backend, optional for live mode) + Neon Free PostgreSQL (Managed DB, optional for live mode)  
**Deployment Status:** **NOT deployed** (audit & preparation milestone only; zero paid services provisioned)  
**Live AWS Verification Status:** **NOT performed** (no AWS credentials, `AWS_ROLE_ARN`, or `AWS_EXTERNAL_ID` exist in this environment)

---

## 1. Repository Synchronization Status

**Status: UNVERIFIED — Manual GitHub sync required before deploying from GitHub.**

- Executing `git status`, `git remote -v`, and `git log` inside this workspace returned `fatal: not a git repository (or any of the parent directories): .git`.
- Because no `.git` history or remote exists here, **this workspace cannot confirm whether Phases 5C.1, 5C.2, 5C.3, or 6.1 have been pushed to `https://github.com/Tejas5405/FinSight`.**
- Do **not** deploy directly from GitHub until you sync/push the latest workspace files (never overwriting this workspace with older GitHub commits).

### Files that MUST be pushed to GitHub
- Latest `src/` (including Phase 5C.2/5C.3 modules such as `src/lib/iamPolicy.ts`, `src/components/shared/DemoWalkthroughCard.tsx`, `src/api/mock.test.ts`).
- Latest `backend/` (including Phase 6.1 `database.py` URL normalization, `alembic/env.py`, `config.py` `TRUSTED_HOSTS`, `main.py`, `Dockerfile`, and `backend/.env.example`).
- Deployment configs: `vercel.json`, `render.yaml`, `.github/workflows/frontend-ci.yml`.
- Documentation: `README.md`, `ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `API_DOCUMENTATION.md`, `ENGINEERING_DECISIONS.md`, `PHASE_5C3_PORTFOLIO_READINESS_REPORT.md`, `PHASE_6_1_DEPLOYMENT_READINESS_REPORT.md`.

### Files excluded / never commit
- `.env`, `.env.local`, `backend/.env`, `*.db`, `*.sqlite*`, `node_modules/`, `dist/`, `.playwright-cli/`, `coverage/`, `.coverage`, `coverage.xml`, `trivy-*.sarif`, `__pycache__/`, `.venv/`.
- Verified only `.env.example` and `backend/.env.example` exist in the workspace (zero real `.env` files found).
- Verified `.gitignore` covers `.env*` (with `!.env.example`), `dist/`, `node_modules/`, Python caches, SQLite files, and Playwright artifacts.

---

## 2. Frontend Deployment Readiness (Vercel Hobby)

**Status: READY for Portfolio Demo Mode; READY for FastAPI mode once backend URL is configured.**

| Check | Result | Notes |
| :--- | :--- | :--- |
| **Build system** | Ready | `package.json` uses Vite 8 (`vite build` → `dist/`), React 19, TypeScript. |
| **Dependency install** | Note | Uses `--legacy-peer-deps` (`openapi-typescript@7.13.0` declares `typescript@^5.x` while repo uses `typescript@7.x`); encoded in `vercel.json`, `Dockerfile`, and `frontend-ci.yml`. |
| **SPA fallback routing** | Fixed | Added `/vercel.json` rewriting `/((?!assets/|src/assets/).*)` → `/index.html` so refreshing deep React Router routes (`/login`, `/docs`, `/app/overview`, `/app/findings/fnd-1002`) never returns 404. |
| **Static asset paths** | Verified | `vite.config.ts` copies `src/assets` → `dist/src/assets`, and `vercel.json` explicitly excludes both `/assets/` and `/src/assets/` from SPA rewrites. |
| **API base URL** | Ready | `src/api/http.ts` resolves `VITE_API_BASE_URL` (no hardcoded `localhost:8000` anywhere in `src/` or `dist/`). |
| **Secrets in `VITE_*` / bundle** | Verified clean | Only `VITE_USE_MOCK_API` and `VITE_API_BASE_URL` are read client-side. Scanning `dist/` returned zero secret patterns or local backend URLs. |
| **Backend asleep / unavailable UX** | Improved | `src/App.tsx` renders `"Unable to reach FinSight API"` with **Retry Connection**; `src/api/http.ts` timeout & network error recovery messages now explain free-tier wake-up delays (30–60s). |
| **Security headers** | Configured | `vercel.json` adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and immutable caching for `/assets/*`. |

### Optional Same-Origin API Proxy (Recommended for Live Backend Mode)
Because Vercel (`*.vercel.app`) and Render (`*.onrender.com`) are different domains, browsers may restrict cross-site cookies even with `SameSite=None; Secure`. Once your Render URL is live, you can optionally prepend this rewrite rule to `vercel.json` (before the SPA catch-all) and set `VITE_API_BASE_URL=""` + `COOKIE_SAMESITE=lax`:
```json
{ "source": "/api/(.*)", "destination": "https://<your-render-service>.onrender.com/api/$1" }
```

---

## 3. Backend Deployment Readiness (Render Free Web Service)

**Status: READY in configuration — blocked from `APP_ENV=production` boot until AWS Role ARN/ExternalId and PostgreSQL `DATABASE_URL` are provided.**

| Check | Result | Notes |
| :--- | :--- | :--- |
| **Container runtime** | Ready | `backend/Dockerfile` uses multi-stage `python:3.12-slim` and runs as non-root user `finsight` (UID 1001). |
| **Dynamic `$PORT` binding** | Fixed | Updated `backend/Dockerfile` `CMD` and `HEALTHCHECK` to bind `${PORT:-8000}` (Render injects `PORT`). |
| **Reverse proxy headers** | Fixed | Added `--proxy-headers --forwarded-allow-ips='*'` so SlowAPI rate limits and logging see real client metadata behind Render's TLS proxy. |
| **Render Blueprint** | Added | Created `/render.yaml` (`plan: free`, `rootDir: backend`, `dockerfilePath: ./Dockerfile`, `healthCheckPath: /health`, `autoDeploy: false`, zero hardcoded secrets). |
| **Health & readiness** | Ready | `GET /health` checks `SELECT 1` (`200` / `503`); `GET /health/ready` reports DB status, `awsRoleConfigured`, `aiProviderMode`, and `aiKeyConfigured`. |
| **Migrations policy** | Safe | FastAPI does **not** run Alembic migrations on app import or server boot. Run `alembic upgrade head` explicitly as a release step. |
| **Stateless storage** | Ready | No reliance on local writable files or SQLite in production. |
| **Startup config blocker** | **Blocker for live boot** | `backend/app/core/config.py` intentionally rejects `APP_ENV=production` when `AWS_ROLE_ARN` or `AWS_EXTERNAL_ID` is unset. Do not weaken this guard silently; deploy Vercel in **Demo Mode** (`VITE_USE_MOCK_API=true`) until a non-production AWS read-only IAM role is created. |

---

## 4. PostgreSQL Compatibility (Neon Free Tier)

**Status: READY (with automated `psycopg` v3 URL normalization).**

- **URL Normalization (Fixed):** Neon and Render emit `postgresql://...` or `postgres://...`, whereas SQLAlchemy 2.0 defaults that scheme to `psycopg2` (not installed — repo pins `psycopg[binary]==3.2.3`). Added `normalize_database_url()` in `backend/app/core/database.py` and wired it into both runtime engine creation and `backend/alembic/env.py`, preserving SSL query parameters such as `?sslmode=require`.
- **`postgres://` Validation (Fixed):** Updated `Settings.validate_startup_config()` in `backend/app/core/config.py` to accept both `postgresql` and `postgres://` while continuing to reject SQLite and default dev credentials in production.
- **Connection Pooling:** Configured low-resource pooling (`pool_pre_ping=True`, `pool_size=5`, `max_overflow=5`, `pool_recycle=300`, `pool_timeout=30`) for Neon scale-to-zero and Render free-tier memory limits.
- **Alembic Migrations:** Uses `pool.NullPool` (recommended for Neon). Use Neon's **direct (non-pooler)** connection string when running `alembic upgrade head` to avoid transaction-pooler DDL issues.
- **No Silent SQLite Fallback:** `APP_ENV=production` raises `ValueError` if `DATABASE_URL` does not target PostgreSQL.
- **Backup / Export:** Use `pg_dump --format=custom --no-owner "$DATABASE_URL" > finsight_backup.dump` before schema migrations and `pg_restore` (or Neon's free branching/PITR snapshot) for recovery.

---

## 5. Security Review

| Area | Posture |
| :--- | :--- |
| **JWT secret handling** | Production enforces `>= 32` characters and rejects placeholder markers (`dev-only`, `change_me`, `placeholder`, `example`). |
| **Cookie security** | `HttpOnly` cookie set on login; production enforces `COOKIE_SECURE=true`. Use `COOKIE_SAMESITE=none` for cross-domain Vercel→Render, or `lax` when proxied same-origin via Vercel rewrites. |
| **CSRF protection** | `backend/main.py` validates `Origin` / `Referer` against `CORS_ORIGINS` on cookie-authenticated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`). |
| **CORS restrictions** | Production rejects wildcard `*`; `CORS_ORIGINS` must list explicit HTTPS origin(s). |
| **Trusted hosts** | Added optional `TrustedHostMiddleware` gated by `TRUSTED_HOSTS` env var so production can restrict allowed `Host` headers without breaking tests or local checks. |
| **Debug / error leakage** | Unhandled exceptions return generic `INTERNAL_ERROR` JSON without stack traces; production enables `Strict-Transport-Security`. |
| **AI keys & AWS creds** | Server-side env vars only; never passed into `VITE_*`. Log formatter redacts sensitive keys, `AKIA`/`ASIA` access keys, and ARN account IDs (`backend/app/core/logging.py`). |
| **Rate limiting** | SlowAPI enforces `120/min` default, `20/min` login, `10/min` AWS verify, `15/min` AI endpoints. Note: in-memory per-process limiter (sufficient for single free-tier Render instance). |
| **Secret scan** | Grep over `src/`, `backend/`, and `.github/` found **zero** real credentials (only synthetic test strings inside `backend/tests/`). |
| **Dependency audit** | `npm audit --audit-level=high --omit=dev` returned **0 vulnerabilities**. *(Python `pip-audit` runs in `.github/workflows/security.yml` on GitHub Actions; not installed locally.)* |
| **Demo mode safety** | Clearly labeled simulated banner, walkthrough, and account names (`status: 'mock-dataset'`). Synthetic account IDs (`482910443912`, `910384712044`, `330192847510`) and illustrative demo login carry zero real permissions or backend privileges. |

---

## 6. Required Environment Variables

### Frontend (Vercel Hobby)
| Variable | Demo Mode Value | Live Mode Value |
| :--- | :--- | :--- |
| `VITE_USE_MOCK_API` | `true` | `false` |
| `VITE_API_BASE_URL` | *(empty)* | `https://<your-render-service>.onrender.com` *(or empty if using Vercel `/api` rewrite)* |

### Backend (Render Free Web Service — all secrets via Dashboard, never committed)
| Variable | Required in `production` | Notes |
| :--- | :--- | :--- |
| `APP_ENV` | Yes | `production` |
| `DATABASE_URL` | Yes | Neon PostgreSQL URL (`?sslmode=require`) |
| `JWT_SECRET` | Yes | Random `>= 32`-char secret (`python -c "import secrets; print(secrets.token_urlsafe(48))"`) |
| `JWT_EXPIRY` | No (default `60`) | Minutes (`5`–`1440`) |
| `CORS_ORIGINS` | Yes | Exact HTTPS Vercel origin, e.g. `https://<app>.vercel.app` (no wildcard) |
| `TRUSTED_HOSTS` | Recommended | e.g. `<service>.onrender.com` |
| `COOKIE_SECURE` | Yes | `true` |
| `COOKIE_SAMESITE` | Yes | `none` (cross-origin) or `lax` (same-origin Vercel rewrite) |
| `AWS_REGION` | No (default `us-east-1`) | Primary AWS region |
| `AWS_SCAN_REGIONS` | No | Comma-separated regions |
| `AWS_ROLE_ARN` | **Yes** | Least-privilege read-only IAM Role ARN (`arn:aws:iam::<12-digit>:role/...`) |
| `AWS_EXTERNAL_ID` | **Yes** | Random secret `>= 8` chars matching IAM trust policy |
| `AI_PROVIDER` | No (default `gemini`) | Set `none` for zero-cost / no LLM key |
| `AI_API_KEY` | Only if `AI_PROVIDER=gemini` | Server-side Gemini API key |
| `AI_MODEL` | Only if `AI_PROVIDER=gemini` | `gemini-2.5-flash` |

---

## 7. Files Created or Modified

**Created:**
- `vercel.json`
- `render.yaml`
- `PHASE_6_1_DEPLOYMENT_READINESS_REPORT.md`

**Modified:**
- `backend/app/core/database.py` (URL normalization + low-resource PostgreSQL pool)
- `backend/alembic/env.py` (uses normalized URL)
- `backend/app/core/config.py` (accept `postgres://` scheme + optional `TRUSTED_HOSTS`)
- `backend/main.py` (mount `TrustedHostMiddleware` when `TRUSTED_HOSTS` is set)
- `backend/Dockerfile` (`${PORT:-8000}` binding, proxy headers, dynamic `HEALTHCHECK`)
- `backend/.env.example` (added `TRUSTED_HOSTS=`)
- `backend/tests/test_config_and_foundation.py` (unit tests for URL normalization & `TRUSTED_HOSTS`)
- `src/api/http.ts` (free-tier backend wake-up hint in timeout/network recovery messages)
- `.github/workflows/frontend-ci.yml` (added `src/api/mock.test.ts` to CI test command)

---

## 8. Tests Actually Executed

| Check | Result |
| :--- | :--- |
| `npx --yes tsx --test src/lib/savings.test.ts src/api/http.test.ts src/api/mock.test.ts` | **22/22 passed** |
| `lint_applet` (`tsc --noEmit`) | **0 errors** |
| `compile_applet` (`vite build`) | **Build succeeded** (`dist/index.html`, `dist/assets/`, `dist/src/assets/images/`) |
| `vercel.json` JSON validation | **Valid JSON** |
| `dist/` secret & `localhost:8000` scan | **Clean (`CLEAN_DIST_BUNDLE`)** |
| `npm audit --audit-level=high --omit=dev` | **0 vulnerabilities** |
| `/tmp/fs_venv/bin/ruff check backend` | **All checks passed** |
| `/tmp/fs_venv/bin/mypy --config-file /dev/null --ignore-missing-imports backend/app backend/main.py` | **0 issues in 55 source files** |
| `PYTHONPATH=backend /tmp/fs_venv/bin/pytest -q --cov=backend/app backend/tests` | **57 passed, 89% coverage** (1 upstream Starlette deprecation warning) |
| **Docker build (`docker build`)** | **NOT executed** — `docker` binary is not installed in this container |
| **Live hosted deployment smoke test** | **NOT executed** — no deployment exists yet |

---

## 9. Hosting Limitations (Free / Lowest-Cost Tiers)

- **Render Free Web Service:** Spins down after ~15 minutes of inactivity; cold-start wake-up takes ~30–60 seconds. Free tier does not guarantee `preDeployCommand` execution on all accounts, so run `alembic upgrade head` manually when deploying schema changes. Single-instance in-memory SlowAPI rate limiter resets on restart/redeploy.
- **Neon Free PostgreSQL:** Compute auto-suspends when idle (~5 min); first query after sleep adds ~1–3s latency (mitigated by `pool_pre_ping=True`). Storage and compute hours are capped on the free tier.
- **Vercel Hobby:** Non-commercial / personal portfolio use only; static edge hosting with generous bandwidth and zero cold starts.

---

## 10. Exact Manual Setup Steps

### Path A — Recommended First Public Portfolio Launch (Demo Mode on Vercel, $0/mo)
1. Push the latest workspace files (excluding `.env*`, `node_modules/`, `dist/`) to `https://github.com/Tejas5405/FinSight`.
2. In Vercel, import `Tejas5405/FinSight` (`Framework: Vite`, auto-reads `vercel.json`).
3. Set environment variable: `VITE_USE_MOCK_API=true` (leave `VITE_API_BASE_URL` empty).
4. Deploy and smoke-test `/`, `/docs`, `/login` → **Explore Demo Workstation**, refreshing deep routes (`/app/findings/fnd-1002`), and **Reset Demo**.
5. Paste the live Vercel URL into `README.md` Section 16.

### Path B — Full-Stack Live Backend Launch (After Provisioning AWS Sandbox Role)
1. Create a **Neon** free PostgreSQL database; copy both the **direct** (migration) and runtime SSL connection strings (`?sslmode=require`).
2. Locally (or in a one-off shell) run migrations against the direct URL:
   ```bash
   DATABASE_URL="<neon-direct-url>" alembic -c backend/alembic.ini upgrade head
   ```
3. In **Render**, create a Blueprint or Web Service from `render.yaml` (`rootDir: backend`, `plan: free`) and enter all `sync: false` env vars (`DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`, `TRUSTED_HOSTS`, `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, and optional `AI_API_KEY`).
4. Verify `GET https://<render-service>.onrender.com/health` returns `{"status":"ok","database":"connected"}`.
5. Update Vercel env vars: `VITE_USE_MOCK_API=false` and `VITE_API_BASE_URL=https://<render-service>.onrender.com` (or configure the optional `/api/*` rewrite in `vercel.json` with empty `VITE_API_BASE_URL` and `COOKIE_SAMESITE=lax`), then redeploy Vercel.
6. Run `POST /api/aws/verify` from Settings after signing in to confirm read-only STS connectivity before running a scan.

---

## 11. Rollback and Recovery Procedure

- **Vercel Frontend:** Instant 1-click rollback to any prior deployment in *Vercel Dashboard → Deployments → Instant Rollback*.
- **Render Backend:** Roll back to previous Docker image / commit in *Render Dashboard → Events → Rollback*.
- **Neon Database:** Restore via Neon branching / point-in-time recovery, or `pg_restore` from your pre-migration `finsight_backup.dump`. If reverting a migration, run `alembic downgrade -1` only after backing up.
- **Emergency Fail-Safe:** Toggle Vercel `VITE_USE_MOCK_API=true` and redeploy to keep the public portfolio demo online even if backend or AWS sandbox is unavailable.

---

## 12. Estimated Recurring Hosting Costs

| Service | Tier | Estimated Monthly Cost |
| :--- | :--- | :--- |
| **Vercel** (Frontend SPA) | Hobby | **$0 / month** |
| **Render** (FastAPI Docker API — optional for live mode) | Free Web Service | **$0 / month** *(sleeps after idle)* |
| **Neon** (Managed PostgreSQL 16 — optional for live mode) | Free Tier | **$0 / month** *(auto-suspends when idle)* |
| **AI Provider** | `AI_PROVIDER=none` | **$0 / month** *(optional Gemini usage billed separately if enabled)* |
| **AWS Cost Explorer API** *(only if live scans run)* | Optional live AWS | ~$0.01 per request *(keep scans manual/infrequent)* |
| **Total (Demo Portfolio Launch)** | — | **$0 / month** |

---

## Deployment Checklist & Blockers

### Blockers Before Public **Live-Backend** Deployment
- [ ] **GitHub Sync Unverified:** Push this workspace to `https://github.com/Tejas5405/FinSight` before connecting Vercel/Render.
- [ ] **AWS Sandbox Role Missing:** Provision `AWS_ROLE_ARN` + `AWS_EXTERNAL_ID` (production backend intentionally refuses to start without them).
- [ ] **Managed PostgreSQL Missing:** Create a Neon database and run `alembic upgrade head` against it.
- [ ] **Docker Build Unverified Locally:** Confirm `docker build -f backend/Dockerfile ./backend` passes in GitHub Actions (`security.yml`) or local Docker before first Render deploy.

### Ready-Now Checklist (Demo Portfolio Launch — $0/mo)
- [x] `vercel.json` SPA fallback + security headers valid
- [x] Zero secrets or `localhost:8000` URLs in `dist/`
- [x] Frontend tests (22/22), TypeScript (`0` errors), Vite build (`succeeded`), `npm audit` (`0` vulns)
- [x] Backend tests (57 passed, 89% coverage), Ruff (`passed`), Mypy (`0` issues)
- [x] `render.yaml`, dynamic `$PORT`, Neon URL normalization, `TRUSTED_HOSTS` ready for future live launch
- [x] Demo mode clearly labeled with synthetic IDs, honest disclaimers, walkthrough, and reset controls
