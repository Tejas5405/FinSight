# FinSight — Read-Only AWS Cloud Cost Optimization Platform

FinSight is an AWS-first, read-only cloud FinOps platform that discovers underutilized AWS resources, evaluates deterministic waste rules against 14-day CloudWatch utilization telemetry, computes unit-priced savings estimates from the AWS Price List API, tracks AWS Cost Explorer spend trends, explains findings via a grounded LLM with strict numeric guardrails, and generates human-reviewed AWS CLI & Terraform remediation plans.

> **Safety & Financial Disclaimer:** FinSight operates strictly in **read-only** AWS mode via STS `AssumeRole` + `ExternalId` and never executes cloud infrastructure modifications. Potential monthly savings are deterministic **estimates** based on On-Demand list rates (not guaranteed or realized savings). AI never calculates prices or modifies dollar figures.

---

## Product Preview

![FinSight Overview Workstation](src/assets/images/overview_screenshot.png)

![FinSight Findings Ledger and Formula Audit](src/assets/images/findings_screenshot.png)

---

## Architecture Overview

```text
finsight/
  src/                     # React 19 + TypeScript + Vite + Tailwind CSS v4 frontend (repo root)
  public/                  # Static frontend assets
  Dockerfile               # Multi-stage non-root Nginx frontend image (serves SPA + proxies /api)
  nginx.conf               # Unprivileged port 8080 Nginx SPA & reverse proxy config
  docker-compose.yml       # PostgreSQL 16 + FastAPI backend + Nginx frontend orchestration
  backend/                 # Python 3.12 + FastAPI + SQLAlchemy + Alembic + Boto3 backend
    app/
      api/routes/          # Auth, scans, findings, overview, costs, remediation, rules, AI routes
      aws/                 # STS AssumeRole session factory + paginated EC2/EBS/EIP/RDS/CW collectors
      rules/               # Deterministic waste evaluation rules
      pricing/             # AWS Price List API client, PostgreSQL TTL cache, independent calculators
      ai/                  # Provider-independent LLM abstraction, secret redactor, output sanitizer
      remediation/         # Sanitized AWS CLI & Terraform remediation templates
      models/ & schemas/   # SQLAlchemy ORM models & Contract V2 Pydantic schemas
    alembic/               # PostgreSQL database migrations
    tests/                 # Pytest + Moto + Botocore Stubber unit & integration suite
    Dockerfile             # Multi-stage non-root Python 3.12 backend image
  .github/workflows/
    frontend-ci.yml        # TypeScript check, node:test unit & HTTP client tests, Vite build
    backend-ci.yml         # Ruff, Mypy, pytest unit & integration suite, coverage report
    security.yml           # npm audit, pip-audit, Trivy FS + container scans, Gitleaks secret scan
```

### Core Engineering Principles
1. **Strict Separation of Responsibility:** Deterministic Python pricing and rule modules compute every finding and dollar figure. The AI layer (`backend/app/ai/`) receives redacted telemetry and cannot overwrite numeric estimates (`backend/app/ai/sanitizer.py`).
2. **Read-Only AWS Posture:** All AWS calls assume a server-configured read-only IAM Role via STS `AssumeRole` + `ExternalId` (`backend/app/aws/client.py`). AWS access keys are never stored in PostgreSQL or accepted from browser requests.
3. **Truthful Missing Data:** Missing CloudWatch datapoints remain `null` (never coerced to `0`), missing Cost Explorer calendar intervals remain `null` gaps, unpriceable resources return `priceSource = "unavailable"` with `$0.00/mo`, and aged EBS snapshots (`snapshot_old`) never fabricate estimates from `VolumeSize * $0.05` without Cost & Usage Report (CUR) incremental attribution.
4. **Cookie-Based Session Auth:** Production authentication uses `HttpOnly`, `SameSite=lax` cookies (`POST /api/auth/login`, `GET /api/me`, `POST /api/auth/logout`) without persisting JWTs in `localStorage`.

