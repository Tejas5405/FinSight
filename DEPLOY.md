# FinSight deploy guide ($0 free-tier)

This agent does **not** deploy or create cloud resources — Tejas wires free tiers and applies AWS IAM separately. Budget target: **$0** (AWS free tier, no credits, no paid Render/Neon/Upstash/Vercel plans).

## Architecture (zero-cost)

| Layer | Free provider | Notes |
| --- | --- | --- |
| Frontend | **Vercel** or **Cloudflare Pages** | SPA + rewrite proxy |
| API | **Render** free Docker web service | Sleeps when idle; cold start OK |
| Postgres | **Neon** free | Use the **pooled** connection string; **not** Render free Postgres (expires) |
| Redis | **Upstash** free (optional) | `REDIS_URL`; app falls back to in-memory if unset |
| AWS | Free-tier account + **$1 Budgets alert** | Read-only IAM; Cost Explorer cached 24h |

## Why same-origin rewrites (not split domains)

FinSight auth is an **HttpOnly cookie JWT** with CSRF Origin/Referer checks.

- The browser only talks to the **frontend origin**.
- `vercel.json` / Cloudflare `_redirects` proxy `/api/*` and `/health*` to the Render backend.
- Cookies stay `SameSite=lax` + `Secure=true` (HTTPS frontend).
- Split `*.vercel.app` + `*.onrender.com` without a proxy would need `SameSite=none` + credentialed CORS — intentionally avoided.

Replace `YOUR_RENDER_BACKEND` in `vercel.json` and `public/_redirects` with the real Render hostname before deploying the frontend.

## Step-by-step (Tejas)

### 1) Neon Postgres (free)

1. Create a Neon project (Postgres 16).
2. Copy the **pooled** connection string (`…-pooler.…neon.tech…`), not the direct one.
3. Prefer including `sslmode=require` (the app also adds it for `*.neon.tech` if missing).
4. Save as `DATABASE_URL` for Render.

### 2) Upstash Redis (optional free)

1. Create an Upstash Redis database.
2. Copy the Redis URL (`rediss://…` TLS is fine).
3. Save as `REDIS_URL`. If omitted, scan queue + SlowAPI use in-memory fallback (OK for a single free Render instance).

### 3) Render backend (free web service)

1. Push this branch (or merge the stack) to GitHub.
2. Render → **New → Blueprint** → select the repo → confirm `render.yaml` (backend only).
3. Enter every `sync: false` value when prompted (table below).
4. After first deploy, note the public hostname: `https://<service>.onrender.com`.
5. Migrations run in `backend/scripts/start.sh` (retry Neon → `alembic upgrade head` → uvicorn). Health check path: `/health` (longer start period for cold starts).

### 4) Frontend (Vercel **or** Cloudflare Pages)

**Vercel**

1. Set rewrite destinations in `vercel.json` to `https://<service>.onrender.com/...`.
2. Import the GitHub repo → Framework Vite → build `npm run build` → output `dist`.
3. Env: `VITE_USE_MOCK_API=false`, `VITE_API_BASE_URL=` (empty → same-origin `/api`).
4. Deploy. Open the Vercel URL (not the Render URL) for the app.

**Cloudflare Pages**

1. Set rewrite targets in `public/_redirects` to the Render hostname.
2. Pages project from GitHub → build `npm run build` → output `dist`.
3. Same Vite env as above.
4. Deploy. Use the Pages URL as the only browser origin.

### 5) Point backend CORS at the frontend

Set Render `CORS_ORIGINS` to the exact frontend HTTPS origin (no trailing slash), e.g. `https://finsight.vercel.app`. That drives CSRF allowlisting for cookie mutations.

### 6) AWS read-only role + Budgets alert (plan only here)

