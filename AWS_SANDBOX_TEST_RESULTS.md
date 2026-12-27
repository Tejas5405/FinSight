# FinSight — AWS Sandbox Test Results (Phase 5A)

**Important Notice:** Live AWS sandbox credentials were **not present** in this container. All rows below clearly distinguish **Verified (Mocked / Stubbed / Unit)** from **Not Run (Requires Live AWS Sandbox)**.

---

## 1. Execution Summary

| Suite | Command | Result |
| --- | --- | --- |
| Backend Lint | `/tmp/fs_venv/bin/ruff check backend` | **PASS** (`All checks passed!`) |
| Backend Typecheck | `/tmp/fs_venv/bin/mypy --config-file /dev/null --ignore-missing-imports backend/app backend/main.py` | **PASS** (`Success: no issues found`) |
| Backend Unit & Integration Tests | `PYTHONPATH=backend /tmp/fs_venv/bin/pytest -v --cov=backend/app --cov-report=term-missing backend/tests` | **PASS** (`53 passed, 1 warning`, **89%** total coverage) |
| Frontend Build | `compile_applet` | **PASS** (`Build succeeded`) |
| Frontend Typecheck | `lint_applet` (`tsc --noEmit`) | **PASS** (`Linting completed successfully`) |

*Warning:* One upstream Starlette `TestClient` deprecation warning (`anyio.abc.BlockingPortal`).

---

## 2. Live AWS vs. Mocked Validation Matrix

| Validation Area | Live AWS Result | Mocked / Stubbed Test Evidence |
| --- | --- | --- |
| STS AssumeRole & Temporary Credentials | **Not Run** (no AWS credentials) | **PASS** (`test_verify_endpoint_requires_auth_and_returns_zero_credentials`, `test_sts_assume_role_and_invalid_role_handling`) |
| Caller Identity & Account ID Match | **Not Run** | **PASS** (`test_verify_failure_modes_role_external_id_mismatch_expiry_regions_and_permissions`, `test_assumed_session_expiry_and_account_mismatch_rejected`) |
| Region Discovery & Opted-Out Regions | **Not Run** | **PASS** (`test_verify_failure_modes_...` reports `af-south-1` in `unavailableRegions` while keeping `us-east-1` available) |
| EC2 / EBS / EIP / Snapshot / RDS Discovery | **Not Run** | **PASS** (`test_stubber_pagination_access_denied_and_cw_p95_metrics`, `test_moto_multiregion_discovery_and_missing_cw_preservation`) |
| CloudWatch `CPUUtilization` (p95), Network, Connections | **Not Run** | **PASS** (Stubber verifies p95 `ExtendedStatistics`; missing datapoints remain `None`, never `0%`) |
| AWS Price List API (`pricing:GetProducts`) | **Not Run** | **PASS** (`test_pricing_catalog_stubber_and_cache_expiration`, `test_c6i_4xlarge_stepdown_and_rds_license_model_filter`) |
| Cost Explorer (`ce:GetCostAndUsage`) | **Not Run** | **PASS** (`test_pricing_failure_cost_explorer_failure_and_missing_dates` confirms missing dates stay `null`, never `$0.00`) |
| End-to-End Pipeline (`Scan -> Rules -> Pricing -> DB -> Findings -> Overview -> Assistant`) | **Not Run** | **PASS** (`test_end_to_end_pipeline_acceptance_and_gemini_unavailable_fallback` using deterministic `$0.0050/hr × 730 = $3.65/mo` EIP estimate) |
| Evidence Assistant (Gemini Disabled / Unavailable) | **Not Run** (live Gemini not invoked in tests) | **PASS** (`test_end_to_end_pipeline_acceptance_and_gemini_unavailable_fallback` returns grounded evidence with `AI_PROVIDER=none`) |

---

## 3. All 11 Required Failure Modes (Verified in Tests)

