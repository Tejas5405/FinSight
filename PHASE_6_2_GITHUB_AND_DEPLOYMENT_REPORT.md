# FinSight Phase 6.2 — GitHub Synchronization and Deployment Preparation Report

**Date:** 2026-12-27  
**Target Repository:** `https://github.com/Tejas5405/FinSight`  
**Primary Deployment Target:** Render (Static Site frontend + Docker Web Service backend) + external managed PostgreSQL  
**Scope:** Incremental deployment preparation only. Existing architecture, Precision Control Room UI, API contracts, security controls, database schema, and financial calculation logic were preserved unchanged.

---

## 1. Current Architecture

| Layer | Location | Build / Start Command | Key Details |
| --- | --- | --- | --- |
| **Frontend SPA** | Repository root (`/src`, `index.html`, `vite.config.ts`) | `npm ci --legacy-peer-deps && npm run build` (outputs `dist/`) | React 19, TypeScript 7, Vite 8, Tailwind CSS 4, Radix UI, React Router 7, Recharts, TanStack Query. `--legacy-peer-deps` handles `openapi-typescript@7.13.0` peer declaration against TypeScript 7. |
| **Backend API** | `/backend` (`main.py`, `app/`) | `uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'` | FastAPI, Python 3.12 (Docker), Pydantic v2, SQLAlchemy 2.0, Alembic, Boto3. Health endpoint: `GET /health`. |
| **Dockerfiles** | `/Dockerfile` (frontend + `nginx.conf`), `/backend/Dockerfile` | Multi-stage non-root runner (`finsight` UID 1001) | Backend binds dynamically to `${PORT:-8000}`, includes `HEALTHCHECK`, and does **not** run Alembic migrations on import. |
| **Database & Migrations** | `/backend/app/core/database.py`, `/backend/alembic/` | `alembic upgrade head` | PostgreSQL (`psycopg` driver). Migrations present: `0001_initial_schema.py`, `0002_scan_finding_snapshots.py`. `normalize_database_url()` converts `postgres://` and `postgresql://` to `postgresql+psycopg://` with Neon-friendly pooling. |
| **Deployment Configs** | `/render.yaml` (primary), `/vercel.json` (optional alternative) | Blueprint sync / Git connect | `/render.yaml` now defines **both** `finsight-frontend` (Static Site) and `finsight-backend` (Docker Web Service). `/vercel.json` remains intact and valid for optional Vercel Hobby frontend hosting. |
| **AWS Integration** | `/backend/app/aws/`, `POST /api/aws/verify` | Server-side STS AssumeRole only | Read-only IAM role + external ID verification. Never executes AWS resource modifications. Live AWS verification has **not** occurred yet. |

---

## 2. GitHub Synchronization Status

- **Direct CLI Git Push:** **Unavailable in this environment.** The workspace (`/app/applet`) contains no `.git` directory and no configured remote (`git status` returned `fatal: not a git repository`). No commits or pushes were made directly from shell.
- **In-App Sync Option:** An inline **GitHub** action button was displayed in chat so you can export/sync directly to `https://github.com/Tejas5405/FinSight` from AI Studio.
- **Safe Manual Sync Procedure (if exporting locally):**
  1. Clone `https://github.com/Tejas5405/FinSight` locally and create a new branch (e.g., `git checkout -b phase-6-2-deploy-prep`).
  2. Export/download this workspace and diff against your branch so no newer remote commits are overwritten.
  3. Confirm no `.env`, `.env.local`, credentials, or `dist/` build artifacts are staged (`git status` and `git diff --staged`).
  4. Commit the verified changes (notably `render.yaml`, `src/api/mode.ts`, `src/api/mode.test.ts`, `src/api/index.ts`, `src/hooks/useAuth.tsx`, `.github/workflows/frontend-ci.yml`, `.env.example`, and this report).
  5. Push the branch, wait for GitHub Actions (`Frontend CI`, backend CI, security workflow) to pass, then merge via pull request into `main`.

---

## 3. Changes Made in Phase 6.2

### A. Explicit Demo vs. Production API Mode Guard (Fixed Silent Fallback)
Previously, `src/api/index.ts` silently defaulted to `mockFinSightApi` whenever both `VITE_USE_MOCK_API` and `VITE_API_BASE_URL` were unset—even in production builds.

