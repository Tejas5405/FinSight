# FinSight — API Documentation

This reference matches the actual FastAPI route definitions in `backend/main.py` and `backend/app/api/routes/`. All interactive endpoints (except `/health`, `/health/ready`, and `POST /api/auth/login`) require an authenticated session via either the `HttpOnly` session cookie or an `Authorization: Bearer <token>` header.

- **Base URL (local dev):** `http://localhost:8000`
- **Base URL (Docker Compose / Nginx proxy):** `http://localhost:3000` (proxies `/api/*`)
- **OpenAPI interactive docs (FastAPI dev):** `http://localhost:8000/docs`

---

## Security & Error Conventions

### Authentication & CSRF
- `POST /api/auth/login` sets an `HttpOnly`, `SameSite=lax` cookie (`COOKIE_SECURE=true` in production) and also returns `accessToken` + `user`.
- Cookie-authenticated mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) enforce Origin/Referer validation against `CORS_ORIGINS`; disallowed origins receive `403 FORBIDDEN`.
- Requests carrying an explicit `Authorization: Bearer <token>` header bypass cookie-only CSRF origin checks.

### Standard Security Headers
Every response sets `X-Request-ID`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`. Production mode adds `Strict-Transport-Security`.

### Standard Error Response Envelope
```json
{
  "detail": "Human-readable error description",
  "code": "UNAUTHORIZED | FORBIDDEN | NOT_FOUND | VALIDATION_ERROR | RATE_LIMITED | INTERNAL_ERROR",
  "where": "/api/findings/...",
  "retryable": false
}
```

---

## Health & Readiness

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Liveness check executing `SELECT 1` against PostgreSQL (`200 ok` / `503 degraded`). |
| `GET` | `/health/ready` | Public | Readiness check returning DB status, `awsRoleConfigured`, `aiProviderMode`, and `aiKeyConfigured`. |

---

## Authentication (`/api`)

| Method | Path | Auth | Rate Limit | Response | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | `20/minute` | `200 LoginResponse` | Verifies email/password, sets `HttpOnly` session cookie, returns user profile. |
| `GET` | `/api/auth/config` | Public | — | `200 { google_enabled }` | Reports whether `GOOGLE_CLIENT_ID` is set so the frontend can hide Sign in with Google. |
| `POST` | `/api/auth/google` | Public | `20/minute` | `200 LoginResponse` | Verifies a Google ID token, links or creates the user, and issues the same session cookie as password login. MFA users still receive a challenge. Unset `GOOGLE_CLIENT_ID` returns `503`. |
| `POST` | `/api/auth/password/change` | Required | `10/minute` | `200 LoginResponse` | Changes the password, increments `token_version`, and issues a new session cookie. Google-only users with no password may set one while signed in. |
| `POST` | `/api/auth/logout` | Public | — | `204 No Content` | Clears session cookie. |
| `GET` | `/api/me` | Required | — | `200 AuthUser` | Returns the currently authenticated operator profile, including `hasPassword`. |
| `GET` | `/api/account/export` | Required | — | `200 JSON` | Exports the signed-in user's FinSight records. |
| `POST` | `/api/account/delete` | Required | — | `200 MessageResponse` | Deletes the signed-in account. Password users confirm with their password; Google-only users confirm with `confirmEmail`. |

---

## Overview & AWS Integration (`/api/overview`, `/api/aws`)

| Method | Path | Auth | Rate Limit | Response | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/overview` | Required | — | `200 OverviewSummary` | Returns aggregated KPIs, savings by rule, severity breakdown, top opportunities, and recent scans for `accountId` (optional query param). |
| `GET` | `/api/aws/accounts` | Required | — | `200 AwsAccountSchema[]` | Returns the single server-configured sandbox account target (`name`: `aws-sandbox-role-configured` or `aws-sandbox-unconfigured`; `status`: `sandbox-role`). Does **not** claim `"connected"` from historical scans. |
| `POST` | `/api/aws/verify` | Required | `10/minute` | `200 AwsConnectionVerificationResponse` | Tests server-side `AWS_ROLE_ARN` / `AWS_EXTERNAL_ID`, STS `AssumeRole`, caller identity, and optional read-only EC2/RDS/Pricing/Cost Explorer probes. Does not start a scan. |

