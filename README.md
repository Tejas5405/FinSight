# FinSight — Read-Only AWS Cloud Financial Intelligence Platform

> **See the cost. Understand the cause. Take control.**

FinSight is an AWS-focused, read-only cloud FinOps platform built to help engineering teams investigate cloud waste, audit deterministic savings calculations, track spending changes, review historical scan drift, and approve human-gated remediation plans without granting write access to AWS.

> **Important Disclosure:** Interactive preview runs against a **deterministic simulated AWS dataset** (`VITE_USE_MOCK_API="true"`). FinSight has **not** yet been validated against a live AWS sandbox account because AWS IAM credentials, `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, and a hosted PostgreSQL database are not provisioned in this environment. Potential monthly savings are deterministic **estimates** based on On-Demand list rates (never guaranteed or realized savings).

---

## 1. Project Overview

FinSight pairs a React 19 + TypeScript **Precision Control Room** interface (`Cloud Canvas` light mode / `Abyss Navy` dark mode) with a Python 3.12 + FastAPI + SQLAlchemy 2.0 + PostgreSQL backend. It enforces strict separation between **deterministic Python financial math** and **optional LLM evidence explanations** so AI can explain telemetry without ever fabricating prices or modifying AWS infrastructure.

## 2. Problem Statement

Cloud waste tools often ask teams to trust opaque dollar estimates or grant broad IAM write permissions. FinSight addresses three concrete engineering problems:

1. **Opaque savings claims:** Teams need the exact formula, unit price, pricing source, timestamp, and limitations behind every dollar estimate.
2. **Unsafe automation:** Production teams require read-only analysis with human-reviewed AWS CLI / Terraform plans instead of autonomous resource deletion.
3. **Misleading missing data:** Coercing missing CloudWatch datapoints or pending Cost Explorer days to `0` produces false idle alerts and distorted spend trends.

## 3. Key Features

- **FinOps Overview Workstation:** Spend summary, active waste exposure (explicitly labeled *estimated, not realized*), open/critical finding counts, daily spend trend with `null` gap handling, service breakdown, top opportunities, and recent scan history.
- **Deterministic Findings Ledger:** Filterable, sortable, paginated ledger across all 6 rule categories, severities (`critical`, `high`, `medium`, `low`), regions (`us-east-1`, `us-west-2`, `eu-west-1`), services, and statuses (`open`, `accepted`, `resolved`, `ignored`), plus `localStorage`-persisted custom filter views and URL `?service=` deep linking.
- **Finding Detail & Formula Audit:** Recorded evidence observations, utilization chart (rendering explicit `N/A` states when telemetry is unavailable rather than fake zeros), expandable savings formula, pricing source metadata, and documented limitations.
- **Historical Scan Comparison:** Read-only scan lifecycle tracking (`discovering` → `collecting_metrics` → `evaluating_rules` → `calculating_savings`) and deterministic diffing (`new`, `resolved`, `unchanged`) between completed scans.
- **Cost Explorer & Service Breakdown:** `7d`, `30d`, and `90d` spend views with service deltas, period-over-period comparisons, pending-sync `null` days preserved distinctly from confirmed `$0.00` spend, and clear account-wide attribution notices.
- **Human-Gated Remediation Review:** Copyable AWS CLI and Terraform commands with risks, rollback notes, and `approve` / `reject` / `reset` review controls. FinSight never executes commands.
- **Grounded Evidence Assistant:** Context-aware assistant that summarizes recorded evidence and cites sources, explicitly refusing unsupported questions with `"Insufficient evidence"`.
- **Interactive Portfolio Demo Mode:** Persistent simulated-data banner, dismissible **Guided Demo Walkthrough** on Overview, one-click demo access, and **Reset Demo Dataset** controls in both the walkthrough and Settings.

## 4. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Radix UI, Lucide Icons, React Router, Recharts, TanStack Query |
| **Backend** | Python 3.12+, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, Boto3, SlowAPI |
| **Database** | PostgreSQL 16 (production / Docker Compose), SQLite (isolated pytest test fixtures) |
| **AI Boundary** | Server-side provider abstraction (`gemini` / `none`) with secret redaction and numeric output sanitization |
| **Infrastructure & CI** | Docker (multi-stage non-root images), Nginx (port 8080 reverse proxy), Docker Compose, GitHub Actions (`frontend-ci`, `backend-ci`, `security`) |

## 5. System Architecture Summary

```mermaid
flowchart LR
  UI["React 19 Workstation (src/)"] -->|HttpOnly Cookie + JSON /api/*| API["FastAPI Backend (backend/)"]
  API --> DB[("PostgreSQL 16 (10 tables)")]
  API -->|STS AssumeRole + ExternalId| AWS["AWS Read-Only APIs (EC2, RDS, CW, CE, Pricing)"]
  API -->|Redacted Evidence Only| AI["LLM Provider (Optional)"]
```

See **[ARCHITECTURE.md](./ARCHITECTURE.md)** for full Mermaid diagrams covering high-level topology, AWS STS authentication, scan lifecycle, and AI guardrails.

Additional technical documentation:
- **[DATABASE_DESIGN.md](./DATABASE_DESIGN.md)** — SQLAlchemy schema, ER diagram, constraints, indexes, and Alembic migrations
- **[API_DOCUMENTATION.md](./API_DOCUMENTATION.md)** — Every FastAPI endpoint, auth flow, rate limits, and error envelope
- **[ENGINEERING_DECISIONS.md](./ENGINEERING_DECISIONS.md)** — Architectural Decision Records (ADRs)
- **[AWS_ONBOARDING_GUIDE.md](./AWS_ONBOARDING_GUIDE.md)** — Least-privilege IAM trust policy and read-only policy setup
- **[SECURITY_REVIEW.md](./SECURITY_REVIEW.md)** — Security posture and hardening notes

## 6. How FinSight Works

1. **Authenticate:** Users sign in via `POST /api/auth/login`, receiving an `HttpOnly`, `SameSite=lax` session cookie (or explore standalone demo mode in browser memory).
2. **Verify Role (Optional):** `POST /api/aws/verify` tests server-configured STS `AssumeRole` + `ExternalId`, caller identity, and optional read-only service probes without starting a scan.
3. **Run Read-Only Scan:** `POST /api/scans` executes paginated EC2/EBS/EIP/RDS discovery, pulls 14-day CloudWatch metrics, evaluates enabled detection rules, fetches regional AWS Price List rates (cached in `pricing_records`), and persists findings + `scan_finding_snapshots`.
4. **Investigate & Audit:** Operators inspect findings, formulas, null-safe utilization charts, Cost Explorer deltas, and scan-to-scan drift.
5. **Explain Evidence (Optional):** `POST /api/ai/explain` and `POST /api/ai/assistant` pass redacted structured evidence to the configured LLM and sanitize output so dollar amounts remain untouched.
6. **Review Remediation:** Operators review CLI/Terraform steps, risks, and rollback guidance, recording approval decisions before running changes externally via standard CI/CD.

## 7. Security Architecture

- **Read-Only AWS Delegation:** Server-side STS `AssumeRole` + `ExternalId` issuing short-lived temporary credentials. No IAM access keys stored in PostgreSQL or accepted from browser requests.
- **Session & CSRF Controls:** `HttpOnly`, `SameSite=lax` JWT cookie auth (`COOKIE_SECURE=true` recommended in production), plus Origin/Referer CSRF validation on cookie-authenticated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).
- **Security Headers & Request IDs:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, production `Strict-Transport-Security`, and validated `X-Request-ID` propagation.
- **Rate Limiting (SlowAPI):** `20/minute` on `/api/auth/login`, `10/minute` on `/api/aws/verify`, and `15/minute` on `/api/ai/explain` and `/api/ai/assistant`.
- **Single-Factor Auth Disclosure:** MFA is **not implemented** in the current MVP and is honestly surfaced as `NOT ENFORCED` in Settings.

## 8. AWS Read-Only Integration

FinSight uses a single canonical least-privilege read-only IAM policy (mirrored in `src/lib/iamPolicy.ts` and `AWS_ONBOARDING_GUIDE.md`) covering EC2/EBS/EIP/RDS describe calls, CloudWatch read metrics, AWS Price List queries, Cost Explorer reads, and `sts:GetCallerIdentity`. Zero write/delete/modify IAM actions are requested.

## 9. Deterministic Savings Engine

All dollar figures come from documented regional unit rates using a 730-hour month (`src/lib/savings.ts` and `backend/app/pricing/`):

| Rule ID | Scope | Deterministic Trigger | Pricing Basis |
| :--- | :--- | :--- | :--- |
| `ec2_idle` | EC2 Instances | 14d CPU P95 & network below threshold | `(current_hr - target_hr) × 730` |
| `rds_idle` | RDS Instances | 14d CPU & connections below threshold | `(current_hr - target_hr) × 730` (Multi-AZ rate applied once) |
| `ebs_unattached` | EBS Volumes | `state = available` past lookback window | `(size_gb × storage_rate) + extra_iops_cost` |
| `ec2_stopped_with_volumes` | Stopped EC2 | Stopped past threshold with attached EBS | Compute `$0.00/mo` + attached EBS monthly storage |
| `snapshot_old` | EBS Snapshots | Age > lookback without AMI link | `unavailable` (`$0.00/mo`) in live mode without CUR incremental attribution *(demo uses illustrative full-volume sizing with explicit disclaimer)* |
| `eip_unassociated` | Elastic IPs | Missing `AssociationId` | `$0.005/hr × 730 = $3.65/mo` |

## 10. AI Boundaries

- AI **explains recorded evidence**; it **never** calculates savings, invents missing metrics, or overrides deterministic formulas.
- Sensitive identifiers (credentials, ARNs, account IDs) are redacted before LLM invocation in `backend/app/ai/`.
- Output sanitization verifies AI prose does not substitute conflicting savings figures.
- In demo mode, the Evidence Assistant returns deterministic evidence-grounded responses locally and replies `"Insufficient evidence"` for out-of-scope prompts.

## 11. Local Setup

### Option A — Frontend Portfolio Demo Mode (Fastest)
```bash
npm install
npm run dev
```
Open `http://localhost:3000`, click **Sign in** → **Explore Demo Workstation**. No PostgreSQL or AWS account is required.

### Option B — Full Stack (FastAPI + PostgreSQL + React)
```bash
# 1. Backend
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Configure DATABASE_URL, JWT_SECRET, CORS_ORIGINS, and optional AWS_*/AI_* variables
alembic upgrade head
uvicorn main:app --reload --port 8000