- Added `src/api/mode.ts` exporting pure `resolveApiMode({ rawUseMock, rawBaseUrl, isProd })`:
  - `VITE_USE_MOCK_API="true"` → explicit **Demo Mode** (`mockFinSightApi`).
  - `VITE_USE_MOCK_API="false"` → explicit **Live Backend Mode** (`httpFinSightApi`), never falling back to mock even if `VITE_API_BASE_URL` is empty (supports same-origin `/api` proxy).
  - Unrecognized non-empty `VITE_USE_MOCK_API` → fails closed to live mode with a clear configuration error.
  - Unset `VITE_USE_MOCK_API` + non-empty `VITE_API_BASE_URL` → live mode (trailing slashes stripped).
  - Unset `VITE_USE_MOCK_API` + empty `VITE_API_BASE_URL` + `isProd=true` → **never silently falls back to mock data**; returns `isMisconfigured: true` with an actionable error message.
  - Unset `VITE_USE_MOCK_API` + empty `VITE_API_BASE_URL` + `isProd=false` → defaults to demo mode for local dev preview.
- Updated `src/api/index.ts` to use `resolveApiMode()` and export `resolvedApiMode`, `isApiModeMisconfigured`, and `apiModeError`.
- Updated `src/hooks/useAuth.tsx` to surface `apiModeError` immediately (via the existing error screen in `src/App.tsx`) and reject `signIn` submissions rather than sending bogus requests to `/api/me` or silently serving mock data.
- Added `src/api/mode.test.ts` (6 unit tests) and added it to `.github/workflows/frontend-ci.yml`.
- Updated `.env.example` comments to document explicit production mode selection.

### B. Render Blueprint (`render.yaml`)
Updated `/render.yaml` to configure both services without bundling any secrets or expiring free databases:

- **`finsight-frontend` (Render Static Site)**
  - `runtime: static`
  - `buildCommand: npm ci --legacy-peer-deps && npm run build`
  - `staticPublishPath: ./dist`
  - `autoDeploy: false`
  - SPA rewrite: `/*` → `/index.html`
  - Security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - Asset cache header: `/assets/*` → `public, max-age=31536000, immutable`
  - Explicit env vars (`sync: false`): `VITE_USE_MOCK_API`, `VITE_API_BASE_URL`
