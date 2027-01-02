# FinSight — Database Design

This document describes the relational schema defined in `backend/app/models/tables.py` (SQLAlchemy 2.0) and managed via Alembic migrations in `backend/alembic/versions/`.

- **Target Production Engine:** PostgreSQL 16 (`postgresql+psycopg://...`)
- **Automated Test Engine:** SQLite (compatible column types via SQLAlchemy `Uuid`, `JSON`, `Numeric`, `DateTime(timezone=True)`)
- **Migrations:**
  - `0001_initial_schema.py` — Core user, rule, scan, finding, evidence, cost snapshot, pricing, remediation, and audit tables
  - `0002_scan_finding_snapshots.py` — Historical `scan_finding_snapshots` join table enabling accurate scan-to-scan diffs
  - `0003_auth_settings_queue.py` — Auth, settings, and scan-queue columns
  - `0004_encrypt_totp_secrets.py` — Encrypted TOTP secret storage
  - `0005_google_sub.py` — Unique nullable `users.google_sub`; `hashed_password` becomes nullable
  - `0006_session_version_and_indexes.py` — `users.token_version` plus findings/scans indexes

---

## Entity-Relationship Diagram

```mermaid
erDiagram
  users ||--o{ detection_rules : configures
  users ||--o{ scans : initiates
  users ||--o{ findings : owns
  users ||--o{ cost_snapshots : caches
  users ||--o{ remediation_plans : reviews
  users ||--o{ analysis_history : records

  scans ||--o{ findings : detects
  scans ||--o{ scan_finding_snapshots : captures
  findings ||--o{ scan_finding_snapshots : referenced_in
  findings ||--o{ finding_evidence : supported_by
  findings ||--o| remediation_plans : has_plan

  pricing_records {
    uuid id PK
    string service
    string region
    string sku_key
    decimal price_usd
  }
```

---

## Table Reference (10 Tables)

### 1. `users`
Authenticated operator accounts using hashed passwords (`hashed_password`). Single-factor cookie auth in MVP (no MFA columns yet).
- **Columns:** `id (UUID PK)`, `email (String(320), unique, indexed)`, `hashed_password`, `full_name`, `role`, `timezone`, `is_active`, `created_at`, `updated_at`.
- **Cascade:** Deleting a user cascades to owned `detection_rules`, `scans`, `findings`, `cost_snapshots`, `remediation_plans`, and `analysis_history`.

### 2. `detection_rules`
Per-user toggle state and deterministic threshold metadata for each of the 6 waste rules.
- **Columns:** `id (UUID PK)`, `user_id (FK -> users.id)`, `rule_id`, `name`, `aws_service`, `description`, `enabled`, `default_severity`, `lookback_days`, `threshold_label`, `thresholds_json (JSON)`, `formula_description`, `created_at`, `updated_at`.
- **Constraints / Indexes:** `UNIQUE(user_id, rule_id)` (`uq_detection_rule_user_rule_id`), `INDEX(user_id)`.

### 3. `scans`
Execution record for every read-only AWS discovery run.
- **Columns:** `id (UUID PK)`, `user_id (FK -> users.id)`, `account_id`, `started_at`, `finished_at (nullable)`, `duration_seconds (nullable)`, `status` (`running`, `completed`, `failed`), `progress_stage`, `progress_percent`, `error (nullable)`, `triggered_by`, `regions (JSON list)`, `resources_scanned`, `findings_count`, `total_monthly_savings_usd (Numeric(12,2))`, `created_at`, `updated_at`.
- **Indexes:** `ix_scans_user_account_started(user_id, account_id, started_at)`, `ix_scans_user_status(user_id, status)`.

### 4. `findings`
Current canonical state and deterministic savings calculation for each detected waste opportunity.
- **Columns:**
  - Identity: `id (UUID PK)`, `user_id (FK)`, `scan_id (FK -> scans.id)`, `account_id`, `rule_id`, `rule_name`, `title`, `severity`, `status` (`open`, `accepted`, `resolved`, `ignored`)
  - Resource: `aws_service`, `region`, `resource_id`, `resource_name (nullable)`, `resource_type`, `detected_at`, `current_monthly_cost (Numeric(12,2))`, `tags (JSON)`, `utilization_series (JSON)`
  - Deterministic Savings: `savings_monthly_usd (Numeric(12,2))`, `savings_formula (Text)`, `savings_inputs (JSON)`, `price_source`, `price_retrieved_at`, `savings_limitations (JSON list)`, `confidence` (`high`, `medium`, `low`)
  - Optional AI Cache: `explanation_json (JSON, nullable)`
  - Timestamps: `created_at`, `updated_at`