# 2. Frontend (repo root)
VITE_USE_MOCK_API=false VITE_API_BASE_URL=http://localhost:8000 npm run dev
```

## 12. Environment Configuration

Copy `.env.example` (frontend) and `backend/.env.example` (backend) to local `.env` files. Never commit real secrets.

| File | Key Variables | Purpose |
| :--- | :--- | :--- |
| `.env.example` | `VITE_USE_MOCK_API`, `VITE_API_BASE_URL` | Toggle standalone demo mode (`true`) vs FastAPI backend (`false`) |
| `backend/.env.example` | `APP_ENV`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRY` | Runtime mode, PostgreSQL DSN, JWT signing config |
| `backend/.env.example` | `CORS_ORIGINS`, `COOKIE_SECURE`, `COOKIE_SAMESITE` | Cross-origin & cookie security posture |
| `backend/.env.example` | `AWS_REGION`, `AWS_SCAN_REGIONS`, `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, `SCAN_STALE_MINUTES` | Server-side STS read-only role settings |
| `backend/.env.example` | `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` | Optional LLM provider (`gemini` or `none`) |

## 13. Testing Commands

```bash
# Frontend type check, unit/demo-consistency tests, and production build
npm run lint
npx --yes tsx --test src/lib/savings.test.ts src/api/http.test.ts src/api/mock.test.ts
npm run build

