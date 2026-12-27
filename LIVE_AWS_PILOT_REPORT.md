# FinSight — Live AWS Sandbox Pilot Report (Phase 5A)

**Date:** December 27, 2026  
**Scope:** Prepare and validate FinSight for a read-only pilot against a dedicated non-production AWS sandbox account while preserving the Phase 1/2 backend integration, Phase 3 **Precision Control Room** UI, deterministic pricing engine, and Gemini safety guardrails.

---

## 1. Live Environment Credential Check (Blocker)

A non-destructive environment presence check (boolean/length only; no secret values read or logged) confirmed that **no AWS credentials, IAM Role ARN, External ID, AWS profile, or `~/.aws` directory exist in this workspace**:

| Variable / Source | Present |
| --- | --- |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SESSION_TOKEN` | No |
| `AWS_PROFILE` / `~/.aws` | No |
| `AWS_ROLE_ARN` / `AWS_EXTERNAL_ID` | No |
| `AWS_REGION` / `AWS_SCAN_REGIONS` | No |
| `AWS_WEB_IDENTITY_TOKEN_FILE` / `AWS_CONTAINER_CREDENTIALS_RELATIVE_URI` | No |
| `DATABASE_URL` / `.env` / `backend/.env` | No |
| `GEMINI_API_KEY` | Yes (server-side) |

**Per Phase 5A requirements:** Execution **stopped before making any live AWS API calls**. No live AWS scan, authentication, resource discovery, or Cost Explorer result was fabricated. All validation executed in this container used `moto` and `botocore.stub.Stubber` with SQLite.

---

## 2. Exact Read-Only SDK Operations Audited

Every AWS SDK call inside `backend/app/` was grepped and audited directly:

| Service | Operation | Source Location | Region Scope |
| --- | --- | --- | --- |
| STS | `sts:AssumeRole` (called by runtime principal) | `backend/app/aws/client.py:125` | Configured `AWS_REGION` |
| STS | `sts:GetCallerIdentity` | `backend/app/aws/client.py:187`, `backend/app/aws/verifier.py` | Configured `AWS_REGION` |
| EC2 | `ec2:DescribeRegions` | `backend/app/aws/collector.py:62`, `backend/app/aws/verifier.py` | Configured `AWS_REGION` |
| EC2 | `ec2:DescribeInstances` | `backend/app/aws/collector.py:198` | Each target region |
| EC2 | `ec2:DescribeVolumes` | `backend/app/aws/collector.py:232` | Each target region |
| EC2 | `ec2:DescribeAddresses` | `backend/app/aws/collector.py:262` | Each target region |
| EC2 | `ec2:DescribeImages` | `backend/app/aws/collector.py:288` | Each target region |
| EC2 | `ec2:DescribeSnapshots` | `backend/app/aws/collector.py:316` | Each target region |
| RDS | `rds:DescribeDBInstances` | `backend/app/aws/collector.py:344` | Each target region |
| CloudWatch | `cloudwatch:GetMetricStatistics` | `backend/app/aws/collector.py:460` | Each target region |
| Cost Explorer | `ce:GetCostAndUsage` | `backend/app/services/cost_service.py:97, 120` | `us-east-1` |
| Price List | `pricing:GetProducts` | `backend/app/pricing/catalog.py:120` | `us-east-1` |

`cloudwatch:GetMetricData` was removed from `AWS_ONBOARDING_GUIDE.md` because the codebase only calls `cloudwatch:GetMetricStatistics`, and `sts:GetCallerIdentity` was added to match actual runtime verification calls. Zero write, delete, stop, terminate, release, or modify permissions are requested.

---

## 3. What Was Implemented in Phase 5A

1. **Read-Only Connection Verification Service (`backend/app/aws/verifier.py`)**
   - Validates `AWS_ROLE_ARN` format, `AWS_EXTERNAL_ID` presence (never exposed), region syntax, `sts:AssumeRole`, temporary credential availability/expiry, `sts:GetCallerIdentity` account ID match, `ec2:DescribeRegions` availability, and optional lightweight read-only service probes (skipping `ce:GetCostAndUsage` by default to avoid `$0.01/request` charges).
2. **Authenticated Endpoint (`POST /api/aws/verify` in `backend/app/api/routes/overview.py`)**
   - Requires JWT authentication, rate-limited at `10/minute`, returns strictly non-secret `AwsConnectionVerificationResponse` (masked account ID `****9012`, zero credentials/tokens/ExternalIds).
3. **Phase 5A Sandbox Acceptance & Failure Test Suite (`backend/tests/test_phase5a_sandbox_pilot.py`)**
   - Exercises the full mocked end-to-end chain and all 11 required failure modes (see `AWS_SANDBOX_TEST_RESULTS.md`).
4. **Least-Privilege Policy Update (`AWS_ONBOARDING_GUIDE.md`)**
   - Tightened to the exact SDK actions audited above.

---

## 4. Remaining Limitations Discovered

1. **Live AWS Sandbox Not Executed:** Must be run in a host with valid runtime STS credentials and a dedicated sandbox IAM Role + ExternalId (see safe manual test procedure in `AWS_CONNECTION_VERIFICATION.md`).
2. **Pricing Region Map Coverage:** `REGION_TO_AWS_LOCATION` in `backend/app/pricing/catalog.py` maps 16 commercial AWS regions. Unmapped opt-in regions (e.g., `af-south-1`, `eu-south-1`, `me-central-1`, `ap-east-1`, `us-gov-west-1`) safely return `None` → `unavailable` (`$0.00`) rather than fabricating rates.
3. **`gp3` Throughput Exclusion:** Provisioned throughput above 125 MB/s is not returned by `DescribeVolumes` and is explicitly disclosed as excluded.
4. **In-Process Single-Node Execution:** `BackgroundTasks` scans and in-memory `slowapi` rate limiting are suited only for single-instance MVP/pilot deployments.

---

## 5. Multi-Tenant Pilot Readiness Decision

**NO — Not yet ready for a multi-tenant pilot.**  
Before starting a multi-tenant pilot, complete:
1. Live execution of the safe sandbox checklist in `AWS_CONNECTION_VERIFICATION.md` against a real non-production AWS account (including Cost Explorer and Pricing API verification).
2. Self-service user registration / RBAC and encrypted per-tenant AWS role storage (`POST /api/aws/accounts`).
3. Durable background scan worker queue (SQS/Celery/Arq) and shared rate-limit storage.
