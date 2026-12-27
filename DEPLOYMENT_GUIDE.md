# FinSight — Production Deployment Guide

This guide covers reproducible, cost-conscious deployment of FinSight using the existing Docker images, Nginx reverse proxy, PostgreSQL, and FastAPI backend.

---

## 1. Architecture Overview

```
Browser (HTTPS)
   │
   ▼
TLS Ingress / Load Balancer (terminates TLS, forwards X-Forwarded-Proto & X-Forwarded-For)
   │
   ▼
frontend container (Nginx on port 8080, non-root)
   ├── Serves built React 19 SPA (/usr/share/nginx/html)
   ├── Sets nosniff, DENY, Referrer-Policy, Permissions-Policy
   ├── Proxies /api/* and /health to backend:8000 (forwarding X-Request-ID)
   ▼
backend container (FastAPI + Uvicorn on port 8000, non-root UID 1001)
   ├── Runs Alembic migrations before serving traffic
   ├── Connects to PostgreSQL 16 (private network only)
   ├── Assumes read-only AWS IAM role via STS + ExternalId
   └── Calls Gemini server-side only (when AI_PROVIDER=gemini)
```

---

## 2. Required Production Environment Variables

Store secrets in your cloud secret manager (AWS Secrets Manager, SSM Parameter Store, or platform secrets). Never commit `.env` files or pass secrets as Docker build arguments.

### Backend (`backend`)

| Variable | Required in Prod | Notes |
| --- | --- | --- |
| `APP_ENV` | Yes | Must be `production` to activate strict startup validation and HSTS. |
| `DATABASE_URL` | Yes | `postgresql+psycopg://<user>:<password>@<host>:5432/<db>?sslmode=require` (must not use default dev credentials). |
| `JWT_SECRET` | Yes | Cryptographically random, **>= 32 characters**, no placeholder markers. |
| `JWT_EXPIRY` | Optional | Access token & cookie lifetime in minutes (default `60`, range `5–1440`). |
| `CORS_ORIGINS` | Yes | Comma-separated exact HTTPS origins (no `*` wildcard allowed in prod). |
| `COOKIE_SECURE` | Yes | Must be `true` in production. |
| `COOKIE_SAMESITE` | Optional | `lax` (recommended same-site reverse proxy) or `strict`. |
| `AWS_REGION` | Yes | Default AWS region (e.g., `us-east-1`). |
| `AWS_SCAN_REGIONS` | Recommended | Comma-separated target scan regions (e.g., `us-east-1,eu-west-1`). |
| `AWS_ROLE_ARN` | Yes | Valid `arn:aws:iam::<12-digit>:role/<name>`. |
| `AWS_EXTERNAL_ID` | Yes | Random string, >= 8 chars (32+ chars recommended). |
| `AI_PROVIDER` | Yes | `gemini` or `none` (AI explanations gracefully disabled when `none`). |
| `AI_API_KEY` | When `gemini` | Server-side Gemini API key (never prefixed with `VITE_`). |
| `AI_MODEL` | When `gemini` | Default: `gemini-2.5-flash`. |
| `SCAN_STALE_MINUTES` | Optional | Timeout before stale `running` scans are reaped (default `15`). |

### Frontend Build Args (`frontend`)

| Build Arg | Production Value | Notes |
| --- | --- | --- |
| `VITE_USE_MOCK_API` | `false` | Disables local demo fixtures and uses the real FastAPI backend. |
| `VITE_API_BASE_URL` | `""` (empty) | Uses same-origin `/api/*` proxied by Nginx so `HttpOnly` cookies work cleanly without cross-site friction. |

---

## 3. Local Development Stack (Docker Compose)

```bash
cp .env.example .env
# Edit .env with local development settings (AI_PROVIDER=none works without any external API keys)
docker compose up --build -d
docker compose ps
```

Services expose:
- Frontend (Nginx): `http://localhost:3000`
- Backend API: `http://localhost:8000`
- PostgreSQL 16: `localhost:5432` (persisted in named volume `finsight_pgdata`)

To stop without deleting data: `docker compose down`.  
To wipe local PostgreSQL data: `docker compose down -v`.

---

## 4. Database Migrations & Initial User Provisioning

1. **Migrations** run reproducibly via Alembic:
   ```bash
   cd backend
   alembic upgrade head
   ```
   Current migration chain:
   - `0001_initial_schema` — Core tables (`users`, `detection_rules`, `scans`, `findings`, `finding_evidence`, `pricing_cache`, `cost_snapshots`, `remediation_plans`, `analysis_history`).
   - `0002_scan_finding_snapshots` — Historical scan diff snapshots.
   In `docker-compose.yml`, migrations execute automatically before Uvicorn starts. In multi-replica deployments, run `alembic upgrade head` once as a dedicated release/init job before rolling out new application replicas.

2. **Provisioning the first user (Production):**  
   Self-service signup (`POST /api/auth/register`) is not implemented yet. Do **not** run `app/core/seed.py` in production (`dev@finsight.dev` is strictly for development/testing). Instead, create production accounts out-of-band using `UserRepository.create_user(...)` and `hash_password(...)` inside a secured admin job or one-off task connected to the production database.

---

## 5. Production Readiness & Post-Deploy Smoke Checks

1. Confirm liveness:
   ```bash
   curl -fsS https://finsight.yourdomain.com/health
   # Expected: {"status":"ok","service":"finsight-backend","environment":"production","database":"connected"}
   ```
2. Confirm non-secret readiness:
   ```bash
   curl -fsS https://finsight.yourdomain.com/health/ready
   # Expected: awsRoleConfigured=true, aiProviderMode matches expectation, database="connected"
   ```
3. Verify security response headers:
   ```bash
   curl -sI https://finsight.yourdomain.com/health | grep -iE 'strict-transport|x-content-type|x-frame|referrer-policy|permissions-policy|x-request-id'
   ```
4. Verify unauthenticated access is rejected:
   ```bash
   curl -i https://finsight.yourdomain.com/api/findings
   # Expected: HTTP 401 Unauthorized
   ```
5. Verify login cookie attributes in browser DevTools (`HttpOnly`, `Secure`, `SameSite=Lax`).
6. Confirm CORS rejects untrusted origins on credentialed mutations.

---

## 6. Cost-Conscious Hosting Recommendations

- **Single-node MVP / Internal Pilot:** Managed PostgreSQL (small RDS `db.t4g.micro` or equivalent with automated daily backups) + single container service (ECS Fargate 0.25–0.5 vCPU / 512 MB–1 GB or Cloud Run) behind HTTPS termination.
- **Multi-replica Scale-out:** Do **not** scale Uvicorn to multiple replicas using in-process `BackgroundTasks` and in-memory `slowapi` without first adding a durable background queue (e.g., SQS/Celery/Arq) and shared rate-limit storage or edge WAF rate limiting.

---

## 7. Rollback Strategy

1. Roll back container image tags to the previous immutable release digest.
2. Keep Alembic migrations backward-compatible (expand-and-contract) when changing schemas; avoid destructive `alembic downgrade` against production data unless restoring from a verified snapshot.
3. Verify `/health` and `/health/ready` after rollback.