# Backend static checks, types, and pytest suite with coverage
cd backend
ruff check .
mypy --config-file /dev/null --ignore-missing-imports app main.py
pytest -v --cov=app --cov-report=term-missing tests
```

## 14. Docker Deployment

```bash
docker compose up --build
```
- **Frontend (non-root Nginx):** `http://localhost:3000` (serves SPA on container port `8080`, proxies `/api/*`)
- **Backend (non-root FastAPI):** `http://localhost:8000` (runs `alembic upgrade head` on startup, exposes `/health` and `/health/ready`)
- **PostgreSQL 16:** Persistent named volume `finsight_pgdata`

## 15. Known Limitations (Honest Scope)

- **No Live AWS Validation Yet:** All live AWS paths are verified via unit tests, Moto/Botocore Stubber tests, and a dry-run verifier; real sandbox testing requires provisioning an IAM read-only role and credentials.
- **No Hosted Database Provisioned in Preview:** Preview runs in browser demo mode (`src/api/mock.ts`).
- **Single-Account MVP:** One server-configured IAM Role (`AWS_ROLE_ARN` + `AWS_EXTERNAL_ID`) rather than multi-tenant customer onboarding UI.
- **Snapshot Sizing Attribution:** `ec2:DescribeSnapshots` does not expose unique incremental block sizes. Live evaluations omit dollar estimates (`unavailable`) without CUR data.
- **On-Demand List Rates Only:** Savings Plans / Reserved Instance coverage discounts are not automatically subtracted from Price List estimates.
- **Single-Factor Auth:** MFA is not implemented in the MVP.
- **No Autonomous Execution:** Remediation outputs require human review and external execution.

## 16. Screenshots & Demo Link

- **Live Demo URL:** `[Add deployed portfolio URL here]`
- **Repository URL:** `https://github.com/Tejas5405/FinSight`
- **Overview Capture:**

![FinSight Overview Workstation](src/assets/images/overview_screenshot.png)

- **Findings & Formula Audit Capture:**

![FinSight Findings Ledger and Formula Audit](src/assets/images/findings_screenshot.png)

> *Note: Screenshots show the FinSight Precision Control Room running against its deterministic demo dataset.*
