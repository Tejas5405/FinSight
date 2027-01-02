# FinSight deploy guide

One-click path uses the Render Blueprint in `render.yaml`. This agent does **not** deploy or create cloud resources — Tejas syncs the Blueprint and applies AWS IAM separately.

## Why same-origin (not split domains)

FinSight auth is an **HttpOnly cookie JWT** with CSRF Origin/Referer checks.

- The **frontend Docker service** (Nginx) serves the SPA and proxies `/api` + `/health*` to the backend on Render’s private network.
- The browser only talks to the frontend origin, so cookies use `SameSite=lax` + `Secure=true` (Render HTTPS).
- Split static-site + API domains would need `SameSite=none`, credentialed CORS, and a more fragile CSRF allowlist. That path is intentionally not used here.

## One-click Render deploy

1. Push this branch (or merge the stack) to GitHub.
2. In Render: **New → Blueprint** → select the FinSight repo → confirm `render.yaml`.
3. When prompted (`sync: false`), enter:
   - `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` — IAM user (or keys) in the FinSight AWS account that is allowed to call `sts:AssumeRole` on the read-only role below (Render has no instance role)
   - `AWS_ROLE_ARN` — from the IAM plan below
   - `AWS_EXTERNAL_ID` — same ExternalId used in the IAM trust policy
   - `AI_API_KEY` — leave blank while `AI_PROVIDER=none`, or set when enabling Gemini
4. Let Render create free Postgres 16, free Key Value (Redis), backend, and frontend.
5. Open the **frontend** URL (not the backend URL) for the app.
6. Confirm Blueprint sync shows `JWT_SECRET` generated and `DATABASE_URL` / `REDIS_URL` wired.

Migrations run on backend container start (`alembic upgrade head` in `backend/Dockerfile`). Paid plans may also set `preDeployCommand: alembic upgrade head`.

## Environment variables

| Variable | Where the value comes from |
| --- | --- |
| `APP_ENV` | Blueprint `value: production` |
| `DATABASE_URL` | `fromDatabase` → `finsight-db.connectionString` (Render normalizes to `postgresql+psycopg://` in app code) |
| `REDIS_URL` | `fromService` → `finsight-redis` Key Value `connectionString` |
| `JWT_SECRET` | `generateValue: true` (Render-minted secret) |
| `JWT_EXPIRY` | Blueprint literal `60` |
| `CORS_ORIGINS` | `fromService` → frontend `RENDER_EXTERNAL_URL` (CSRF allowlist + CORS) |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAMESITE` | `lax` (same-origin proxy) |
| `AWS_REGION` / `AWS_SCAN_REGIONS` | Blueprint literals |
| `AWS_ACCESS_KEY_ID` | **Tejas enters** (`sync: false`) — source credentials for STS AssumeRole |
| `AWS_SECRET_ACCESS_KEY` | **Tejas enters** (`sync: false`) |
| `AWS_ROLE_ARN` | **Tejas enters** (`sync: false`) after IAM create |
| `AWS_EXTERNAL_ID` | **Tejas enters** (`sync: false`) — must match IAM trust policy |
| `AI_PROVIDER` | `none` by default |
| `AI_API_KEY` | **Tejas enters** when enabling Gemini (`sync: false`) |
| `AI_MODEL` | Blueprint literal |
| `VITE_USE_MOCK_API` | `false` (Docker build-arg via Render env) |
| `VITE_API_BASE_URL` | empty string → same-origin `/api` |
| `BACKEND_UPSTREAM` | `fromService` → backend `hostport` for Nginx `proxy_pass` |

## AWS read-only role (plan only — never apply here)

Tejas creates a role in the **customer/account to scan**, trusted by the **account that runs FinSight** (or a dedicated scanner principal), with an ExternalId.

### Terraform

```bash
cd infra/aws/terraform
terraform init
terraform plan \
  -var="finsight_aws_account_id=12_DIGIT_FINSIGHT_ACCOUNT" \
  -var="external_id=$(openssl rand -hex 16)"
# Review plan. Apply only when Tejas is ready: terraform apply ...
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
# Review the change set in the console, then execute when ready.
```

MVP attaches AWS managed `ReadOnlyAccess`. FinSight only calls read APIs (EC2/RDS/CloudWatch/CE/STS).

## Local production-shaped proof (no Render spend)

```bash
docker compose --env-file .env.production.compose up --build -d
SMOKE_BASE_URL=http://localhost:53000 SMOKE_ORIGIN=http://localhost:53000 ./scripts/prod-smoke.sh
docker compose --env-file .env.production.compose down
```

`.env.production.compose` remaps host ports (`53000` frontend, `58000` backend, `55432` Postgres, `56379` Redis) so the smoke can run beside local Redis/Postgres without collisions.

If Docker bridge TCP between containers is blocked in your environment (as on this agent VM), the production compose file routes DB/Redis/Nginx upstream through `host.docker.internal` and those published ports. Render’s private network does not need that workaround.

`scripts/prod-smoke.sh` hits `/health/ready`, signup/login through the Nginx proxy, and every SPA route + major API against the real backend.

## Post-deploy smoke checklist

- [ ] Frontend URL loads Landing without mock-mode banner
- [ ] `GET /health` and `GET /health/ready` via frontend origin return 200
- [ ] Sign up → cookie set → `/app/overview` loads
- [ ] Log out / log in works
- [ ] Findings, Scans, Costs, Remediation, Settings pages load (live API)
- [ ] Settings persist after reload
- [ ] `POST /api/aws/verify` succeeds with the real role + ExternalId
- [ ] Start a scan; job completes with Redis worker (check Render logs)
- [ ] Optional: set `AI_PROVIDER=gemini` + `AI_API_KEY` and ask Assistant once

## Free-tier notes

- Render **free Postgres** expires; upgrade or migrate before expiry.
- Free web services sleep when idle — first request after sleep can be slow.
- Free Key Value has no persistence guarantee across eviction; durable enough for rate limits and in-flight scan jobs on a single instance.
