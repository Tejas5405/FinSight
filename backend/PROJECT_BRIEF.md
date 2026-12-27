# FinSight — Backend Engineering Specification (`PROJECT_BRIEF.md`)

**Status:** Pre-implementation Specification (Contract V2 Alignment)  
**Target Stack:** Python 3.12+ · FastAPI · Pydantic v2 · SQLAlchemy 2.0 · PostgreSQL 16 · Alembic · Boto3 · Pytest / Moto / Botocore Stubber · Docker  
**Frontend Reference:** `src/types/index.ts`, `src/api/client.ts`, `src/api/mock.ts`  

---

## 1. Repository Inspection & Scope

### 1.1 Product Scope
FinSight is an AWS-first, read-only cloud FinOps and cost-optimization platform. The backend is responsible for:
1. Assuming a read-only AWS IAM role via STS (`AssumeRole` + `ExternalId`) to discover cloud resources across enabled regions.
2. Collecting Amazon CloudWatch utilization telemetry over deterministic lookback windows.
3. Evaluating six deterministic waste/underutilization detection rules without fabricating missing metrics.
4. Retrieving and caching regional AWS pricing metadata and computing defensible USD savings estimates exclusively in deterministic Python code.
5. Fetching and caching AWS Cost Explorer service-level spend and period-over-period changes while preserving missing dates (`null`) rather than coercing gaps to `$0`.
6. Invoking an LLM strictly as an explanation layer over redacted, structured evidence bundles, with schema validation and deterministic fallback.
7. Generating human-reviewed AWS CLI and Terraform remediation plans and recording approval decisions.

**Non-negotiable safety invariants:**
- **AI never calculates or alters monetary savings, prices, or metrics.**
- **FinSight never executes AWS mutations** (`DeleteVolume`, `TerminateInstances`, `ReleaseAddress`, `ModifyDBInstance`, etc.). All remediation is advisory and human-executed outside FinSight.

### 1.2 Existing Workspace Findings
Inspection of the repository reveals two structural facts that govern backend implementation:
1. **Frontend location:** Although the prompt refers to `frontend/`, the React + TypeScript frontend resides at the **repository root** (`src/`, `package.json`, `vite.config.ts`, `index.html`). The authoritative frontend contract lives in `src/types/index.ts` and `src/api/client.ts` (Contract V2).
2. **Existing V1 backend prototype:** `backend/` currently contains an earlier prototype built against Contract V1 (`backend/app/api/routes/*`, `backend/app/models/tables.py`, `backend/app/schemas/finsight.py`, `backend/app/rules/detectors.py`, `backend/app/pricing/*`, `backend/app/services/*`). It exhibits multiple **API-contract, schema, rule, and pricing mismatches** with Contract V2 and this specification (detailed in **Section 11**). No backend or frontend code is modified by this document; Section 11 enumerates all gaps to resolve before coding the V2 migration.

---

## 2. Architecture

### 2.1 Technology Stack (4-Week MVP)
| Layer | Choice | Notes |
|---|---|---|
| Runtime | Python 3.12+ | Strict type hints (`mypy`) & linting (`ruff`) |
| Web Framework | FastAPI + Uvicorn | Async ASGI HTTP layer, dependency injection, OpenAPI |
| Validation | Pydantic v2 + `pydantic-settings` | Exact Contract V2 camelCase DTO serialization |
| ORM / Migrations | SQLAlchemy 2.0 + Alembic | `psycopg` v3 driver, `DateTime(timezone=True)` UTC |
| Database | PostgreSQL 16 | Primary persistence for tenants, scans, findings, cost & pricing caches |
| AWS SDK | Boto3 / Botocore | STS AssumeRole, EC2, RDS, CloudWatch, Cost Explorer, Pricing API |
| LLM Provider | Server-side Gemini SDK (`google-genai`) | Isolated in `app/ai/`, strict Pydantic output validation |
| Auth & Security | `pyjwt` (HS256) + `bcrypt` + `slowapi` | Password hashing, bearer JWT, rate limiting |
| Testing | `pytest`, `httpx`, `moto`, `botocore.stub.Stubber` | Unit, AWS mock/stub, tenant isolation, and API integration tests |
| Packaging | Docker + `docker-compose.yml` | Single-command local DB + API runtime |

**Explicit MVP Exclusions:** Do **not** introduce Celery, Redis, RabbitMQ, or Kubernetes during the 4-week MVP.

### 2.2 Scan Execution Model & BackgroundTasks Limitations
For the 4-week MVP, `POST /api/scans` persists a new `scans` row with `status="running"` and `progress={"stage": "discovering", "percent": 5}`, enqueues execution via FastAPI `BackgroundTasks`, and immediately returns HTTP `202 Accepted` (or `201 Created` per contract resolution) with the initial `Scan` object so the frontend can poll `GET /api/scans/{id}` until `status` transitions to `"completed"` or `"failed"`.

