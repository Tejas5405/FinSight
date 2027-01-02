# FinSight deploy guide — $0, **no credit card**

This agent does **not** deploy or create cloud resources. Tejas signs up and wires free tiers only. **Do not add a credit card** to any of these providers (especially Upstash — adding a card converts free DBs toward paid).

Research baseline (Dec 2026 / current free tiers Tejas targets):

| Service | Card required? | Role |
| --- | --- | --- |
| **Vercel Hobby** | No | Frontend + `/api` rewrites |
| **Neon Free** | No | Postgres (pooled) |
| **Upstash Free** | No — **never add a card** | Optional Redis (`REDIS_URL`) |
| **Render Free** web | Usually no; some new accounts see “Add card / authorize $1” | Primary API host |
| **Hugging Face Spaces Docker** | **Verify at create-time** — current Hub docs say Gradio/Docker Spaces need a paid plan (PRO/Team) even on free CPU Basic hardware | Intended API fallback if Render demands a card; skip if HF also demands PRO/card |

**Do not use:** Cloudflare Pages/Workers, Fly.io, Railway, Cloud Run, or any host that requires a card.

## Architecture

| Layer | Provider | Notes |
| --- | --- | --- |
| Frontend | **Vercel Hobby only** | `vercel.json` rewrites → API host |
| API (primary) | **Render Free** Docker | `render.yaml` → `backend/` |
| API (fallback) | **HF Spaces Docker** | Same `backend/Dockerfile`; `app_port: 7860`; can be **private** |
| Postgres | **Neon Free** | Pooled URL + TLS — **not** Render Postgres |
| Redis | **Upstash Free** (optional) | In-memory fallback if unset |
| AWS | Free tier + **$1 Budgets alert** | Read-only IAM; CE cached 24h |

### One container, no paid worker

`backend/Dockerfile` is the only API image. Scans run **inside that same process**:

- Without `REDIS_URL` → FastAPI `BackgroundTasks` in-process
- With Upstash `REDIS_URL` → Redis lists + a **daemon thread in the same uvicorn process** (`start_scan_worker_if_configured`)

Never add a second Render/HF “worker” service.

## Why same-origin Vercel rewrites

Cookie-JWT + CSRF Origin checks need one browser origin:

- Vercel serves the SPA and proxies `/api/*` + `/health*` to Render or HF.
- Cookies stay `SameSite=lax` + `Secure=true`.
- Set rewrite destinations in `vercel.json` to the API base URL after it exists.

## Step-by-step (Tejas)

### 1) Neon Free (no card)

1. Sign up for Neon Free (Postgres 16).
2. Copy the **pooled** connection string (`…-pooler.…neon.tech…`).
3. Prefer `sslmode=require` (the app adds it for `*.neon.tech` if missing).
4. Keep as `DATABASE_URL`.

### 2) Upstash Free (optional — no card, never add one)

1. Create a free Redis DB **without** entering payment details.
2. Copy `rediss://…` → `REDIS_URL`.
3. If omitted, rate limits + scans still work in-memory on the single free API instance.

### 3A) Backend primary — Render Free

1. Push this branch / merge the stack to GitHub.
2. Render → **New → Blueprint** → `render.yaml` (backend only).
3. If Render asks to **add a card / authorize $1**, cancel and use **§3B** instead. Do not add a card.
4. Fill every `sync: false` env (table below). `JWT_SECRET` is `generateValue: true`.
5. Note the URL: `https://<service>.onrender.com`.
6. Start command is `backend/scripts/start.sh` (Neon retry → migrate → uvicorn). Health: `/health`.

### 3B) Backend fallback — Hugging Face Spaces Docker (if Render demands a card)

1. On huggingface.co → **New Space** → SDK **Docker** → visibility **private** if you want the API hidden → hardware **CPU Basic**.
2. If the UI requires **PRO / payment / card**, **stop**. Do not upgrade. Prefer retrying Render or pausing until a no-card path exists.
3. If Docker Space creation succeeds without a card, push a flat Space root (canonical image is still `backend/Dockerfile`):

