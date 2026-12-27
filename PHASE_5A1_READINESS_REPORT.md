# FinSight — Phase 5A.1 Readiness Report

**Date:** December 27, 2026  
**Objective:** Audit and harden the AWS connection verification workflow ahead of the first real non-production AWS sandbox connection.  
**Live AWS Verification Status:** **NOT EXECUTED** (no AWS credentials, IAM Role ARN, External ID, profile, or `~/.aws` directory exist in this workspace).

---

## 1. Files Inspected

- `backend/app/aws/verifier.py`
- `backend/app/api/routes/overview.py`
- `backend/app/schemas/finsight.py`
- `backend/app/core/logging.py`
- `backend/app/core/security.py`
- `backend/tests/test_phase5a_sandbox_pilot.py`
- `AWS_ONBOARDING_GUIDE.md`
- `AWS_CONNECTION_VERIFICATION.md`
- `LIVE_AWS_PILOT_REPORT.md`
- `AWS_SANDBOX_TEST_RESULTS.md`

---

## 2. Security Audit Findings & Fixes

| # | Area | Finding | Severity | Status | Fix Applied |
| --- | --- | --- | --- | --- | --- |
| 1 | Account Identity Verification | `sts:GetCallerIdentity` allowed an empty `Account` string to fall through with `warning` instead of failing closed. | High | **Fixed** | Empty `Account` now fails closed with `status="failed"`, `errorCode="AWS_INVALID_STS_RESPONSE"`. |
| 2 | Production `ExternalId` Policy | `AwsConnectionVerifier` only warned when `AWS_EXTERNAL_ID` was missing or `< 8` chars in `APP_ENV=production`. | High | **Fixed** | Fails closed with `AWS_EXTERNAL_ID_MISSING` / `AWS_EXTERNAL_ID_TOO_SHORT` when `APP_ENV=production` (retains warning outside production). |
| 3 | Request Input Bounds | `AwsVerifyRequest.regions` had no maximum list length bound. | Medium | **Fixed** | Added `Field(default=None, max_length=32)` on `regions`. |
| 4 | Temporary Credentials Check | Checked raw `creds.access_key`/`secret_key`/`token` attributes instead of frozen credentials. | Medium | **Fixed** | Calls `creds.get_frozen_credentials()` when available to verify concrete non-empty temporary credentials. |
| 5 | Empty Region Discovery | `ec2:DescribeRegions` returning an empty `Regions` list treated all requested regions as enabled. | Medium | **Fixed** | Marks requested regions unavailable and sets `region_availability` to `warning` (`degraded`). |
| 6 | Log Redaction Depth | `redact_value` covered snake_case AWS secret keys, not camelCase (`externalId`, `accessKeyId`, `secretAccessKey`, `sessionToken`) or inline `AKIA`/`ASIA` key IDs. | Medium | **Fixed** | Added camelCase credential keys and `AWS_ACCESS_KEY_PATTERN` inline scrubbing to `backend/app/core/logging.py`. |

### Safeguards Already Verified Sound
- **Authentication & Authorization:** `POST /api/aws/verify` enforces `Depends(get_current_user)` (rejects unauthenticated requests with `401`). Because Phase 5A/5A.1 intentionally stays single-role server-configured (no multi-tenant AWS accounts yet), no client-supplied `roleArn` or `externalId` is accepted.
- **Rate Limiting:** `POST /api/aws/verify` is limited to `10/minute` per IP via the shared `limiter`.
- **No Credential Leakage:** Responses mask the 12-digit account ID (`****9012`) and never include `AccessKeyId`, `SecretAccessKey`, `SessionToken`, `AWS_EXTERNAL_ID`, or raw botocore error messages.
- **Network & Error Handling:** `BotoCoreError` / `EndpointConnectionError` map cleanly to `AWS_STS_UNREACHABLE` / `AWS_EC2_UNREACHABLE` without stack traces or secret leakage.
- **Read-Only Posture:** Zero AWS write/delete/modify actions exist in the codebase or IAM policy.