- **Constraints / Indexes:** `UNIQUE(user_id, account_id, rule_id, resource_id)` (`uq_user_acc_rule_res`), `ix_findings_user_account_status(user_id, account_id, status)`, `ix_findings_user_severity(user_id, severity)`, `ix_findings_scan_id(scan_id)`.

### 5. `finding_evidence`
Normalized telemetry observations attached to a finding so evidence rows can be audited and cited independently.
- **Columns:** `id (UUID PK)`, `finding_id (FK -> findings.id)`, `metric`, `value`, `observed_at`, `threshold (nullable)`, `window (nullable)`, `source (nullable)`, `created_at`.
- **Indexes:** `ix_finding_evidence_finding_id(finding_id)`.

### 6. `scan_finding_snapshots`
Point-in-time membership table linking each completed scan to the exact findings observed during that scan. Enables accurate `GET /api/scans/compare` diffs (`new`, `resolved`, `unchanged`) even after finding statuses evolve later.
- **Columns:** `id (UUID PK)`, `scan_id (FK -> scans.id)`, `finding_id (FK -> findings.id)`, `rule_id`, `resource_id`, `status_at_scan`, `savings_monthly_usd (Numeric(12,2))`, `created_at`.
- **Constraints / Indexes:** `UNIQUE(scan_id, finding_id)` (`uq_scan_finding_snapshot`), `ix_scan_finding_snapshots_scan_id(scan_id)`.

### 7. `cost_snapshots`
Cached AWS Cost Explorer summary snapshots keyed by user, account, and range (`7d`, `30d`, `90d`).
- **Columns:** `id (UUID PK)`, `user_id (FK -> users.id)`, `account_id`, `range_key`, `period_start`, `period_end`, `total_usd (Numeric(14,2))`, `by_service_json (JSON)`, `daily_json (JSON)`, `previous_json (JSON, nullable)`, `monthly_trend_json (JSON)`, `data_fresh_at`, `created_at`, `updated_at`.
- **Constraints / Indexes:** `UNIQUE(user_id, account_id, range_key)` (`uq_cost_snapshot_user_acc_range`), `ix_cost_snapshots_data_fresh_at(data_fresh_at)`.

### 8. `pricing_records`
Shared regional AWS Price List API cache reducing repeated external pricing lookups and preserving exact unit-rate timestamps.
- **Columns:** `id (UUID PK)`, `service`, `region`, `sku_key`, `unit`, `price_usd (Numeric(12,6))`, `price_source`, `is_verified (Boolean)`, `retrieved_at`, `created_at`.
- **Constraints / Indexes:** `UNIQUE(service, region, sku_key)` (`uq_pricing_service_region_sku`), `ix_pricing_records_service_region(service, region)`.

### 9. `remediation_plans`
One-to-one human-reviewed action plan associated with a finding (never executed by FinSight).
- **Columns:** `id (UUID PK)`, `user_id (FK -> users.id)`, `finding_id (FK -> findings.id, UNIQUE)`, `account_id`, `title`, `aws_service`, `resource_id`, `region`, `severity`, `monthly_savings_usd (Numeric(12,2))`, `problem_description`, `proposed_action`, `steps (JSON list)`, `risks (JSON list)`, `rollback_notes`, `approval` (`not_reviewed`, `approved`, `rejected`), `reviewed_at (nullable)`, `reviewed_by (nullable)`, `created_at`, `updated_at`.
- **Indexes:** `ix_remediation_plans_user_id(user_id)`.

### 10. `analysis_history`
Append-only operational audit trail for user actions (scans, finding status updates, remediation reviews, rule toggles).
- **Columns:** `id (UUID PK)`, `user_id (FK -> users.id)`, `account_id (nullable)`, `actor`, `category`, `action`, `target`, `metadata_json (JSON)`, `created_at`.
- **Indexes:** `ix_analysis_history_user_created(user_id, created_at)`.

---

## Design Guarantees

1. **Exact Decimal Currency:** All dollar columns use `Numeric(12, 2)` or `Numeric(14, 2)` (and `Numeric(12, 6)` for hourly unit rates) — never IEEE floating point.
2. **Idempotent Finding Upserts:** `uq_user_acc_rule_res` prevents duplicate findings for the same resource and rule across repeated scans.
3. **Immutable Historical Comparisons:** `scan_finding_snapshots` captures membership and savings at scan time so comparing older scans remains reproducible.
4. **Zero Stored AWS Credentials:** No table stores IAM access keys, secret keys, or STS session tokens.