```bash
rm -rf /tmp/finsight-space && mkdir -p /tmp/finsight-space
cp -a backend/. /tmp/finsight-space/
cp deploy/huggingface/README.md /tmp/finsight-space/README.md
# git init / remote = the Space repo / push
```

4. Space README already sets `sdk: docker` and `app_port: 7860`. The entrypoint binds **7860** when `HF_SPACE_ID` / `SPACE_ID` is present.
5. In Space **Settings → Secrets**, set the same env vars as Render (`DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`, AWS_*, optional `REDIS_URL`, etc.).
6. API URL shape: `https://<user>-<space>.hf.space` — use this in `vercel.json` rewrites.

### 4) Frontend — Vercel Hobby (no card)

1. Edit `vercel.json`: replace `YOUR_API_HOST` with the Render or HF hostname (https, no path).
2. Import the GitHub repo on Vercel Hobby → Vite → `npm run build` → `dist`.
3. Env: `VITE_USE_MOCK_API=false`, `VITE_API_BASE_URL=` (empty).
4. Deploy. **Only open the Vercel URL** in the browser (not the raw API host).

### 5) CORS + trusted hosts (required for first boot)

Set API `CORS_ORIGINS` to the exact Vercel origin, e.g. `https://finsight-frontend-ashy.vercel.app` (no trailing slash, no path).  
**Required.** An empty value crashes startup on purpose: the same allowlist backs cookie-auth CSRF Origin/Referer checks, so relaxing it would turn every login/signup/mutation into HTTP 403. On Render, `sync: false` env vars are **not** filled by blueprint sync — set them in the dashboard, or put an explicit `value:` in `render.yaml` (as this repo does for `CORS_ORIGINS`).

`TRUSTED_HOSTS` may be left empty on Render — the app defaults to Render's injected `RENDER_EXTERNAL_HOSTNAME` (e.g. `finsight-backend-f2rq.onrender.com`). Set it explicitly only for custom domains or multi-host allowlists (comma-separated hostnames, no scheme).

### 6) AWS IAM + $1 Budgets (plan only here)