- **`finsight-backend` (Render Docker Web Service)**
  - `runtime: docker`, `plan: free`, `rootDir: backend`, `dockerfilePath: ./Dockerfile`
  - `healthCheckPath: /health`, `autoDeploy: false`
  - Safe non-secret defaults (`APP_ENV=production`, `JWT_EXPIRY=60`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`, `AWS_REGION=us-east-1`, `AWS_SCAN_REGIONS=us-east-1`, `SCAN_STALE_MINUTES=15`, `AI_PROVIDER=none`, `AI_MODEL=gemini-2.5-flash`)
  - All sensitive/environment-specific values set to `sync: false`

---

## 4. Required Environment Variables (Names Only)

### Frontend (`finsight-frontend` — Build-time Vite variables, public in browser bundle)
| Variable | Purpose | Value Guidance |
| --- | --- | --- |
| `VITE_USE_MOCK_API` | Explicit mode toggle | `"true"` for standalone portfolio demo; `"false"` for live FastAPI backend. Never leave unset in production. |
| `VITE_API_BASE_URL` | FastAPI backend origin | Leave empty (`""`) for demo mode or same-origin `/api/*` rewrite; set to `https://<backend>.onrender.com` for direct cross-origin API calls. |

> Never put secrets, AWS keys, JWT secrets, or Gemini API keys in `VITE_*` variables.

### Backend (`finsight-backend` — Server-side runtime only)
| Variable | Required in `APP_ENV=production` | Notes |
| --- | --- | --- |
| `APP_ENV` | Yes (`production`) | Enables strict startup validation in `validate_startup_config()`. |
| `DATABASE_URL` | Yes | Managed PostgreSQL URL (`postgresql://` or `postgres://` automatically normalized to `postgresql+psycopg://`). Must not use local dev credentials. |
| `JWT_SECRET` | Yes | Cryptographically random secret, >= 32 chars, no placeholder words (`dev-only`, `change_me`, etc.). |
| `JWT_EXPIRY` | No (default `60`) | Access token TTL in minutes (`5`–`1440`). |
| `CORS_ORIGINS` | Yes | Exact frontend origin(s), e.g., `https://<frontend>.onrender.com`. Wildcard `*` is rejected in production. |
| `TRUSTED_HOSTS` | Recommended | Comma-separated allowed backend hostnames, e.g., `<backend>.onrender.com`. |
| `COOKIE_SECURE` | Yes (`true`) | Production startup fails if `false`. |
| `COOKIE_SAMESITE` | Yes | `none` for cross-origin Render Static Site → Web Service cookies; `lax` if using same-origin `/api/*` proxy rewrite. |
| `AWS_REGION` | Yes (default `us-east-1`) | Primary AWS region for STS/pricing calls. |
| `AWS_SCAN_REGIONS` | Optional | Comma-separated scan regions (defaults to `AWS_REGION`). |
| `AWS_ROLE_ARN` | Yes | Valid 12-digit read-only IAM Role ARN (`arn:aws:iam::<account>:role/<name>`). |
| `AWS_EXTERNAL_ID` | Yes | Unique External ID string, >= 8 chars, matching IAM role trust policy. |
| `SCAN_STALE_MINUTES` | No (default `15`) | Stale-scan recovery window (`1`–`120`). |
| `AI_PROVIDER` | No (default `none` in `render.yaml`) | Set to `none` to run deterministically without Gemini, or `gemini` when `AI_API_KEY` is supplied. |
| `AI_API_KEY` | Only if `AI_PROVIDER=gemini` | Server-side Gemini API key. |
| `AI_MODEL` | Only if `AI_PROVIDER=gemini` | Defaults to `gemini-2.5-flash`. |

---

## 5. Database Setup & Migrations

FinSight uses PostgreSQL only—it does **not** fall back to SQLite.

- **Recommended Free Option — Neon PostgreSQL (Free Tier):** Persistent (no 30-day expiry), serverless autosuspend, TLS enabled (`sslmode=require`). Use Neon's **direct** (non-pooler) connection string when running Alembic migrations.
- **Alternative — Render PostgreSQL:** Free Render PostgreSQL databases **expire and are deleted after 30 days**. Use Render PostgreSQL only on a paid plan for long-running portfolio deployments. That is why no `databases:` block is bundled inside `render.yaml`.
- **Safe Migration Command (run manually against the target database before starting/serving live traffic):**
  ```bash
  cd backend
  DATABASE_URL="<direct-postgres-url>" alembic upgrade head
  ```
  Verify revision head:
  ```bash
  DATABASE_URL="<direct-postgres-url>" alembic current
  ```

---

## 6. Render Deployment Instructions

### Option 1 — Portfolio Demo Deployment (Zero Backend Cost / No AWS Sandbox Required Yet)
1. Push/sync this repo to `https://github.com/Tejas5405/FinSight`.
2. In Render Dashboard, create a **Static Site** connected to `Tejas5405/FinSight` (or apply only `finsight-frontend` from `render.yaml`).
3. Set:
   - `VITE_USE_MOCK_API=true`
   - `VITE_API_BASE_URL=` (empty)
4. Deploy. All routes (`/`, `/login`, `/app/*`) rewrite cleanly to `/index.html`, and the UI clearly displays demo-mode disclaimers.

### Option 2 — Full-Stack Live Deployment (Frontend + FastAPI + PostgreSQL + AWS Sandbox)
1. Provision managed PostgreSQL (e.g., Neon Free Tier) and run `alembic upgrade head` using the direct URL.
2. Prepare a dedicated, read-only non-production AWS IAM role (`AWS_ROLE_ARN` + `AWS_EXTERNAL_ID`) per `AWS_ONBOARDING_GUIDE.md`.
3. In Render Dashboard, click **New → Blueprint**, select `Tejas5405/FinSight`, and review `render.yaml`.
4. Fill all `sync: false` environment variables for `finsight-backend`:
   - `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS` (exact `https://<frontend>.onrender.com`), `TRUSTED_HOSTS` (`<backend>.onrender.com`), `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, and optionally `AI_API_KEY` (only if switching `AI_PROVIDER` to `gemini`).
5. Fill `finsight-frontend` variables:
   - `VITE_USE_MOCK_API=false`
   - `VITE_API_BASE_URL=https://<backend>.onrender.com`
6. **Cookie / Same-Origin Note:** Because `*.onrender.com` is on the Public Suffix List, `finsight-frontend.onrender.com` and `finsight-backend.onrender.com` are cross-site.
   - Default in `render.yaml`: `COOKIE_SAMESITE=none` + `COOKIE_SECURE=true` + exact `CORS_ORIGINS`.
   - Alternative for strict third-party-cookie blocking in Safari/Firefox: add a Render Static Site rewrite rule `/api/*` → `https://<backend>.onrender.com/api/*` (placed **above** `/*` → `/index.html`), set `VITE_API_BASE_URL=""`, and set `COOKIE_SAMESITE=lax` on the backend.
7. Verify `GET https://<backend>.onrender.com/health` returns `200 OK`, then test login, `POST /api/aws/verify`, and an initial sandbox scan.

---

## 7. Verification & Test Results (Executed in This Phase 6.2 Session)

| Check | Status | Actual Output / Notes |
| --- | --- | --- |
| Frontend production build (`compile_applet` / `vite build`) | **Passed** | `Build succeeded - the applet is compiled`. |
| TypeScript check (`lint_applet` / `tsc --noEmit`) | **Passed** | 0 errors. |
| Frontend unit & contract tests (`tsx --test src/lib/savings.test.ts src/api/http.test.ts src/api/mock.test.ts src/api/mode.test.ts`) | **Passed** | **28/28 passed, 0 failed** (includes 6 new `mode.test.ts` cases covering explicit demo, explicit live, invalid value, prod unset guard, trailing slash normalization, and dev default). |
| Frontend production dependency audit (`npm audit --audit-level=high --omit=dev`) | **Passed** | `found 0 vulnerabilities`. |
| Built bundle scan (`dist/` for secrets and `localhost:8000`) | **Passed** | `DIST_SCAN_CLEAN`. |
| Repo secret regex grep (excluding `.md`, `dist`, `node_modules`) | **Passed** | Only synthetic redaction/test fixtures found in `backend/tests/test_ai_service.py` and `backend/tests/test_phase5a_sandbox_pilot.py` (no live secrets). |
| `vercel.json` JSON parse | **Passed** | `VERCEL_JSON_OK`. |
| Python syntax check (`python3 -m compileall -q backend/app backend/main.py backend/alembic`) | **Passed** | `PYTHON_SYNTAX_OK` (Python 3.11.2 system interpreter). |
| Backend `ruff`, `mypy`, `pytest --cov` | **Not Executed in Phase 6.2** | Environment reset removed `/tmp/fs_venv`; `pytest`, `ruff`, `mypy`, `fastapi`, `sqlalchemy`, `alembic`, `boto3`, and `pyyaml` are not installed globally in this container. *(Prior Phase 6.1 report recorded `ruff` pass, `mypy` 0 issues across 55 files, `pytest` 57 passed with 89% coverage; backend Python files were **not** modified in Phase 6.2.)* |
| `render.yaml` automated YAML parser check | **Not Executed** | `pyyaml` is not installed in this container; file was reviewed manually line-by-line (84 lines). Verify via Render Blueprint preview or GitHub CI before deploying. |
| Docker image build (`docker build`) | **Not Executed** | `docker` CLI is not installed in this container. Verify locally or via GitHub Actions. |

---

## 8. Known Limitations & Blockers

1. **No direct `.git` repository inside container:** Changes must be synced via AI Studio's GitHub action or manual export before pushing to `https://github.com/Tejas5405/FinSight`.
2. **Backend runtime strictness:** `validate_startup_config()` intentionally rejects `APP_ENV=production` without valid `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, non-dev `DATABASE_URL`, strong `JWT_SECRET`, and explicit `CORS_ORIGINS`. Full backend production deployment cannot start until a real AWS sandbox role and PostgreSQL database exist.
3. **Render Free Tier cold starts:** `finsight-backend` (`plan: free`) spins down after inactivity (~30–60s first-request wake-up). The frontend already surfaces a wake-up hint on timeout/network errors (`src/api/http.ts`).
4. **Cross-origin cookie caveat:** Modern browsers restricting third-party cookies may block `SameSite=None` cookies between separate `*.onrender.com` hostnames; use the same-origin `/api/*` rewrite option or a custom domain (`app.yourdomain.com` + `api.yourdomain.com`) if affected.
5. **No live AWS validation yet:** All AWS verification and collector flows remain unverified against a real AWS sandbox account.
6. **Backend tests & Docker build pending outside container:** Run backend CI / Docker build in GitHub Actions or locally once synced.

---

## 9. Exact Next Steps

1. Sync this workspace to a branch of `https://github.com/Tejas5405/FinSight` using the GitHub button in chat (or safe manual export/diff) and confirm GitHub Actions runs **Frontend CI**, **Backend CI**, and **Docker/Security** checks cleanly.
2. Decide initial deployment track:
   - **Track A (Immediate Portfolio Demo):** Deploy `finsight-frontend` on Render Static Site with `VITE_USE_MOCK_API=true` and `VITE_API_BASE_URL=""`.
   - **Track B (Live Sandbox Backend):** Provision Neon PostgreSQL, run `alembic upgrade head`, create the least-privilege AWS sandbox IAM role (`AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`), then deploy both services from `render.yaml` with `VITE_USE_MOCK_API=false`.
3. Validate the deployed `render.yaml` Blueprint in Render's dashboard preview before clicking **Apply**.
4. After live backend deployment, verify `GET /health`, authenticated login, `POST /api/aws/verify`, and an initial read-only sandbox scan.