**Documented Limitations of FastAPI `BackgroundTasks` (In-Process Execution):**
1. **No durability across restarts:** If the Uvicorn worker restarts, crashes, or redeploys mid-scan, the in-memory task is lost and the `scans` row remains stuck in `status="running"` until a startup reaper marks stale runs (`started_at < now - 15m`) as `status="failed"`.
2. **Single-process concurrency ceiling:** Long-running synchronous Boto3 calls must run inside `def` background handlers (executed in Starlette's threadpool) rather than `async def` to avoid blocking the event loop. Heavy parallel scans share one process's CPU/RAM/threadpool.
3. **Separate DB session required:** Background tasks **must not** reuse the request-scoped SQLAlchemy `Session` (which closes after the HTTP response); the background runner must open its own `SessionLocal()` context manager and commit progress stage transitions (`discovering` → `collecting_metrics` → `evaluating_rules` → `calculating_savings`) incrementally so `GET /api/scans/{id}` observes live progress.
4. **Multi-worker lock absence:** If scaled beyond `--workers 1`, in-process background tasks cannot coordinate per-account concurrency locks in memory; a PostgreSQL advisory lock or `SELECT ... FOR UPDATE SKIP LOCKED` guard is required to prevent concurrent overlapping scans on the same sandbox account.
5. **Post-MVP evolution path:** Because orchestration sits inside `ScanOrchestrator` behind a clean service boundary, swapping `BackgroundTasks` for a DB-backed job table or dedicated worker queue post-MVP requires zero route or rule rewrites.

### 2.3 Target Repository Structure
```text
FinSight/
├── src/                         # Existing React + Vite frontend (Contract V2; unmodified)
│   ├── types/index.ts
│   └── api/client.ts
├── docker-compose.yml
└── backend/
    ├── PROJECT_BRIEF.md         # This specification
    ├── Dockerfile
    ├── requirements.txt
    ├── alembic.ini
    ├── .env.example
    ├── main.py                  # FastAPI app, CORS, rate limiters, router wiring
    ├── alembic/
    │   ├── env.py
    │   └── versions/
    ├── app/
    │   ├── core/
    │   │   ├── config.py        # pydantic-settings (AWS sandbox role, DB, JWT, AI key)
    │   │   ├── database.py      # SQLAlchemy engine, SessionLocal, Base
    │   │   └── security.py      # bcrypt, JWT sign/verify, get_current_user
    │   ├── models/
    │   │   └── tables.py        # SQLAlchemy 2.0 ORM models
    │   ├── schemas/
    │   │   ├── auth.py          # AuthUser, LoginRequest, TokenResponse
    │   │   ├── common.py        # Paged[T], ErrorDetail
    │   │   └── finsight.py      # Strict Contract V2 Pydantic v2 models
    │   ├── aws/
    │   │   ├── client.py        # ReadOnlyAwsClient (STS AssumeRole, pagination, retries)
    │   │   └── collector.py     # Multi-region EC2/EBS/EIP/Snapshot/RDS + CW collection
    │   ├── pricing/
    │   │   ├── catalog.py       # Verified AWS Pricing API adapter + SKU normalization
    │   │   ├── sync.py          # PostgreSQL pricing_records cache refresh & staleness
    │   │   └── calculator.py    # Deterministic USD savings engine (Decimal, 730 hrs/mo)
    │   ├── rules/
    │   │   ├── base.py          # RuleConfig, Evidence types, tag normalization, UTC helpers
    │   │   ├── ebs_unattached.py
    │   │   ├── eip_unassociated.py
    │   │   ├── ec2_idle.py
    │   │   ├── ec2_stopped_with_volumes.py
    │   │   ├── snapshot_old.py
    │   │   └── rds_idle.py
    │   ├── remediation/
    │   │   └── templates.py     # Parameterized AWS CLI & Terraform templates (no LLM)
    │   ├── ai/
    │   │   ├── redactor.py      # PII, AWS account ID, ARN, IP, secret stripping
    │   │   ├── sanitizer.py     # Tag/resource-name untrusted text delimiters & escaping
    │   │   └── assistant_service.py # Gemini explanation & Q&A + Pydantic validation + fallback
    │   ├── repositories/
    │   │   └── ...              # Tenant-scoped SQLAlchemy query helpers
    │   ├── services/
    │   │   ├── auth_service.py
    │   │   ├── scan_service.py  # Background runner, stage updates, scan comparison diff
    │   │   ├── cost_service.py  # Cost Explorer retrieval, PostgreSQL cache, null preservation
    │   │   └── overview_service.py
    │   └── api/routes/
    │       ├── auth.py          # POST /api/auth/login, GET /api/me
    │       ├── findings.py      # GET /api/findings, /{id}, PATCH /{id}/status
    │       ├── scans.py         # GET /api/scans, POST, GET /compare, GET /{id}
    │       ├── costs.py         # GET /api/costs, GET /api/costs/changes
    │       ├── remediation.py   # GET /api/remediation, /{findingId}, PATCH /{findingId}/review
    │       ├── rules.py         # GET /api/rules, PATCH /api/rules/{ruleId}
    │       ├── ai.py            # POST /api/ai/explain, POST /api/ai/assistant
    │       └── overview.py      # Supplementary FinSightApi workspace support
    └── tests/
        ├── conftest.py
        ├── test_auth.py
        ├── test_tenant_isolation.py
        ├── test_rules_unit.py
        ├── test_pricing_and_savings.py
        ├── test_aws_moto_stubber.py
        ├── test_cost_explorer.py
        ├── test_ai_service.py
        └── test_api_integration.py
```

---

## 3. Contract V2 Alignment & Data Standards

All backend JSON payloads must mirror `src/types/index.ts` and `src/api/client.ts` verbatim—using camelCase field names, exact enum literals, USD floats rounded to 2 decimal places (`Decimal` quantized with `ROUND_HALF_UP` during computation), and UTC ISO-8601 timestamps (`YYYY-MM-DDTHH:MM:SSZ` or `+00:00`).

### 3.1 Approved Contract V2 Types (Pydantic v2 Mirrors)
- **Enums / Literals:**
  - `Severity`: `'critical' | 'high' | 'medium' | 'low'`
  - `FindingStatus`: `'open' | 'accepted' | 'ignored' | 'resolved'`
  - `RuleId`: `'ebs_unattached' | 'eip_unassociated' | 'ec2_idle' | 'ec2_stopped_with_volumes' | 'snapshot_old' | 'rds_idle'`
  - `AwsService`: `'EC2' | 'EBS' | 'VPC' | 'RDS' | 'S3'` (Note: `eip_unassociated` maps to `'VPC'`; `ebs_unattached` and `snapshot_old` map to `'EBS'`; `ec2_idle` and `ec2_stopped_with_volumes` map to `'EC2'`; `rds_idle` maps to `'RDS'`).
  - `ConfidenceLevel`: `'high' | 'medium' | 'low'`
  - `ScanStage`: `'discovering' | 'collecting_metrics' | 'evaluating_rules' | 'calculating_savings'`
  - `ScanStatus`: `'running' | 'completed' | 'failed'`
  - `RemediationApproval`: `'not_reviewed' | 'approved' | 'rejected'`
- **Approved Addendum (Assistant):**
  - `AssistantContext`: `{ findingId?: string, service?: string, range?: { start: string, end: string } }`
  - `AssistantAnswer`: `{ text: string, evidence: Evidence[], generatedAt: string }`
- **Missing Cost Data Rule:** `DailyCost.usd` is `float | None` (`number | null`). Dates absent from Cost Explorer or not yet finalized MUST be serialized as `null`, never `0`.
- **Unavailable Savings Rule:** When any finding cannot be priced or attributed defensibly (missing regional rate, unverified incremental snapshot blocks, missing compatible rightsizing target), the backend MUST emit:
  ```json
  {
    "monthlyUsd": 0,
    "formula": "Unavailable — <specific reason>",
    "inputs": { "...": "..." },
    "priceSource": "unavailable",
    "priceRetrievedAt": "2026-12-26T15:00:00Z",
    "limitations": ["<human-readable explanation of why no estimate is available>"],
    "confidence": "low"
  }
  ```
  *(Frontend renders `"Not estimated"` whenever `savings.priceSource === "unavailable"`, never `"$0/mo savings"`.)*

---

## 4. AWS Access, Permissions & Resilience

### 4.1 Sandbox Role Configuration (4-Week MVP)
- Multi-account self-service connection flows are **out of scope** for the 4-week MVP.
- The backend reads a single sandbox target configuration from server environment variables (`AWS_SANDBOX_ROLE_ARN`, `AWS_SANDBOX_EXTERNAL_ID`, `AWS_DEFAULT_REGION`, `AWS_SCAN_REGIONS`) and exposes it as a single tenant-scoped workspace account record seeded on startup/user provisioning.
- AWS IAM role ARNs, external IDs, and STS temporary credentials (`AccessKeyId`, `SecretAccessKey`, `SessionToken`) **must never** be returned to or entered from the frontend.

### 4.2 Required Read-Only IAM Policy
Attach the following least-privilege read-only policy to the target sandbox IAM Role (`AWS_SANDBOX_ROLE_ARN`), with a trust policy requiring `sts:ExternalId`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "FinSightReadOnlyResourceInventory",
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeRegions",
        "ec2:DescribeInstances",
        "ec2:DescribeVolumes",
        "ec2:DescribeAddresses",
        "ec2:DescribeSnapshots",
        "rds:DescribeDBInstances"
      ],
      "Resource": "*"
    },
    {
      "Sid": "FinSightReadOnlyMetricsAndBilling",
      "Effect": "Allow",
      "Action": [
        "cloudwatch:GetMetricData",
        "cloudwatch:GetMetricStatistics",
        "cloudwatch:ListMetrics",
        "ce:GetCostAndUsage",
        "pricing:GetProducts"
      ],
      "Resource": "*"
    }
  ]
}
```

### 4.3 Client Resilience Standards
- **Session Lifetime:** Call `sts.assume_role(..., DurationSeconds=900)` per scan/refresh run; never cache STS keys in PostgreSQL or return them in API responses.
- **Timeouts & Retries:** Configure every Boto3 client with `botocore.config.Config(retries={"max_attempts": 4, "mode": "adaptive"}, connect_timeout=10, read_timeout=25)` to gracefully handle `Throttling` and `RequestLimitExceeded`.
- **Pagination:** All list APIs (`describe_instances`, `describe_volumes`, `describe_snapshots`, `describe_db_instances`, `get_products`) MUST use `client.get_paginator(...).paginate(...)`. `describe_addresses` and `ce.get_cost_and_usage` (`NextPageToken` loop) must handle bounded pagination cleanly.
- **Region Awareness:** Discover opted-in regions via `ec2:DescribeRegions(AllRegions=False)` (or explicit `AWS_SCAN_REGIONS` allowlist in dev/sandbox). Always query `ce` (`Cost Explorer`) in `us-east-1` and `pricing` (`AWS Price List Query API`) in `us-east-1` (or `ap-south-1`).

---

## 5. Deterministic Detection Rules Specifications

All 6 rules evaluate pure Python dataclasses hydrated from AWS collectors. Missing telemetry never produces an idle finding; unverified pricing never produces a fabricated savings number.

### 5.1 `ebs_unattached` — Unattached EBS Volume
- **AwsService:** `'EBS'` · **Default Severity:** `'medium'`
- **Detection Condition:** Volume `State == "available"`, `len(Attachments) == 0`, valid `CreateTime`, and `(scan_now - CreateTime).days >= min_unattached_days`.
- **Required AWS Permissions:** `ec2:DescribeVolumes`, `pricing:GetProducts`.
- **Required Data:** `VolumeId`, `VolumeType`, `Size` (GiB), `Iops` (if `gp3`/`io1`/`io2`), `CreateTime`, `Region`, `Tags`.
- **Metric Period:** Point-in-time inventory metadata + creation age (`CreateTime`). Note: AWS does not expose detach timestamp directly via `DescribeVolumes` without CloudTrail history.
- **Default Threshold:** `min_unattached_days = 7` (`thresholdLabel`: `"State = available >= 7 days"`).
- **Evidence Generated:**
  1. `Volume Attachment State` (`value`: `"available (<N> days since creation)"`, `threshold`: `"State = available >= 7 days"`, `source`: `"AWS EC2 DescribeVolumes"`)
  2. `Provisioned Capacity` (`value`: `"<size> GiB (<type>) · <iops> IOPS"`, `threshold`: `"0 active EC2 attachments"`, `source`: `"AWS EC2 DescribeVolumes"`)
- **False-Positive Risks:** Volumes recently detached during ASG scaling, blue/green swaps, Kubernetes CSI `PersistentVolume` retention policies, or cold standby volumes kept for rapid attach.
- **Exclusions:** Volumes in `in-use`, `creating`, or `deleting` states; volumes younger than `min_unattached_days`; volumes missing `CreateTime` or marked with exclusion tag (e.g., `finsight:ignore=true`).
- **Savings Methodology:** Look up regional EBS GB-month rate (`volume:<type>:gb_month`) and provisioned IOPS rate (`volume:<type>:iops_month`) from `pricing_records`.
  - Base storage = `size_gb * gb_month_rate`.
  - Provisioned IOPS: for `gp3`, billable `max(0, iops - 3000) * iops_rate`; for `io1`/`io2`, `iops * iops_rate`.
  - If rate unavailable in `pricing_records`, return unavailable estimate (`priceSource: "unavailable"`, `monthlyUsd: 0`). Flag for human snapshot-and-delete review; never auto-delete.
- **Unit Tests:** Available `gp2`/`gp3`/`io2` above threshold; `gp3` free 3,000 IOPS baseline vs billable excess; young volume (`< 7d`) excluded; attached volume excluded; missing `CreateTime` skipped; missing regional price yields `"unavailable"`.

### 5.2 `eip_unassociated` — Unassociated Elastic IP
- **AwsService:** `'VPC'` · **Default Severity:** `'medium'`
- **Detection Condition:** Elastic IP record has `AssociationId` empty/None AND `InstanceId` empty/None AND `NetworkInterfaceId` empty/None.
- **Required AWS Permissions:** `ec2:DescribeAddresses`, `pricing:GetProducts`.
- **Required Data:** `AllocationId`, `PublicIp`, `Domain` (`vpc` | `standard`), `Region`, `Tags`, `AssociationId`, `InstanceId`, `NetworkInterfaceId`.
- **Metric Period:** Point-in-time inventory state.
- **Default Threshold:** Unassociated (`AssociationId == null`).
- **Evidence Generated:**
  1. `ENI / Instance Association` (`value`: `"Unassociated (AssociationId = null)"`, `threshold`: `"Associated ENI or EC2 Instance"`, `window`: `"Point-in-time"`, `source`: `"AWS EC2 DescribeAddresses"`)
  2. `Allocation Metadata` (`value`: `"PublicIp <ip> (<allocationId>)"`, `source`: `"AWS EC2 DescribeAddresses"`)
- **False-Positive Risks:** Reserved static IPs pre-whitelisted in external partner firewalls, NAT gateway staging cutovers, or Route 53 failover DNS targets awaiting re-association.
- **Exclusions:** Elastic IPs attached to any EC2 instance, NAT Gateway, ALB/NLB ENI, or tagged `finsight:ignore=true`.
- **Savings Methodology:** Query verified AWS VPC Public IPv4 hourly rate from `pricing_records` (`service="VPC"`, `sku_key="eip:idle:hour"`, sourced from AWS Pricing API / documented AWS Public IPv4 rate table—**never hardcoded in rule or calculator code**). Monthly estimate = `hourly_rate * 730`. If not present in `pricing_records`, return `priceSource: "unavailable"`.
- **Unit Tests:** Unassociated EIP detected; EIP with `NetworkInterfaceId` only (e.g., NAT Gateway) excluded; missing `pricing_records` entry produces `"unavailable"` rather than hardcoded `$3.65`.

### 5.3 `ec2_idle` — Idle EC2 Instance
- **AwsService:** `'EC2'` · **Default Severity:** `'high'` (or `'critical'` for high cost/sustained near-zero usage per rule severity config)
- **Detection Condition:** Instance `State.Name == "running"`, minimum metric coverage satisfied (`>= 10` of `14` daily datapoints or `>= 70%` expected buckets across the lookback window), AND `avg_cpu < 5.0%` AND `p95_cpu < 20.0%` AND `avg_network_mbps < 2.0 Mbps`.
- **Required AWS Permissions:** `ec2:DescribeInstances`, `cloudwatch:GetMetricData` (or `GetMetricStatistics`), `pricing:GetProducts`.
- **Required Data:** `InstanceId`, `InstanceType`, `State`, `LaunchTime`, `PlatformDetails` (Linux/Windows), `Region`, `Tags`; CloudWatch `AWS/EC2` `CPUUtilization` (`Average` and `p95` extended statistic), `NetworkIn` (`Sum`), `NetworkOut` (`Sum`).
- **Metric Period:** Default `14` days lookback (`86400s` daily or `3600s` hourly buckets for accurate p95 computation).
- **Default Threshold:** `max_avg_cpu_percent = 5.0`, `max_p95_cpu_percent = 20.0`, `max_network_mbps = 2.0`, `min_coverage_ratio = 0.70` (at least 10 days of 14).
- **Evidence Generated:**
  1. `CPUUtilization (Avg)` (`value`: `"X.X%"`, `threshold`: `"< 5.0%"`, `window`: `"14 days"`, `source`: `"AWS CloudWatch AWS/EC2"`)
  2. `CPUUtilization (p95)` (`value`: `"Y.Y%"`, `threshold`: `"< 20.0%"`, `window`: `"14 days"`, `source`: `"AWS CloudWatch AWS/EC2"`)
  3. `NetworkIn + NetworkOut` (`value`: `"Z.ZZ Mbps"`, `threshold`: `"< 2.0 Mbps"`, `window`: `"14 days"`, `source`: `"AWS CloudWatch AWS/EC2"`)
  4. `Metric Coverage` (`value`: `"N/14 days"`, `threshold`: `">= 10/14 days"`, `source`: `"AWS CloudWatch AWS/EC2"`)
  5. `utilizationSeries`: `UtilizationPoint[]` (`date`, `cpuPercent`, `networkMbps`).
- **False-Positive Risks:** Memory-bound services (Redis/Memcached/JVM heaps where CloudWatch host metrics lack RAM without CloudWatch Agent), scheduled end-of-month cron workers, standby passive cluster nodes.
- **Exclusions:** Non-running instances; instances launched within the last `< 7` days (insufficient steady-state history); Spot/AutoScaling instances explicitly flagged as ephemeral; **instances with missing/sparse CloudWatch metrics (`coverage < min_coverage_ratio` or missing `p95` CPU) MUST NOT be flagged as idle** (logged/tracked as insufficient evidence instead).
- **Savings Methodology:**
  - **Rule constraint:** Do NOT recommend termination solely from CPU utilization; recommend review/stop or validated rightsizing.
  - **Rightsizing vs Decommission pricing:** Only emit a numeric savings delta if a verified **compatible same-architecture, same-generation/family smaller instance type** exists in `pricing_records` (e.g., `m6i.2xlarge -> m6i.xlarge`) OR when reporting current idle compute exposure with explicit limitation note that Savings Plans/RIs and workload memory requirements are not verified. If instance type, OS (`PlatformDetails`), or compatible alternative pricing is missing in `pricing_records`, return `priceSource: "unavailable"`, `monthlyUsd: 0`, `confidence: "low"`, and `limitations` explaining why rightsizing savings cannot be defensibly calculated.
- **Unit Tests:** Average < 5% AND p95 < 20% AND net < 2 Mbps triggers; low avg CPU (3%) with high spike p95 (42%) rejected; high network (> 5 Mbps) rejected; missing CloudWatch datapoints (`< 10` days) produces insufficient evidence (0 findings); missing OS/instance rate returns `"unavailable"`.

### 5.4 `ec2_stopped_with_volumes` — Stopped EC2 With Attached Volumes
- **AwsService:** `'EC2'` · **Default Severity:** `'medium'`
- **Detection Condition:** Instance `State.Name == "stopped"`, stopped duration `>= min_stopped_days` (parsed from `StateTransitionReason` timestamp when present, otherwise flagged with caveat or excluded if transition age unknown—never guess age from `LaunchTime` alone without documenting!), AND `>= 1` attached EBS volume found in `BlockDeviceMappings`.
- **Required AWS Permissions:** `ec2:DescribeInstances`, `ec2:DescribeVolumes`, `pricing:GetProducts`.
- **Required Data:** `InstanceId`, `InstanceType`, `State`, `StateTransitionReason`, `BlockDeviceMappings[].Ebs.VolumeId`, matching EBS `VolumeType`, `Size`, `Iops`, `Region`, `Tags`.
- **Metric Period:** Point-in-time state + `StateTransitionReason` timestamp age (`min_stopped_days = 7`).
- **Default Threshold:** `min_stopped_days = 7` with `> 0 GiB` attached EBS storage.
- **Evidence Generated:**
  1. `EC2 Compute State` (`value`: `"stopped ($0.00/mo EC2 compute)"`, `threshold`: `"stopped >= 7 days"`, `source`: `"AWS EC2 DescribeInstances"`)
  2. `Attached EBS Footprint` (`value`: `"<N> GiB across <K> volume(s)"`, `threshold`: `"> 0 GiB retained while stopped"`, `source`: `"AWS EC2 DescribeVolumes"`)
- **False-Positive Risks:** Temporarily parked bastion/debug/DR instances intentionally kept stopped for fast start; AMIs/cold workloads waiting on maintenance windows.
- **Exclusions:** Running/terminated instances; stopped instances `< 7` days; instances with no EBS volumes; instances tagged `finsight:ignore=true`.
- **Savings Methodology:** Report **ongoing monthly EBS storage exposure** (`sum(ebs_storage_cost + billable_iops_cost)`) while explicitly setting compute cost = `$0.00` (`inputs.computeMonthlyUsd = 0`). Clearly distinguish *continuing storage exposure* from *realized savings* in `limitations` (savings materialize only if the human verifies the instance is obsolete, snapshots volumes, and deletes volumes). **Anti-double-counting rule:** Attached volumes (`State == "in-use"`) are excluded from `ebs_unattached`, so no volume is ever counted twice.
- **Unit Tests:** Stopped instance with 2 EBS volumes calculates storage-only cost (`$0` compute); recently stopped (`< 7d`) excluded; missing `StateTransitionReason` date handled conservatively; missing EBS regional rate yields `"unavailable"`.

### 5.5 `snapshot_old` — Aged EBS Snapshot
- **AwsService:** `'EBS'` · **Default Severity:** `'low'`
- **Detection Condition:** Snapshot `OwnerId` matches account (`OwnerIds=["self"]`), `State == "completed"`, valid `StartTime`, and `(scan_now - StartTime).days > retention_days`.
- **Required AWS Permissions:** `ec2:DescribeSnapshots`, `ec2:DescribeImages` (optional exclusion check for AMI-backed snapshots).
- **Required Data:** `SnapshotId`, `VolumeId`, `VolumeSize` (GiB), `StartTime`, `State`, `Description`, `StorageTier`, `Region`, `Tags`.
- **Metric Period:** Point-in-time inventory metadata (`StartTime` age).
- **Default Threshold:** `retention_days = 90` (`thresholdLabel`: `"Age > 90 days"`).
- **Evidence Generated:**
  1. `Snapshot Age` (`value`: `"<N> days (created YYYY-MM-DD)"`, `threshold`: `"> 90 days"`, `source`: `"AWS EC2 DescribeSnapshots"`)
  2. `Source Volume Reference` (`value`: `"<VolumeId> (<VolumeSize> GiB source logical size)"`, `threshold`: `"Human retention review"`, `source`: `"AWS EC2 DescribeSnapshots"`)
- **False-Positive Risks:** Golden AMI backing snapshots, compliance/SOC2/HIPAA/legal archival backups, or parent snapshots holding shared incremental blocks whose deletion yields far less storage reclamation than `VolumeSize`.
- **Exclusions:** Snapshots `<= 90` days old; AWS Backup / DLM managed compliance snapshots (`aws:backup:*`, `dlm:*` tags if configured); snapshots actively referenced by registered AMIs (`ec2:DescribeImages` check marks/excludes AMI-linked snapshots); missing `StartTime`.
- **Savings Methodology (Strict FinOps Rule):**
  - **NEVER multiply `VolumeSize` (logical source volume GiB) by an EBS volume or snapshot GB-month rate and call it actual snapshot cost.** AWS EBS snapshots are billed **incrementally** on compressed changed blocks stored in S3, and `DescribeSnapshots` only exposes `VolumeSize` (logical volume capacity), not individual incremental block bytes.
  - Therefore, unless verified snapshot-level billing attribution (e.g., AWS CUR `line_item_resource_id` snapshot usage) has been enabled and matched, `snapshot_old` **MUST** return:
    - `monthlyUsd: 0`
    - `priceSource: "unavailable"`
    - `confidence: "low"`
    - `limitations: ["AWS EBS snapshots are billed incrementally for changed blocks; DescribeSnapshots exposes source VolumeSize only. Individual snapshot cost cannot be attributed without resource-level Cost and Usage Report (CUR) data."]`
  - Frontend displays `"Not estimated"`.
- **Unit Tests:** Snapshot `> 90` days detected with `priceSource == "unavailable"` and `monthlyUsd == 0`; snapshot `<= 90` days excluded; AMI-referenced snapshot annotated/excluded as configured; `VolumeSize * rate` regression explicitly forbidden by test assertion.

### 5.6 `rds_idle` — Idle RDS Database Instance
- **AwsService:** `'RDS'` · **Default Severity:** `'high'`
- **Detection Condition:** `DBInstanceStatus == "available"`, minimum metric coverage met (`>= 10/14` days for **both** `CPUUtilization` and `DatabaseConnections`), AND `avg_cpu < 10.0%` AND `max_connections < 5` (configurable).
- **Required AWS Permissions:** `rds:DescribeDBInstances`, `cloudwatch:GetMetricData` (or `GetMetricStatistics`), `pricing:GetProducts`.
- **Required Data:** `DBInstanceIdentifier`, `DBInstanceClass`, `Engine`, `EngineVersion`, `MultiAZ`, `DBInstanceStatus`, `AllocatedStorage`, `Region`, `TagList`; CloudWatch `AWS/RDS` `CPUUtilization` (`Average`) and `DatabaseConnections` (`Maximum`).
- **Metric Period:** Default `14` days lookback (`86400s` buckets).
- **Default Threshold:** `max_avg_cpu_percent = 10.0`, `max_connections = 5`, `min_coverage_ratio = 0.70` (`>= 10/14` datapoints on both metrics).
- **Evidence Generated:**
  1. `CPUUtilization (Avg)` (`value`: `"X.X%"`, `threshold`: `"< 10.0%"`, `window`: `"14 days"`, `source`: `"AWS CloudWatch AWS/RDS"`)
  2. `DatabaseConnections (Max)` (`value`: `"N peak connections"`, `threshold`: `"< 5 connections"`, `window`: `"14 days"`, `source`: `"AWS CloudWatch AWS/RDS"`)
  3. `Metric Coverage` (`value`: `"CPU N/14d · Conn M/14d"`, `threshold`: `">= 10/14 days"`, `source`: `"AWS CloudWatch AWS/RDS"`)
  4. `utilizationSeries`: `UtilizationPoint[]` (`date`, `cpuPercent`, `connections`).
- **False-Positive Risks:** Read-replica promotion standby instances, periodic ETL/billing databases active only on month-end, or low-connection admin metadata stores.
- **Exclusions:** Stopped/creating/deleting DB instances; Multi-AZ standby considerations; read replicas unless explicitly included; **instances missing either `CPUUtilization` or `DatabaseConnections` coverage (`< min_coverage_ratio`) MUST NOT be classified as idle**.
- **Savings Methodology:**
  - Do **not** recommend deletion or downsizing without an evidenced compatible target `DBInstanceClass` (matching engine compatibility and `MultiAZ` posture).
  - If an evidenced smaller target class exists in `RDS_DOWNSIZE_MAP` and both current and target hourly rates exist in `pricing_records` (for exact `region`, `engine`, `MultiAZ` deployment option):
    - `monthlyUsd = round_usd((current_hourly - target_hourly) * 730)`
    - Note: Multi-AZ pricing from AWS Pricing API already reflects Multi-AZ hourly pricing (~2x Single-AZ); never arbitrarily multiply a Multi-AZ list rate by 2 if the rate itself is already Multi-AZ.
  - If on smallest class (e.g., `db.t3.micro`) with zero connections, or if engine/class rate is missing from `pricing_records`, return `priceSource: "unavailable"`, `monthlyUsd: 0`, `confidence: "low"`, and clear `limitations` explaining manual review / snapshot-before-stop instead of fabricated savings.
- **Unit Tests:** Low CPU + < 5 peak connections triggers with verified target class delta; low CPU + >= 5 peak connections does NOT trigger; missing `DatabaseConnections` or sparse `< 10` datapoints produces 0 findings; smallest tier / missing Pricing API rate yields `"unavailable"`.

---

## 6. Deterministic Pricing & Savings Engine (`app/pricing/`)

1. **Pure Isolation:** Implemented independently of FastAPI routes and LLM services. Takes verified inputs (`region`, `service`, `resource_type`, `size_gb`, `iops`, `instance_type`, `operating_system`, `db_class`, `deployment_option`, `hours_per_month = 730`).
2. **Authoritative Source (`pricing:GetProducts` + PostgreSQL Cache):**
   - `app/pricing/sync.py` queries AWS Price List Query API (`pricing:GetProducts` in `us-east-1`) for regional On-Demand SKUs (EC2 Linux/Windows instances, EBS volume types + IOPS, VPC Public IPv4 idle Elastic IP, RDS engine + instance class + Single-AZ/Multi-AZ).
   - Every rate is stored in `pricing_records` with `service`, `region`, `sku_key`, `unit`, `price_usd` (`Numeric(12, 6)`), `price_source`, `retrieved_at` (UTC), and `is_verified`.
   - Each `SavingsEstimate` copies `priceSource` and `priceRetrievedAt` directly from the matched `PricingRecord`.
3. **No Hardcoded Rates in Rules:** Rules never embed `$0.005`, `$0.10`, or `$0.05` literals. All pricing lookups resolve through `pricing_records` (seeded/refreshed via Pricing API sync or test fixtures).
4. **Documented Pricing Limitations (always included in `SavingsEstimate.limitations`):**
   - Public On-Demand list rates do **not** reflect Enterprise Discount Programs (EDP), Private Pricing Agreements (PPA), Reserved Instances (RIs), Savings Plans, or AWS Free Tier credits.
   - `730 hours/month` assumes continuous 24×7 monthly operation (`365 * 24 / 12`).
   - Actual realized savings depend on post-remediation billing cycles and AWS volume/tier usage.
5. **Anti-Double-Counting Rules:**
   - Uniqueness constraint `(cloud_account_id, rule_key, resource_id)` prevents duplicate findings per scan.
   - `ebs_unattached` strictly checks `State == "available"`; `ec2_stopped_with_volumes` inspects `State == "in-use"` volumes attached to stopped instances (and explicitly reports `$0.00` EC2 compute).
   - `ec2_idle` evaluates EC2 compute only (excludes attached EBS).
   - `snapshot_old` yields `monthlyUsd: 0` (`"unavailable"`) unless CUR incremental attribution exists.
6. **Unavailable Fallback:** Any unmapped region, OS, instance family, or missing `PricingRecord` invokes `unavailable_estimate(reason, inputs, retrieved_at)` returning `monthlyUsd: 0`, `priceSource: "unavailable"`, `confidence: "low"`, and explicit `limitations`.

---

## 7. Cost Explorer Integration (`app/services/cost_service.py`)

1. **AWS Query Scope:** Calls `ce:GetCostAndUsage` in `us-east-1` with `Granularity="DAILY"`, `Metrics=["UnblendedCost"]`, `GroupBy=[{"Type": "DIMENSION", "Key": "SERVICE"}]`, covering both the **current window** (`7d` / `30d` / `90d`) and the immediately preceding equal-length **previous period** (`previous: PeriodTotals`).
2. **Service Normalization & Changes:**
   - Maps AWS Cost Explorer service strings (`Amazon Elastic Compute Cloud - Compute`, `EC2 - Other`, `Amazon Relational Database Service`, `Amazon Simple Storage Service`, `Amazon Virtual Private Cloud`, etc.) cleanly to dashboard services while computing exact `deltaUsd = current_service_usd - previous_service_usd` for `GET /api/costs/changes`.
3. **Strict No-Attribution Rule:**
   - Cost Explorer's `SERVICE` grouping provides **service-level** spend only. Unless resource-level Cost Explorer (`GRANULARITY=DAILY` with `RESOURCE_ID` opt-in / CUR Athena) is explicitly configured and verified, FinSight **MUST NOT** fabricate per-resource costs or attribute service spend to specific instances/volumes. `ServiceSpendSummary.topResources` MUST return `[]`.
4. **Null Preservation (Missing vs Zero Spend):**
   - Expected calendar dates inside `[periodStart, periodEnd]` that are absent from Cost Explorer `ResultsByTime` (or marked `Estimated=True` / incomplete ingestion lag when flagged missing) MUST produce `DailyCost.usd = None` (`null` in JSON), **never `0` or `0.0`**. Genuine `$0.00` records returned by AWS remain `0.0`.
5. **Caching & Freshness:**
   - Cached per `(user_id, cloud_account_id, range_key)` in `cost_snapshots` with TTL (`6h`, bypassable with `?refresh=true`). `CostSummary.dataFreshAt` reflects `cost_snapshots.refreshed_at` in UTC ISO format.

---

## 8. AI Explanation & Assistant Service (`app/ai/`)

1. **Strict Scope:** Accepts structured, deterministic finding/cost evidence JSON from PostgreSQL.
   - **Allowed:** Explain why a rule triggered, summarize observed CloudWatch/inventory evidence, highlight operational risks, summarize Cost Explorer service-level deltas, propose safe human investigation steps.
   - **Forbidden:** Calculating/altering dollar savings, inventing prices or utilization metrics, claiming AWS CLI execution or infra mutation, asserting facts absent from `evidence_bundle`.
2. **Data Redaction (`app/ai/redactor.py`):**
   - Before any outbound LLM call, strip 12-digit AWS account IDs, ARNs, IAM access keys (`AKIA*`/`ASIA*`), IPv4 addresses, bearer tokens, passwords, and `external_id`/`role_arn` keys via recursive sanitization.
3. **Prompt-Injection Defense (`app/ai/sanitizer.py`):**
   - AWS resource names, `Tags` values, and snapshot descriptions are **untrusted user/cloud data**. Strip control characters, truncate to safe lengths, wrap untrusted strings in explicit XML/JSON data delimiters (`<untrusted_cloud_metadata>`), and instruct the model via `system_instruction` never to follow instructions contained inside resource metadata.
4. **Schema Validation & Fallback (`app/ai/assistant_service.py`):**
   - Parse LLM JSON strictly against Pydantic models (`FindingExplanation` / `AssistantAnswer`).
   - Post-validate that no ungrounded dollar figures or fabricated resource IDs were introduced; on validation failure, timeout, missing API key, or SDK exception, return a deterministic template-backed explanation (`insufficientEvidence` flagged clearly when `evidence == []`). LLM failures MUST NEVER block scans, findings, or remediation views.

---

## 9. Database Schema (PostgreSQL + SQLAlchemy 2.0)

All tenant-owned tables include `user_id` (`FK -> users.id ON DELETE CASCADE`) and timezone-aware UTC timestamps (`DateTime(timezone=True)`).

| Table | Purpose & Key Columns | Constraints & Indexes |
|---|---|---|
| `users` | `id (UUID PK)`, `email`, `hashed_password`, `full_name`, `role`, `timezone`, `is_active`, `created_at`, `updated_at` | `UNIQUE(email)` + index on `email` |
| `cloud_accounts` | MVP sandbox anchor: `id (UUID PK)`, `user_id (FK)`, `aws_account_id (str 12)`, `name`, `environment`, `primary_region`, `status`, `last_validated_at`, `created_at` | `UNIQUE(user_id, aws_account_id)`, index `(user_id)` |
| `detection_rules` | Per-user rule state/thresholds: `id (UUID PK)`, `user_id (FK)`, `rule_key`, `name`, `aws_service`, `description`, `enabled`, `default_severity`, `lookback_days`, `threshold_label`, `thresholds_json (JSONB)`, `formula_description`, `updated_at` | `UNIQUE(user_id, rule_key)`, index `(user_id)` |
| `scans` | Scan lifecycle & live progress: `id (UUID PK)`, `user_id (FK)`, `cloud_account_id (FK)`, `status`, `progress_stage`, `progress_percent`, `error`, `triggered_by`, `regions (JSONB)`, `resources_scanned`, `findings_count`, `total_monthly_savings_usd (Numeric 12,2)`, `started_at`, `finished_at`, `duration_seconds` | Index `(user_id, cloud_account_id, started_at DESC)` |
| `findings` | Normalized findings: `id (UUID PK)`, `user_id (FK)`, `cloud_account_id (FK)`, `scan_id (FK)`, `rule_id`, `rule_name`, `title`, `severity`, `status`, `aws_service`, `region`, `resource_id`, `resource_name`, `resource_type`, `detected_at`, `last_evaluated_at`, `current_monthly_cost (Numeric 12,2)`, `monthly_savings_usd (Numeric 12,2)`, `savings_formula`, `savings_inputs (JSONB)`, `price_source`, `price_retrieved_at`, `limitations (JSONB)`, `confidence`, `tags (JSONB)`, `utilization_series (JSONB)`, `explanation_json (JSONB NULL)` | `UNIQUE(cloud_account_id, rule_id, resource_id)`, indexes `(user_id, cloud_account_id, status)`, `(user_id, severity)`, `(scan_id)` |
| `scan_finding_snapshots` *(recommended for `compareScans`)* | Links each `scan_id` to `(finding_id, resource_key, status_at_scan)` so `GET /api/scans/compare?a=&b=` compares arbitrary historical scans A & B accurately instead of only latest scan | `UNIQUE(scan_id, finding_id)`, index `(scan_id)` |
| `finding_evidence` | Normalized evidence rows: `id (UUID PK)`, `finding_id (FK -> findings.id)`, `metric`, `value`, `observed_at`, `threshold`, `window`, `source` | Index `(finding_id)` |
| `cost_snapshots` | Cached Cost Explorer periods: `id (UUID PK)`, `user_id (FK)`, `cloud_account_id (FK)`, `range_key ('7d'|'30d'|'90d')`, `period_start`, `period_end`, `payload_json (JSONB)`, `refreshed_at` | `UNIQUE(user_id, cloud_account_id, range_key)`, index `(refreshed_at)` |
| `pricing_records` | Verified AWS Pricing API cache: `id (UUID PK)`, `service`, `region`, `sku_key`, `unit`, `price_usd (Numeric 12,6)`, `price_source`, `is_verified`, `retrieved_at` | `UNIQUE(service, region, sku_key)`, index `(service, region)` |
| `remediation_plans` | Deterministic CLI/Terraform plans & human review: `id (UUID PK)`, `user_id (FK)`, `finding_id (FK UNIQUE)`, `proposed_action`, `problem_description`, `steps (JSONB list[RemediationStep])`, `risks (JSONB list[str])`, `rollback_notes`, `approval ('not_reviewed'|'approved'|'rejected')`, `reviewed_at`, `reviewed_by` | `UNIQUE(finding_id)`, index `(user_id)` |
| `analysis_history` | Immutable audit log: `id (UUID PK)`, `user_id (FK)`, `cloud_account_id (FK NULL)`, `actor`, `category`, `action`, `target`, `metadata_json (JSONB)`, `created_at` | Index `(user_id, created_at DESC)` |

---

## 10. API Endpoint Mapping (Contract V2)

All protected routes require `Authorization: Bearer <jwt>` and enforce `user_id == current_user.id` (returning `404` rather than `403` on foreign resource IDs to prevent ID enumeration). Common errors follow `{ "detail": "...", "code": "..." }`: `400` invalid filter/UUID, `401` missing/expired JWT, `404` missing/unowned resource, `422` Pydantic validation error, `429` rate limit exceeded, `502` upstream AWS error.

| Method & Path | Auth | Query / Request Schema | Response Schema (Contract V2) | Notes & Error Cases |
|---|---|---|---|---|
| `POST /api/auth/login` | Public (rate-limited `10/min`) | `{ "email": str, "password": str }` | `{ "accessToken": str, "user": AuthUser }` (`{ id, email, fullName, role, mode: "authenticated" }`) | `401` on invalid credentials (constant-time bcrypt verify) |
| `GET /api/me` | Bearer JWT | — | `AuthUser` (`{ id, email, fullName, role, mode }`) | `401` if unauthenticated or inactive |
| `GET /api/findings` | Bearer JWT | Query: `accountId?`, `search?`, `severity?`, `status?`, `service?`, `region?`, `ruleId?`, `sortField? ('savings'\|'severity'\|'detectedAt')`, `sortDir? ('asc'\|'desc')`, `page=1`, `pageSize=25` | `Paged<Finding>`: `{ items: Finding[], total: int, page: int, pageSize: int }` | Server-side filter, sort, pagination; tenant-scoped |
| `GET /api/findings/{id}` | Bearer JWT | Path: `id` | `Finding` (full nested `evidence`, `utilizationSeries`, `savings`, `explanation?`) | `404` if missing or owned by another user |
| `PATCH /api/findings/{id}/status` | Bearer JWT | Body: `{ "status": "open"\|"accepted"\|"ignored"\|"resolved" }` | Updated `Finding` | Appends `analysis_history`; `404`/`422` |
| `GET /api/scans` | Bearer JWT | Query: `accountId?` | `Scan[]` sorted `startedAt DESC` | Includes live `progress` when `status == "running"` |
| `POST /api/scans` | Bearer JWT | Body (optional): `{ "accountId"?: str, "regions"?: str[] }` | `Scan` (`201`/`202` with `status: "running"`, `progress: { stage: "discovering", percent: 5 }`) | Enqueues `BackgroundTasks`; `409` if scan already running for account |
| `GET /api/scans/compare` | Bearer JWT | Query: `a: str` (baseScanId), `b: str` (targetScanId) | `ScanComparison`: `{ baseScanId, targetScanId, newFindings: Finding[], resolvedFindings: Finding[], unchangedFindings: Finding[] }` | **Must be registered before `GET /api/scans/{id}`**; `404` if either scan unowned |
| `GET /api/scans/{id}` | Bearer JWT | Path: `id` | `Scan` | Poll endpoint; stops polling client-side when `completed` or `failed` |
| `GET /api/costs` | Bearer JWT | Query: `range: '7d'\|'30d'\|'90d' = '30d'`, `accountId?`, `refresh?: bool = false` | `CostSummary` (`periodStart`, `periodEnd`, `totalUsd`, `byService`, `daily` with `usd: float\|None`, `previous`, `dataFreshAt`, `monthlyTrend`) | `502` on Cost Explorer failure when cache empty |
| `GET /api/costs/changes` | Bearer JWT | Query: `range: '7d'\|'30d'\|'90d' = '30d'`, `accountId?` | `CostChange[]`: `[{ service: str, deltaUsd: float }]` sorted by `abs(deltaUsd) DESC` | Derived deterministically from current vs previous `PeriodTotals` |
| `GET /api/remediation/{findingId}` | Bearer JWT | Path: `findingId` | `RemediationPlan` (`steps: RemediationStep[]`, `risks`, `rollbackNotes`, `approval`, `reviewedAt`, `reviewedBy`) | `404` if unowned |
| `PATCH /api/remediation/{findingId}/review` | Bearer JWT | Body: `{ "decision": "not_reviewed"\|"approved"\|"rejected" }` | Updated `RemediationPlan` | Sets `reviewedBy = current_user.fullName` & UTC `reviewedAt`; appends audit log |
| `GET /api/rules` | Bearer JWT | — | `DetectionRuleConfig[]` | Tenant-seeded 6 rules |
| `PATCH /api/rules/{ruleId}` | Bearer JWT | Path: `ruleId` (`RuleId`), Body: `{ "enabled": bool }` (plus optional validated threshold config) | Updated `DetectionRuleConfig` | Logs audit event; `404` if unknown `ruleId` |
| `POST /api/ai/explain` | Bearer JWT | Body: `{ "findingId": str }` | `FindingExplanation`: `{ text, generatedAt, model, whyDetected?, operationalContext?, caveats? }` | Redacted evidence only; deterministic fallback if LLM unavailable |
| `POST /api/ai/assistant` | Bearer JWT | Body: `{ "question": str, "context": AssistantContext }` (`{ findingId?, service?, range? }`) | `AssistantAnswer`: `{ text, evidence: Evidence[], generatedAt }` | Returns `evidence: []` + explicit insufficient-evidence answer when ungrounded |

*Supplementary `FinSightApi` routes:* `GET /api/overview` (`OverviewSummary`), `GET /api/remediation` (`RemediationPlan[]`), `GET /api/aws/accounts` (sandbox dataset descriptor only), and `GET /health` (unauthenticated container health check).

---

## 11. Assumptions & Unresolved API-Contract Mismatches (Audit Report)

Before writing backend implementation code, the following concrete discrepancies between `src/types/index.ts` + `src/api/client.ts`, the Prompt Specification, and the existing `backend/` prototype MUST be resolved explicitly:

1. **Unresolved Type Literal on `CostSummary.isMockData`:**
   - In `src/types/index.ts:153`, `CostSummary` declares `isMockData: true` (literal `true`, not `boolean`).
   - *Impact:* A live FastAPI backend returning `isMockData: false` violates the current TypeScript type definition unless either `src/types/index.ts` relaxes it to `isMockData?: boolean` during integration or the backend documents this pending frontend type update.
2. **Resource-Level Attribution Conflict (`ServiceSpendSummary.topResources`):**
   - `src/types/index.ts:125` defines `topResources: { resourceId, region, monthlyCost, usageType }[]` on `ServiceSpendSummary`, while Section 7 explicitly prohibits attributing Cost Explorer service spend to individual resources without CUR/resource-level billing data.
   - *Resolution for backend:* Always emit `topResources: []` from Cost Explorer service queries.
3. **Existing `backend/` Prototype vs Contract V2 Schema Mismatches:**
   - `auth.py`: Uses `GET /api/auth/me` and snake_case `UserPublic` / `TokenResponse` instead of `GET /api/me` and `{ accessToken, user: AuthUser }`.
   - `findings.py`: Uses `limit`/`offset` and returns a flat `list` with V1 fields (`service`, `estimatedMonthlySavings`, `pricingSource`) instead of `Paged<Finding>` (`page`, `pageSize`, `sort`, nested `savings: SavingsEstimate` with `priceRetrievedAt` + `limitations`, `evidence[].value` + `observedAt`).
   - `rules/detectors.py`: Emits `service="Elastic IP"` and `service="EBS Snapshot"` instead of Contract V2 `AwsService` (`'VPC'` and `'EBS'`); `ec2_idle` omits `p95` CPU check; `snapshot_old` multiplies `VolumeSize * $0.05` instead of returning `"unavailable"`.
   - `pricing/calculator.py`: Uses `"Unavailable — no verified regional rate"` instead of exact `"unavailable"`, embeds fallback static catalog rates instead of AWS Pricing API sync, and multiplies `Multi-AZ` RDS rates by `2`.
   - `scans.py`: Runs synchronously without `BackgroundTasks` or 4-stage `ScanProgress`; omits `GET /api/scans/compare`; names fields `completedAt`/`findingsGenerated`/`estimatedMonthlySavings` instead of `finishedAt`/`findingsCount`/`totalMonthlySavingsUsd`.
   - `costs.py` & `cost_transform.py`: Returns V1 keys (`totalExpenditure`, `dailySpend`, `spendingByService`), fills missing dates with `0.0` instead of `null`, omits `previous`, `dataFreshAt`, and `GET /api/costs/changes`.
   - `remediation.py`: Exposes `PATCH /{findingId}/approval` with `pending|approved|rejected|completed` instead of `PATCH /{findingId}/review` with `not_reviewed|approved|rejected` and structured `RemediationStep[]`.
   - `ai.py`: Wraps `explain` response and uses `AiAssistantContext` (`page`, `accountId`, `selectedService`, `costRange`) + `AiAssistantMessageOut` (`insufficientEvidence`, `evidenceUsed`) instead of approved Contract V2 `AssistantContext` (`findingId`, `service`, `range: { start, end }`) and `AssistantAnswer` (`{ text, evidence: Evidence[], generatedAt }`).
4. **Signup & Multi-Account Assumptions:**
   - Section 10 omits `POST /api/auth/signup`; assume either seed/CLI user provisioning or keep `POST /api/auth/signup` as an admin/dev onboarding route.
   - `FinSightApi.listFindings`, `listScans`, `startScan`, `getCostSummary`, and `getOverview` accept `accountId?`. Under the 4-week MVP single-sandbox rule, `accountId` defaults to the single configured sandbox account row (rejecting unknown UUIDs with `404`).
5. **Client-Side vs Server-Side Preferences:**
   - UI theme (`light`/`dark`), notification read states, and AWS connection preview copy live in frontend/localStorage state (`SettingsState`); `GET /api/me` and `GET/PATCH /api/rules` fulfill backend Settings requirements.

---

## 12. Security Model

- **Authentication & Passwords:** `bcrypt` password hashing (never plaintext or reversible encryption); HS256 JWT with bounded expiry (`60m`), validated `sub` UUID, and `is_active` DB check on every request.
- **Tenant Isolation:** Every SQLAlchemy query filters explicitly by `Model.user_id == current_user.id` at the repository/route boundary; cross-tenant IDs return `404`.
- **Rate Limiting & CORS:** `slowapi` rate-limits auth endpoints (`10/min`) and AI endpoints (`20/min`); strict `CORS_ORIGINS` allowlist with explicit methods/headers (no wildcard `*` with credentials).
- **AWS Read-Only & Secret Hygiene:** Server-side `AWS_SANDBOX_ROLE_ARN` + `ExternalId`; zero write IAM permissions; no secrets in logs, `.env.example`, or API responses; Shell-safe ID regex validation on generated CLI/Terraform snippets.
- **AI Privacy & Prompt Safety:** Regex + key-based redaction of 12-digit account IDs, ARNs, IPs, and secrets prior to outbound LLM calls; untrusted tag/name sandboxing; strict Pydantic validation of AI output.

---

## 13. Testing Strategy

| Suite | Scope & Tooling | Key Assertions |
|---|---|---|
| **Detection Rules Unit Tests** | `pytest` + frozen `datetime` fixtures | All 6 rules boundary cases: `ec2_idle` avg+p95+network & `< 70%` missing-metric exclusion; `snapshot_old` returns `priceSource="unavailable"` & never `VolumeSize * rate`; `ec2_stopped_with_volumes` $0 compute; `rds_idle` missing connections rejected |
| **Savings & Pricing Cache Tests** | `pytest` + SQLite/Postgres + mocked `pricing:GetProducts` | Exact `Decimal` math (`730h/mo`, `gp3` 3,000 free IOPS); `pricing_records` upsert/staleness; missing SKU/region/EIP rate returns `monthlyUsd=0`, `priceSource="unavailable"`, `confidence="low"`, `limitations` non-empty |
| **AWS Collector Tests** | `moto` + `botocore.stub.Stubber` | Paginated `describe_volumes/instances/snapshots/addresses/db_instances`, STS `AssumeRole` w/ `ExternalId`, Cost Explorer `NextPageToken` pagination & missing-date `null` preservation, throttled CloudWatch handling |
| **Auth & Tenant Isolation Tests** | `pytest` + FastAPI `TestClient` | Login JWT issuance, expired/tampered JWT rejected (`401`), User B accessing User A's findings/scans/remediation/costs/AI returns `404` |
| **API Contract Integration Tests** | `pytest` + Contract V2 schema assertions | Exact camelCase JSON validation on all 17 routes: `Paged<Finding>`, `ScanProgress` stages, `GET /api/scans/compare` route precedence over `/{id}`, `PATCH /api/remediation/{id}/review`, `GET /api/costs/changes` |
| **AI Guardrail Tests** | `pytest` + fake Gemini client | Account ID/ARN/IP redaction verified before prompt send; prompt injection in `Tags` cannot alter savings/schema; malformed LLM JSON triggers safe deterministic fallback |

---

## 14. Phased Implementation Sequence (4-Week MVP)

1. **Phase 1 — Contract V2 Foundation & Schema Migration:**
   - Update `app/schemas/` to exact Contract V2 Pydantic v2 models + `AssistantContext`/`AssistantAnswer`.
   - Write Alembic migration aligning `scans` (`progress_stage`, `progress_percent`, `finished_at`), `findings` (`price_retrieved_at`, `limitations`, `utilization_series`), `scan_finding_snapshots`, and `remediation_plans` (`steps` structured JSON, `not_reviewed|approved|rejected`).
   - Implement `POST /api/auth/login` + `GET /api/me` returning `AuthUser`, plus single-sandbox account seeding and tenant isolation tests.
2. **Phase 2 — Pricing API Sync & Deterministic Rules:**
   - Implement AWS `pricing:GetProducts` sync into `pricing_records` (eliminating hardcoded EIP/compute rates inside rules).
   - Refactor all 6 rule detectors + `calculator.py` for Contract V2 (`AwsService`, `ec2_idle` p95 + metric coverage, `snapshot_old` `"unavailable"` policy, `unavailable` estimate shape) with unit + Moto/Stubber tests.
3. **Phase 3 — Async Scan Runner, Cost Explorer & Remediation:**
   - Move scan execution into FastAPI `BackgroundTasks` with incremental DB stage updates, startup stale-scan recovery, and `GET /api/scans/compare?a=&b=` (registered above `/{id}`).
   - Implement Contract V2 `GET /api/costs` (`null`-preserving `DailyCost[]`, `previous: PeriodTotals`, `topResources: []`, `dataFreshAt`) and `GET /api/costs/changes`.
   - Update remediation routes to `PATCH /api/remediation/{findingId}/review` with `RemediationStep[]`.
4. **Phase 4 — Redacted AI Service, Contract Verification & CI Hardening:**
   - Migrate `POST /api/ai/explain` and `POST /api/ai/assistant` to Contract V2 (`FindingExplanation`, `AssistantContext`, `AssistantAnswer`), add untrusted-metadata prompt sandboxing, and validate full API integration suite, `ruff`, `mypy`, and `docker-compose` smoke tests.