See [AWS IAM](#aws-read-only-role-plan-only--never-apply-here) and [AWS Budgets $1 alert](#aws-budgets-1-alert).

## Environment variables

| Variable | Where the value comes from |
| --- | --- |
| `APP_ENV` | `production` (Blueprint / Space) |
| `DATABASE_URL` | **Tejas** — Neon pooled URL |
| `REDIS_URL` | **Tejas** — Upstash (optional) |
| `JWT_SECRET` | Render `generateValue` **or** Tejas-generated secret on HF |
| `JWT_EXPIRY` | `60` |
| `CORS_ORIGINS` | **Tejas — required** — exact Vercel Hobby HTTPS origin (e.g. `https://your-app.vercel.app`); also used for CSRF |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAMESITE` | `lax` |
| `TRUSTED_HOSTS` | Optional on Render (defaults to `RENDER_EXTERNAL_HOSTNAME`); set on HF Spaces to `*.hf.space` hostname |
| `TRUSTED_PROXY_HOPS` | Code default `1`. Render Blueprint sets `2` because real browser traffic is browser → Vercel rewrite → Render edge, so `X-Forwarded-For` arrives as `client, vercel-egress`. Counted from the right so a spoofed leftmost value cannot rotate rate-limit keys. Direct-to-Render callers can still pick the key with a spoofed `X-Forwarded-For` when hops is `2`; that tradeoff is accepted for now. |
| `AWS_REGION` / `AWS_SCAN_REGIONS` | literals / Blueprint |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | **Tejas** — AssumeRole caller keys |
| `AWS_ROLE_ARN` / `AWS_EXTERNAL_ID` | **Tejas** after IAM create |
| `AI_PROVIDER` | `none` by default |
| `AI_API_KEY` | **Tejas** only if enabling Gemini |
| `RESEND_API_KEY` | **Tejas** — Resend API key for password-reset mail |
| `EMAIL_FROM` | **Tejas** — verified Resend from address |
| `FRONTEND_URL` | `https://finsight-frontend-ashy.vercel.app` |
| `TOTP_ENCRYPTION_KEY` | Optional Fernet key; otherwise derived from `JWT_SECRET` |
| `GOOGLE_CLIENT_ID` | Optional Google OAuth Web client ID. Leave unset to disable Google sign-in |
| `SENTRY_DSN` | Optional backend error reporting |
| `AI_PER_MINUTE_CAP` / `AI_DAILY_CAP` | Per-user AI caps. Defaults `15` / `50` |
| `COST_REFRESH_PER_MINUTE_CAP` / `COST_REFRESH_DAILY_CAP` | Per-user Cost Explorer refresh caps. Defaults `4` / `12` |
| `VITE_USE_MOCK_API` | Vercel env `false` |
| `VITE_API_BASE_URL` | empty (same-origin `/api` via rewrites) |
| `VITE_GOOGLE_CLIENT_ID` | Same Web client ID as `GOOGLE_CLIENT_ID`. Leave empty to hide the button |
| `VITE_SENTRY_DSN` | Optional frontend error reporting |
| `PORT` | Render injects; Spaces entrypoint forces `7860` |

## Cost Explorer cost safety

CE ≈ **$0.01/request**. FinSight:

- Caches CE payloads in Postgres for **24h** per user/account/range
- `?refresh=true` only after a **6h** cooldown (else returns cache)
- Normal Costs page loads never pass `refresh`
- AWS verify skips CE by default (`includeCostExplorer=false`)
- Test: `backend/tests/test_cost_explorer_cache_budget.py`

Other AWS calls are free describe/list/metric/pricing APIs under the least-privilege role.

## AWS read-only role (plan only — never apply here)

Least-privilege inline policy (not `ReadOnlyAccess`): EC2/RDS describe, CloudWatch metrics, Price List, `ce:GetCostAndUsage`, `sts:GetCallerIdentity`.

### Terraform

```bash
cd infra/aws/terraform
terraform init
terraform plan \
  -var="finsight_aws_account_id=12_DIGIT_FINSIGHT_ACCOUNT" \
  -var="external_id=$(openssl rand -hex 16)"
```

### CloudFormation

```bash
# Save the template below as /tmp/finsight-readonly-role.yaml, then:
aws cloudformation create-change-set \
  --stack-name finsight-readonly-role \
  --change-set-name finsight-readonly-plan \
  --template-body file:///tmp/finsight-readonly-role.yaml \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameters \
    ParameterKey=FinSightAwsAccountId,ParameterValue=12_DIGIT_FINSIGHT_ACCOUNT \
    ParameterKey=ExternalId,ParameterValue=YOUR_EXTERNAL_ID
```

Also create source keys in the FinSight account allowed to `sts:AssumeRole` (Render/HF have no instance role).

### CloudFormation template (plan only)

AWS Describe/Get/Cost Explorer actions do not support resource-level ARNs, so `Resource: "*"` is required. Least privilege is the **action list**, not a write policy.

```yaml
AWSTemplateFormatVersion: "2010-09-09"
Description: >
  FinSight least-privilege read-only cross-account IAM role for AWS discovery,
  Price List, CloudWatch metrics, and cached Cost Explorer reads.
  Create via change set / plan only — do not apply from CI.

Parameters:
  FinSightAwsAccountId:
    Type: String
    AllowedPattern: "^[0-9]{12}$"
    Description: 12-digit AWS account ID that runs the FinSight backend.
  ExternalId:
    Type: String
    MinLength: 8
    NoEcho: true
    Description: ExternalId FinSight must pass to sts:AssumeRole.
  RoleName:
    Type: String
    Default: FinSightReadOnly

Resources:
  FinSightReadOnlyRole:
    Type: AWS::IAM::Role
    Properties:
      RoleName: !Ref RoleName
      Description: Least-privilege read-only role assumed by FinSight for FinOps scanning.
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Sid: AllowFinSightAssumeWithExternalId
            Effect: Allow
            Principal:
              AWS: !Sub "arn:aws:iam::${FinSightAwsAccountId}:root"
            Action: sts:AssumeRole
            Condition:
              StringEquals:
                sts:ExternalId: !Ref ExternalId
      # AWS Describe/Get/CE actions used here do not support resource-level ARNs.
      # Resource "*" is required; the action list is the least-privilege control.
      Policies:
        - PolicyName: FinSightReadOnlyInline
          PolicyDocument:
            Version: "2012-10-17"
            Statement:
              - Sid: StsIdentity
                Effect: Allow
                Action:
                  - sts:GetCallerIdentity
                Resource: "*"
              - Sid: Ec2Discovery
                Effect: Allow
                Action:
                  - ec2:DescribeRegions
                  - ec2:DescribeInstances
                  - ec2:DescribeVolumes
                  - ec2:DescribeAddresses
                  - ec2:DescribeImages
                  - ec2:DescribeSnapshots
                  - ec2:DescribeTags
                Resource: "*"
              - Sid: RdsDiscovery
                Effect: Allow
                Action:
                  - rds:DescribeDBInstances
                  - rds:ListTagsForResource
                Resource: "*"
              - Sid: CloudWatchMetrics
                Effect: Allow
                Action:
                  - cloudwatch:GetMetricStatistics
                  - cloudwatch:GetMetricData
                  - cloudwatch:ListMetrics
                Resource: "*"
              - Sid: PriceList
                Effect: Allow
                Action:
                  - pricing:GetProducts
                  - pricing:DescribeServices
                  - pricing:GetAttributeValues
                Resource: "*"
              - Sid: CostExplorerCachedReads
                Effect: Allow
                Action:
                  - ce:GetCostAndUsage
                Resource: "*"



Outputs:
  AwsRoleArn:
    Value: !GetAtt FinSightReadOnlyRole.Arn
  AwsExternalIdNote:
    Value: Set the same ExternalId parameter value as AWS_EXTERNAL_ID on the Render backend.
```

## AWS Budgets $1 alert

1. Billing → Budgets → Cost budget → **$1.00** / month.
2. Alert at 50% and 100%; email Tejas.
3. Templates: `infra/aws/budgets/` (Tejas runs CLI; not applied here).

## Local production-shaped proof (no cloud)

```bash
# Replace CHANGE_ME in .env.production.compose, or export JWT_SECRET / POSTGRES_PASSWORD
# (and a matching DATABASE_URL) before compose interpolates them.
docker compose --env-file .env.production.compose up --build -d
SMOKE_BASE_URL=http://localhost:53000 SMOKE_ORIGIN=http://localhost:53000 ./scripts/prod-smoke.sh
```

## Post-deploy smoke checklist

- [ ] Signed up for Vercel / Neon / Upstash / Render (or HF) **without** adding a card
- [ ] Vercel URL loads app (no mock banner)
- [ ] `/health` and `/health/ready` via **Vercel origin** return 200
- [ ] Sign up / login sets cookie on Vercel host
- [ ] Findings, Scans, Costs, Remediation, Settings work
- [ ] Reload Costs twice — no extra CE spend
- [ ] Start a scan on the **single** API container; it completes
- [ ] `$1` Budgets alert configured
- [ ] Upstash still shows free plan with **no** payment method

## Free-tier caveats

- Render free sleeps; Neon may suspend — start script retries DB connect.
- HF free CPU Basic also sleeps when idle; private Space hides the API UI but Vercel still proxies.
- If **both** Render and HF demand a card/paid plan, stop — do not add a card; there is no approved paid fallback in this guide.