| # | Failure Mode | Verified Behavior | Test Function |
| --- | --- | --- | --- |
| 1 | Invalid Role ARN | Returns `status="failed"`, `errorCode="AWS_ROLE_ARN_INVALID"` (or `"unconfigured"` / `"AWS_ROLE_NOT_CONFIGURED"` when empty). | `test_verify_failure_modes_...` |
| 2 | Invalid ExternalId | `STS AssumeRole` `AccessDenied` returns `AWS_ASSUME_ROLE_FAILED` without leaking `AWS_EXTERNAL_ID`. | `test_verify_failure_modes_...` |
| 3 | Incorrect Account ID | `sts:GetCallerIdentity` mismatch returns `AWS_ACCOUNT_MISMATCH`, `accountIdentityMatched=False`. | `test_verify_failure_modes_...`, `test_assumed_session_expiry_and_account_mismatch_rejected` |
| 4 | Missing IAM Permissions | Probe marks denied ops `failed` (`ec2_describe_instances`, `pricing_get_products`, `ce_get_cost_and_usage`) while preserving passing ops (`ec2_describe_volumes`, `rds_describe_instances`). | `test_verify_failure_modes_...`, `test_stubber_pagination_...` |
| 5 | Unavailable / Opted-Out Regions | Reported in `unavailableRegions` with `warning`; valid regions remain in `availableRegions`. Failed regions never resolve open findings. | `test_verify_failure_modes_...`, `test_partial_region_scan_does_not_falsely_resolve_failed_region_findings` |
| 6 | CloudWatch Throttling | Error isolated into `inventory.metric_errors` for the affected resource without aborting the region. | `test_cloudwatch_throttling_and_missing_telemetry_do_not_coerce_to_zero` |
| 7 | Missing Metrics | Zero datapoints preserve `avg_cpu_percent=None`, `p95_cpu_percent=None`, `observed_cpu_buckets=0`; idle rules do not fire. | `test_cloudwatch_throttling_...`, `test_moto_multiregion_...` |
| 8 | Pricing API Failures | Returns `None` → `unavailable` (`$0.00`); unmapped opt-in regions (e.g., `af-south-1`) also return `None` safely. | `test_pricing_failure_cost_explorer_failure_and_missing_dates` |
| 9 | Cost Explorer Failures | Raises `AwsPermissionError` cleanly; missing calendar dates remain `null`. | `test_pricing_failure_cost_explorer_failure_and_missing_dates` |
| 10 | Expired STS Credentials | Returns `status="failed"`, `errorCode="AWS_CREDENTIALS_EXPIRED"`. | `test_verify_failure_modes_...` |
| 11 | Gemini Unavailable | `AI_PROVIDER=none` keeps deterministic savings and Evidence Assistant operational with zero hallucinated math. | `test_end_to_end_pipeline_acceptance_and_gemini_unavailable_fallback` |

---

## 4. Credential Redaction Verification

Across `test_verify_endpoint_requires_auth_and_returns_zero_credentials`, `test_verify_failure_modes_...`, and `test_end_to_end_pipeline_acceptance_...`, assertions confirmed responses never contain:
- `AccessKeyId`, `SecretAccessKey`, `SessionToken`, or `ASIA...` temporary key prefixes
- Full `AWS_EXTERNAL_ID` values
- Unmasked 12-digit AWS account IDs in `/api/aws/verify` (masked as `****9012`)

---

## 5. Coverage Snapshot (Key Modules)

| Module | Coverage |
| --- | --- |
| `app/aws/client.py` | 88% |
| `app/aws/collector.py` | 83% |
| `app/aws/verifier.py` | 82% |
| `app/services/scan_service.py` | 93% |
| `app/services/cost_service.py` | 88% |
| `app/pricing/calculator.py` | 87% |
| `app/ai/assistant_service.py` | 90% |
| `app/schemas/finsight.py` | 100% |
| `app/models/tables.py` | 100% |
| **Total (`backend/app`)** | **89%** |