See [AWS IAM](#aws-read-only-role-plan-only--never-apply-here) and [AWS Budgets $1 alert](#aws-budgets-1-alert). Paste `AWS_ROLE_ARN` / `AWS_EXTERNAL_ID` / source keys into Render.

## Environment variables

| Variable | Where the value comes from |
| --- | --- |
| `APP_ENV` | Blueprint `production` |
| `DATABASE_URL` | **Tejas** — Neon **pooled** URL (`sync: false`) |
| `REDIS_URL` | **Tejas** — Upstash URL (`sync: false`, optional) |
| `JWT_SECRET` | Render `generateValue: true` |
| `JWT_EXPIRY` | Blueprint `60` |
| `CORS_ORIGINS` | **Tejas** — frontend HTTPS origin (`sync: false`) |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAMESITE` | `lax` (same-origin rewrite proxy) |
| `TRUSTED_HOSTS` | **Tejas** — Render hostname (`sync: false`) |
| `AWS_REGION` / `AWS_SCAN_REGIONS` | Blueprint literals |
| `AWS_ACCESS_KEY_ID` | **Tejas** (`sync: false`) — IAM user that may `sts:AssumeRole` |
| `AWS_SECRET_ACCESS_KEY` | **Tejas** (`sync: false`) |
| `AWS_ROLE_ARN` | **Tejas** (`sync: false`) after IAM create |
| `AWS_EXTERNAL_ID` | **Tejas** (`sync: false`) — must match trust policy |
| `AI_PROVIDER` | `none` by default |
| `AI_API_KEY` | **Tejas** when enabling Gemini (`sync: false`) |
| `AI_MODEL` | Blueprint literal |
| `VITE_USE_MOCK_API` | Frontend host env `false` |
| `VITE_API_BASE_URL` | empty → same-origin `/api` via rewrites |

## Cost Explorer cost safety

AWS Cost Explorer API charges ~**$0.01 per request**. FinSight:

- Persists CE payloads in Postgres (`cost_snapshots`).
- Serves `/api/costs` and `/api/costs/changes` from cache for **24 hours** per user/account/range.
- Allows `?refresh=true` only after a **6 hour** cooldown (otherwise returns cache).
- Frontend page loads never pass `refresh` (react-query refetch hits the same cached API).
- Connection verify skips CE by default (`includeCostExplorer=false`).
- Automated test: `backend/tests/test_cost_explorer_cache_budget.py` proves five repeated loads after the first fill do **not** call CE again.

All other AWS usage is free describe/list/get-metric/pricing APIs under the least-privilege role below.

## AWS read-only role (plan only — never apply here)

Tejas creates a role in the **account to scan**, trusted by the **account that runs FinSight**, with an ExternalId. Policies are **least privilege** (not `ReadOnlyAccess`): EC2/RDS describe, CloudWatch metrics, Price List, `ce:GetCostAndUsage`, `sts:GetCallerIdentity`.

### Terraform

```bash
cd infra/aws/terraform
terraform init
terraform plan \
  -var="finsight_aws_account_id=12_DIGIT_FINSIGHT_ACCOUNT" \
  -var="external_id=$(openssl rand -hex 16)"
# Review plan. Apply only when Tejas is ready.
```

Outputs: `aws_role_arn`, `aws_external_id` → paste into Render.

### CloudFormation

```bash
aws cloudformation create-change-set \
  --stack-name finsight-readonly-role \
  --change-set-name finsight-readonly-plan \
  --template-body file://infra/aws/cloudformation/finsight-readonly-role.yaml \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameters \
    ParameterKey=FinSightAwsAccountId,ParameterValue=12_DIGIT_FINSIGHT_ACCOUNT \
    ParameterKey=ExternalId,ParameterValue=YOUR_EXTERNAL_ID
# Review the change set, then execute when ready.
```

Also create a source IAM user (or keys) in the FinSight account allowed to `sts:AssumeRole` on that role — Render has no instance role.

## AWS Budgets $1 alert

Create a **cost budget** so accidental CE/API spend pages Tejas before money accumulates:

1. AWS Console → **Billing → Budgets → Create budget**.
2. Budget type: **Cost budget**.
3. Period: monthly. Amount: **`$1.00`**.
4. Scope: all services (or Cost Explorer + this account).
5. Alert threshold: **100% of budgeted amount** (and optionally 50%).
6. Email: Tejas’s address.
7. Confirm. This is a billing alert only — it does not auto-shut off APIs; the app’s CE cache is still required.

CLI sketch (Tejas runs; not applied here):

```bash
aws budgets create-budget \
  --account-id 12_DIGIT_ACCOUNT \
  --budget file://infra/aws/budgets/finsight-one-dollar-budget.json \
  --notifications-with-subscribers file://infra/aws/budgets/finsight-one-dollar-subscribers.json
```

See `infra/aws/budgets/` for template JSON.

## Local production-shaped proof (no cloud spend)

```bash
docker compose --env-file .env.production.compose up --build -d
SMOKE_BASE_URL=http://localhost:53000 SMOKE_ORIGIN=http://localhost:53000 ./scripts/prod-smoke.sh
docker compose --env-file .env.production.compose down
```

Uses local Postgres/Redis/Nginx to prove cookie same-origin + production settings. Docker bridge quirks may require `host.docker.internal` (already in `.env.production.compose`).

## Post-deploy smoke checklist

- [ ] Frontend URL loads Landing without mock-mode banner
- [ ] `GET /health` and `GET /health/ready` **via the frontend origin** return 200
- [ ] Sign up → cookie set on frontend host → `/app/overview` loads
- [ ] Log out / log in works
- [ ] Findings, Scans, Costs, Remediation, Settings load against the real API
- [ ] Reload Costs twice quickly — second load stays fast / no new CE spend in AWS Cost Explorer console
- [ ] Settings persist after reload
- [ ] `POST /api/aws/verify` succeeds (`includeCostExplorer` left false)
- [ ] Start a scan; job completes (Redis if configured, else in-process)
- [ ] AWS Budgets $1 alert email path verified (test notification if offered)
- [ ] Optional: `AI_PROVIDER=gemini` + `AI_API_KEY`

## Free-tier caveats

- Render free web services **sleep**; first request after idle is slow (start script + `/health` tolerate Neon wake).
- Neon free compute can suspend; pooled URL + `sslmode=require` + connect retries handle that.
- Upstash free is enough for rate limits / scan jobs; omitting Redis is OK for a single instance.
- Never enable Render paid Postgres/Redis or upgrade plans if the budget must stay $0.