---

## Findings (`/api/findings`)

| Method | Path | Auth | Response | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/findings` | Required | `200 Paged[Finding]` | Paginated, filtered findings ledger (supports account, status, severity, rule, service, region, search, sort, page, pageSize). |
| `GET` | `/api/findings/{finding_id}` | Required | `200 Finding` | Full finding detail including `evidence[]`, `utilizationSeries[]` (`null` preserved), deterministic `savings`, and optional AI `explanation`. |
| `PATCH` | `/api/findings/{finding_id}/status` | Required | `200 Finding` | Updates finding review status (`open`, `accepted`, `resolved`, `ignored`) and logs an entry in `analysis_history`. |

---

## Scans (`/api/scans`)

| Method | Path | Auth | Response | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/scans` | Required | `200 Scan[]` | Lists historical scans for the current user / account (newest first). |
| `POST` | `/api/scans` | Required | `202 Accepted` (`Scan`) | Launches a read-only AWS scan with optional `regions[]` selection. Returns scan record immediately for polling. |
| `GET` | `/api/scans/compare` | Required | `200 ScanComparison` | Compares two scans via `scan_finding_snapshots`, returning `newFindings`, `resolvedFindings`, and `unchangedFindings`. |
| `GET` | `/api/scans/{scan_id}` | Required | `200 Scan` | Retrieves a single scan record including progress stage and percent. |

---

## Costs (`/api/costs`)

| Method | Path | Auth | Response | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/costs` | Required | `200 CostSummary` | Account-wide Cost Explorer totals, service breakdown, daily series (missing intervals kept as `null`), previous period totals, and monthly trend for `range` (`7d` \| `30d` \| `90d`). `refresh=true` is capped per user by `COST_REFRESH_PER_MINUTE_CAP` and `COST_REFRESH_DAILY_CAP` and returns `429` when exceeded. |
| `GET` | `/api/costs/changes` | Required | `200 CostChange[]` | Signed period-over-period dollar deltas per AWS service for waterfall visualization. |

---

## Remediation (`/api/remediation`)

| Method | Path | Auth | Response | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/remediation` | Required | `200 RemediationPlan[]` | Lists human-reviewed remediation plans with copyable AWS CLI / Terraform steps, risks, and rollback guidance. |
| `GET` | `/api/remediation/{finding_id}` | Required | `200 RemediationPlan` | Retrieves the remediation plan associated with a specific finding. |
| `PATCH` | `/api/remediation/{finding_id}/review` | Required | `200 RemediationPlan` | Records human review decision (`not_reviewed`, `approved`, `rejected`) with reviewer attribution and timestamp. Never executes AWS commands. |

---

## Detection Rules (`/api/rules`)

| Method | Path | Auth | Response | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/rules` | Required | `200 DetectionRuleConfig[]` | Lists all 6 deterministic detection rules with enabled flag, lookback window, threshold labels, and formula descriptions. |
| `PATCH` | `/api/rules/{rule_id}` | Required | `200 DetectionRuleConfig` | Enables or disables a rule for the authenticated user on subsequent scans. |

---

## Evidence Assistant & Explanations (`/api/ai`)

| Method | Path | Auth | Rate Limit | Response | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/ai/explain` | Required | `15/minute` | `200 FindingExplanation` | Explains a stored finding using redacted structured evidence and sanitized prose (never alters savings numbers). |
| `POST` | `/api/ai/assistant` | Required | `15/minute` plus per-user `AI_PER_MINUTE_CAP` / `AI_DAILY_CAP` | `200 AssistantAnswer` | Answers contextual questions grounded strictly in recorded finding telemetry or Cost Explorer summaries, returning explicit `"Insufficient evidence"` when unsupported. Cap breaches return `429`. |
