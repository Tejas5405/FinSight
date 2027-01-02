# FinSight — Security Review (Phase 4)

**Review Scope:** Authentication & session cookies, CSRF, CORS, security headers, rate limiting, secret handling, SQL/ORM parameterization, XSS, AWS IAM boundary, AI prompt/output guardrails, dependency audit, and container posture.

---

## 1. Threat Model & Trust Boundaries

| Untrusted Boundary | Entry Point | Primary Protection |
| --- | --- | --- |
| Public Internet / Browser | React SPA (`/`), `/api/*` | HTTPS termination, Nginx + FastAPI security headers, strict CORS allowlist, per-IP rate limiting. |
| Authentication & Sessions | `POST /api/auth/login`, `/api/auth/logout`, `/api/me` | Bcrypt password verification (72-byte bound), HS256 JWT in `HttpOnly`, `Secure`, `SameSite=lax` cookie, login rate limit (`20/minute`). |
| State-Changing Cookie Requests | `POST`/`PUT`/`PATCH`/`DELETE /api/*` | Origin validation + `Referer` fallback check against `CORS_ORIGINS`; Bearer token clients exempted from ambient-cookie CSRF check. |
| Multi-User Data Queries | `/api/findings`, `/api/scans`, `/api/costs`, `/api/remediation`, `/api/rules` | Every SQLAlchemy query scopes strictly by `user_id == current_user.id` using bound parameters. |
| AWS Read-Only Boundary | STS `AssumeRole`, EC2/RDS/CloudWatch/CE/Pricing | Short-lived in-memory credentials (900s), `ExternalId` required in prod, assumed account ID mismatch rejected, zero write API calls. |
| Untrusted Cloud Metadata -> AI | Resource names & AWS tags sent to Gemini | Server-side redaction (`redactor.py`), XML tag delimiter wrapping, injection marker screening, post-generation check rejecting fabricated monetary claims and execution claims. |

---

## 2. Phase 4 Security Findings & Remediations

| Finding | Severity | File(s) | Status | Resolution |
| --- | --- | --- | --- | --- |
| STS assumed account ID was not verified against configured `AWS_ROLE_ARN` | Medium | `backend/app/aws/client.py` | **Fixed** | Extracts 12-digit account ID from `AssumedRoleUser.Arn` and raises `AwsAssumptionError` (`AWS_ACCOUNT_MISMATCH`) if it differs from the configured role ARN. |
| Explicit AWS region inputs lacked format validation | Low | `backend/app/aws/collector.py` | **Fixed** | Validates explicit regions with `AWS_REGION_RE` and rejects malformed values with `AWS_INVALID_REGION`. |
| AI output verifier only matched `$`-prefixed numbers and missed passive-voice mutation claims | Medium | `backend/app/ai/sanitizer.py` | **Fixed** | Extended `DOLLAR_AMOUNT_RE` to cover `USD <amt>`, `<amt> USD`, and `<amt> dollar(s)`, and added passive-voice claims (`"has been deleted"`, `"was terminated"`, `"has been modified"`, etc.). |
| Untrusted `X-Request-ID` header echoed verbatim into response headers and logs | Low | `backend/main.py` | **Fixed** | Validates incoming IDs against `^[A-Za-z0-9._-]{1,64}$`; replaces invalid values with generated hex IDs. |
| CSRF middleware did not inspect `Referer` when `Origin` header was omitted | Medium | `backend/main.py` | **Fixed** | Added `Referer` scheme+host fallback validation against `CORS_ORIGINS` on cookie-authenticated mutations. |
| Missing production HSTS header and Nginx `Permissions-Policy` | Low | `backend/main.py`, `nginx.conf` | **Fixed** | Sets `Strict-Transport-Security: max-age=31536000; includeSubDomains` when `APP_ENV=production`; added `Permissions-Policy` in `nginx.conf` and forwarded `X-Request-ID`. |
| Login endpoint shared only the global `120/minute` rate limit | Medium | `backend/app/core/rate_limit.py`, `backend/app/api/routes/auth.py` | **Fixed** | Applied tighter `20/minute` per-IP limit to `POST /api/auth/login`. |

---

## 3. Verified Baseline Safeguards

- **Frontend Secret Hygiene:** Grep across `src/` confirmed zero API keys, zero `dangerouslySetInnerHTML`/`innerHTML`/`eval` sinks, and zero JWTs stored in `localStorage`/`sessionStorage`. (`localStorage` stores only theme preference and non-sensitive UI settings; `sessionStorage` stores only a mock demo user profile in mock mode.)
- **Dependencies:** `npm audit --audit-level=high` reported **0 vulnerabilities**. Backend container runs as non-root `finsight` (UID 1001).
- **Readiness Endpoint Safety:** `GET /health/ready` returns only booleans (`awsRoleConfigured`, `aiKeyConfigured`) and mode strings (`aiProviderMode`, `database`), never ARNs, External IDs, database URIs, or API keys.
- **Error Sanitization:** Raw AWS `ClientError` messages are wrapped by `classify_client_error` so internal details are not leaked to API callers.

---

## 4. Residual Risks & External Action Items

1. **In-Memory Rate Limiter:** `slowapi` uses process memory; multi-worker deployments must add shared backing storage (or edge WAF rate limiting).
2. **Backend Dependency Scanning:** Run Trivy and `pip-audit` (configured in `.github/workflows/security.yml`) in GitHub Actions against built Docker images before release.
3. **Production Secret Rotation:** Rotate `JWT_SECRET`, `AWS_EXTERNAL_ID`, database password, and `AI_API_KEY` through your secret manager on a documented schedule.
4. **Account Provisioning & RBAC:** Self-service signup and multi-tenant role scoping are not yet implemented. Production user accounts must be provisioned by an administrator.
5. **No Automated AWS Infrastructure Mutation:** FinSight remains strictly read-only; all remediation steps require human review and external execution.