---

## Deterministic Rules & Pricing Methodology

| Rule ID | Resource Scope | Deterministic Signal | Pricing Basis |
| :--- | :--- | :--- | :--- |
| `ebs_unattached` | EBS Volumes | `state = available` beyond lookback threshold | `(size_gb * storage_rate) + (extra_iops * iops_rate)` (3,000 gp3 baseline IOPS free) |
| `eip_unassociated` | Elastic IPs | `AssociationId` missing | `hourly_idle_eip_rate * 730 hrs/mo` |
| `ec2_idle` | Running EC2 Instances | 14d CloudWatch CPU P95 & network < threshold (with >= 70% datapoint coverage) | `(current_hr - smaller_family_hr) * 730` |
| `ec2_stopped_with_volumes` | Stopped EC2 Instances | Stopped beyond threshold with attached EBS | Compute `$0.00/mo` + attached EBS monthly storage |
| `rds_idle` | RDS DB Instances | 14d CloudWatch CPU & `DatabaseConnections` < threshold | `(current_hr - smaller_class_hr) * 730` (Multi-AZ catalog rates applied once, never 2x doubled) |
| `snapshot_old` | EBS Snapshots | Age > lookback and not backing an active AMI | `unavailable` (`$0.00/mo`) unless CUR incremental storage attribution is supplied |

---

## Quick Start

### 1. Local Development (Frontend Demo Mode)
```bash
npm install
npm run dev
```
Open `http://localhost:3000`. By default (`.env.example`), `VITE_USE_MOCK_API="true"` runs the frontend against `src/api/mock.ts` with illustrative AWS sample data and demo sign-in (`Explore Demo Workstation`).

### 2. Local Development (Full Stack: FastAPI + PostgreSQL)
```bash
# Backend setup
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env with PostgreSQL DATABASE_URL, JWT_SECRET, AWS_ROLE_ARN, AWS_EXTERNAL_ID, AI_API_KEY
alembic upgrade head
uvicorn main:app --reload --port 8000

# Frontend connected to FastAPI
VITE_USE_MOCK_API=false VITE_API_BASE_URL=http://localhost:8000 npm run dev
```

### 3. Reproducible Docker Compose Stack
Configure a `.env` file at the repository root (see `.env.example` and `backend/.env.example`) and run:
```bash
docker compose up --build
```
- **Frontend (Nginx non-root):** `http://localhost:3000` (proxies `/api/*` and `/health` to `backend:8000`)
- **Backend (FastAPI non-root):** `http://localhost:8000`
- **PostgreSQL 16:** Persistent named volume `finsight_pgdata`

---

## Verification & Testing Commands

### Frontend
```bash
npm run lint
npx tsx --test src/lib/savings.test.ts src/api/http.test.ts
npm run build
```

### Backend
```bash
cd backend
ruff check .
mypy --config-file /dev/null --ignore-missing-imports app main.py
pytest -v --cov=app --cov-report=term-missing tests
```

---

## Known Limitations (MVP Scope)
- **Single Server-Configured IAM Target:** MVP connects to one server-configured sandbox IAM Role (`AWS_ROLE_ARN` + `AWS_EXTERNAL_ID`) rather than multi-tenant customer role onboarding UI.
- **Snapshot Billing Attribution:** AWS `ec2:DescribeSnapshots` reports full source volume size, not incremental block storage. Without Cost & Usage Report (CUR) integration, `snapshot_old` reports `unavailable` savings rather than guessing.
- **Compute Coverage Discounts:** On-Demand AWS Price List rates do not automatically deduct enterprise Savings Plans or Reserved Instance discounts unless reflected in Cost Explorer period totals.
- **No Cloud Execution Engine:** Remediation steps produce human-reviewed AWS CLI and Terraform commands; operators execute approved changes through standard CI/CD or change management.