---

## 3. Files Modified

- `backend/app/aws/verifier.py` — Production `ExternalId` enforcement, frozen credential verification, fail-closed empty caller `Account`, and empty `DescribeRegions` handling.
- `backend/app/schemas/finsight.py` — Bounded `AwsVerifyRequest.regions` to `max_length=32`.
- `backend/app/core/logging.py` — Added camelCase AWS secret keys and inline `AKIA`/`ASIA` regex scrubbing to `redact_value`.
- `backend/tests/test_phase5a_sandbox_pilot.py` — Added `test_phase5a1_verifier_hardening_and_redaction` covering all 6 fixes plus `EndpointConnectionError` network failure.
- `AWS_CONNECTION_VERIFICATION.md` — Expanded into a beginner-friendly step-by-step sandbox setup, identity check, CloudTrail confirmation, and revocation guide.
- `PHASE_5A1_READINESS_REPORT.md` — This report.

No frontend files, financial calculations, existing API contracts, or UI styles were altered.

---

## 4. Test Results (Actual Commands Executed)

| Check | Command | Result |
| --- | --- | --- |
| Backend Lint | `/tmp/fs_venv/bin/ruff check backend` | **PASS** (`All checks passed!`) |
| Backend Typecheck | `/tmp/fs_venv/bin/mypy --config-file /dev/null --ignore-missing-imports backend/app backend/main.py` | **PASS** (`Success: no issues found`) |
| Backend Tests + Coverage | `PYTHONPATH=backend /tmp/fs_venv/bin/pytest -v --cov=backend/app --cov-report=term-missing backend/tests` | **PASS** (`54 passed, 1 warning`, **89%** total coverage; `verifier.py` 85%, `logging.py` 96%) |
| Frontend Build | `compile_applet` | **PASS** (`Build succeeded`) |
| Frontend Typecheck | `lint_applet` (`tsc --noEmit`) | **PASS** (`Linting completed successfully`) |

*Warning:* One upstream Starlette `TestClient` deprecation warning (`anyio.abc.BlockingPortal`).

---

## 5. Required Manual AWS Configuration (Before First Live Verification)

1. Generate a random 32+ character `AWS_EXTERNAL_ID`.
2. In the **dedicated non-production AWS sandbox account**, create IAM policy `FinSightReadOnlyTelemetry` using the exact JSON in `AWS_CONNECTION_VERIFICATION.md`.
3. Create IAM role `FinSightReadOnlyRole` with the custom trust policy restricting `sts:AssumeRole` to your backend runtime principal ARN and exact `sts:ExternalId`; attach only `FinSightReadOnlyTelemetry`.
4. On your **backend runtime host's IAM role**, grant `sts:AssumeRole` scoped strictly to `arn:aws:iam::<SANDBOX_ACCOUNT_ID>:role/FinSightReadOnlyRole`.
5. Configure server-side backend environment variables (`APP_ENV`, `AWS_REGION`, `AWS_SCAN_REGIONS`, `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, `DATABASE_URL`, `JWT_SECRET`, `COOKIE_SECURE`, `CORS_ORIGINS`, `AI_PROVIDER=none` initially) via your secret manager.
6. Run `GET /health/ready`, sign in, and call `POST /api/aws/verify` (`probeServices: true, includeCostExplorer: false` first, then `includeCostExplorer: true` once). Confirm `accountIdMasked` matches the sandbox account's last 4 digits and verify read-only activity in CloudTrail.

---

## 6. Explicit Live Verification Status

- **Live AWS authentication:** Not yet run (requires user-configured AWS sandbox IAM role & backend runtime credentials).
- **Automated mocked/stubbed readiness:** **Verified** (`54/54` backend tests passing, `89%` coverage, zero lint/type/build errors).
- **Multi-tenant onboarding / durable background workers:** Intentionally deferred per Phase 5A.1 scope.
