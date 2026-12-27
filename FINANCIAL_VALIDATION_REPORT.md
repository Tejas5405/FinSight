# FinSight — Financial Validation Report (Phase 4)

**Validation Scope:** Deterministic pricing catalog queries, unit-rate caching, monthly savings formulas, rounding precision, missing-data handling, Cost Explorer aggregation, and AI numeric grounding.  
**Core Principle:** *All monetary figures are computed deterministically on the backend using Decimal arithmetic (`730 hours/month`, `ROUND_HALF_UP`). Missing prices or telemetry return `unavailable` (`$0.00`) or `null` — never fabricated estimates.*

---

## 1. Rule-by-Rule Pricing & Savings Verification

| Rule ID | Formula / Basis | Pricing Lookup Safeguards | Verification Status |
| --- | --- | --- | --- |
| `ebs_unattached` | `(size_gb × storage_rate) + (billable_iops × iops_rate)` (`gp3`: IOPS > 3000; `io1`/`io2`: all provisioned IOPS) | Returns `unavailable` (`$0.00`) if storage or IOPS rate missing. **Phase 4 update:** `gp3` findings now explicitly disclose that provisioned throughput >125 MB/s is not collected from `DescribeVolumes` and is excluded. | **Verified** |
| `eip_unassociated` | `hourly_ipv4_rate × 730 hrs/mo` | Uses VPC Public IPv4 idle rate from Pricing API cache; returns `unavailable` if absent. | **Verified** |
| `ec2_idle` | `current_hourly × 730` (idle) or `max(0, current - target) × 730` (rightsizing) | Filters `tenancy="Shared"` to prevent Dedicated Host Windows BYOL mismatches; Linux uses `licenseModel="No License required"`. Missing CloudWatch CPU buckets prevent flagging. | **Verified** |
| `ec2_stopped_with_volumes` | Compute explicitly `$0.00/mo`; ongoing attached EBS storage priced separately using `compute_ebs_volume_monthly_cost` | Never attributes running EC2 compute savings to a stopped instance. | **Verified** |
| `snapshot_old` | Strictly `unavailable` (`$0.00/mo`) | **Never fabricates** `VolumeSize × $0.05` because EBS snapshots are incremental and AWS does not expose per-snapshot delta bytes via `DescribeSnapshots`. | **Verified** |
| `rds_idle` | `max(0, current_hourly - target_hourly) × 730` (with Multi-AZ rate fetched directly) | Maps PostgreSQL/MySQL/MariaDB/Aurora to `"No license required"` and SQL Server/Oracle to `"License included"`. Multi-AZ rates are **not** double-multiplied because AWS Pricing API already reflects Multi-AZ standby pricing. | **Verified** |

---

## 2. Documented Design Note: Rightsizing Step Sizes

`RDS_DOWNSIZE_MAP` and `EC2_DOWNSIZE_MAP` in `backend/app/pricing/calculator.py` include two 4× step-downs (`db.r6g.2xlarge -> db.r6g.large` and `r6i.2xlarge -> r6i.large`) alongside 2× step-downs (e.g., `m6i.2xlarge -> m6i.xlarge`).

- **Decision in Phase 4:** Preserved unchanged because existing unit tests (`test_pricing_and_savings.py`) explicitly lock the `db.r6g.2xlarge -> db.r6g.large` calculation (`$1,051.20/mo`).
- **Recommendation:** If stricter single-step (`2xlarge -> xlarge`) rightsizing policies are desired in a future release, update the maps, rule explanations, and regression fixtures together with explicit product sign-off.

---

## 3. Cost Explorer & Missing Data Integrity

- Missing calendar dates in Cost Explorer responses remain `null` (`No data`) in both backend responses and frontend charts — **never coerced to `$0.00`**.
- `topResources` remains `[]` because Cost Explorer `GetCostAndUsage` does not provide per-resource billing attribution without AWS Cost and Usage Reports (CUR).
- Partial AWS region failures during scans **no longer** falsely mark existing open findings in failed regions as `resolved` (verified by `test_partial_region_scan_does_not_falsely_resolve_failed_region_findings`).

---

## 4. AI Output Financial Grounding

`backend/app/ai/sanitizer.py` enforces a deterministic post-generation check:
- Rejects fabricated or altered dollar figures written as `$<amt>`, `USD <amt>`, `<amt> USD`, or `<amt> dollar(s)` outside a `±$0.02` tolerance of verified evidence bundle values.
- Rejects both active-voice and passive-voice claims asserting infrastructure modifications (`"i have deleted"`, `"has been deleted"`, `"was terminated"`, `"has been modified"`, etc.).

---

## 5. Known Pricing Disclaimers (Surfaced to Users)

- Public On-Demand list rates do **not** reflect Enterprise Discount Programs (EDP), Reserved Instances (RIs), Savings Plans, or AWS Free Tier credits.
- Monthly estimates assume continuous `730 hours/month` operation.
- Provisioned `gp3` throughput above the `125 MB/s` baseline is excluded because `DescribeVolumes` does not report throughput.
- Snapshot savings remain `unavailable` until CUR/EBS direct API billing data is integrated.
- Potential savings are **estimates**, not guaranteed or realized savings.

---

## 6. Test Evidence

- `backend/tests/test_pricing_and_savings.py` — 4/4 passed.
- `backend/tests/test_rules_unit.py` — 6/6 passed.
- `backend/tests/test_phase4_production_readiness.py` — 9/9 passed (including `gp3` disclosure, partial-region finding safety, and AI `USD`/`dollars` rejection).
- `src/lib/savings.test.ts` & `src/api/http.test.ts` — 16/16 passed.
