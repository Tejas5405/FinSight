# FinSight — Operations Runbook

## 1. Health & Readiness Endpoints

| Endpoint | Purpose | Expected Healthy Output |
| --- | --- | --- |
| `GET /health` | Container liveness & DB connectivity probe | `200 OK` — `{"status":"ok","service":"finsight-backend","environment":"...","database":"connected"}` |
| `GET /health/ready` | Non-secret readiness check (no ARNs, keys, or ExternalIds) | `200 OK` — `database="connected"`, `awsRoleConfigured=true`, `aiProviderMode`, `aiKeyConfigured` |

Returns `503 Service Unavailable` with `"database": "error"` if PostgreSQL is unreachable.

---

## 2. Structured Logging & Correlation IDs

- Backend emits structured JSON logs via `get_structured_logger` containing `request_id`, HTTP `method`, `path`, `status_code`, and `duration_ms`.
- Nginx generates and forwards `X-Request-ID` (`$request_id`).
- FastAPI sanitizes incoming `X-Request-ID` headers (`^[A-Za-z0-9._-]{1,64}$`), replacing malformed values with a fresh 12-char hex ID.
- Audit records for scans, remediation reviews, and rule changes are persisted in PostgreSQL (`analysis_history`).
- Security events are structured JSON with `event` and `user_id` only: `auth.login_failed`, `auth.rate_limited`, `auth.daily_cap`, `auth.password_changed`, `auth.password_reset`, `auth.mfa_enabled`, `auth.mfa_disabled`, `auth.google_linked`, `account.deleted`. Email and other PII stay redacted.
- Alerting: keep `SENTRY_DSN` set so unexpected 5xx and auth spikes reach Sentry, and keep the uptime workflow pinging `/health`. In Sentry, add an alert rule on `auth.login_failed` / `auth.rate_limited` log volume if you export those events.

---

## 3. Common Incident Procedures

### A. Scan Stuck in `running` State
**Cause:** Single-process worker restarted or was killed mid-scan while running inside `FastAPI BackgroundTasks`.  
**Built-in Recovery:** Triggering a new scan calls `reap_stale_running_scans(stale_minutes=SCAN_STALE_MINUTES)` (default `15` minutes), automatically marking abandoned runs as `failed` with an explanatory error message.  
**Manual Check:**
```sql
SELECT id, status, progress_stage, started_at, error
FROM scans
WHERE status = 'running'
ORDER BY started_at ASC;
```

### B. Partial Scan Failures (`scan.error` Populated)
**Cause:** One AWS region was opted out/blocked by an SCP, or individual CloudWatch `GetMetricStatistics` calls were throttled/denied.  
**System Behavior:** Valid regions finish normally and duplicate `(region, resource_id)` entries are deduplicated. Open findings belonging to failed regions are **preserved** (never falsely marked `resolved`).  
**Action:** Inspect the region/resource IDs listed in `scan.error` and warning logs, restore IAM/SCP access or wait for throttling to clear, then re-run a targeted scan.

### C. Database Connection Failures (`/health` Returns `503`)
1. Verify PostgreSQL service health and connection pool limits.
2. Check network security group / VPC routing from backend container to PostgreSQL port `5432`.
3. Confirm `DATABASE_URL` credentials have not expired or been rotated without restarting backend tasks.
4. Confirm pending migrations were applied: `alembic current` and `alembic upgrade head`.

### D. AWS Assumption Errors (`AWS_ACCOUNT_MISMATCH` / `AWS_PERMISSION_DENIED`)
1. Verify `AWS_ROLE_ARN` matches the target 12-digit AWS account ID.
2. Verify `AWS_EXTERNAL_ID` matches the IAM role trust policy `Condition.StringEquals["sts:ExternalId"]` exactly.
3. Verify the runtime host identity is listed as `Principal.AWS` in the trust policy.
4. Verify no write permissions were accidentally added to resolve the error.

### E. AI Explanations Unavailable or Rejected
- If `AI_PROVIDER=none` or Gemini API is unreachable/rate-limited, deterministic findings and savings remain 100% functional.
- If server logs show `Rejected AI output...`, the post-generation sanitizer intentionally blocked an ungrounded monetary figure or prohibited execution claim to protect financial accuracy.

---

## 4. Backup, Restore & Maintenance

Neon Free history window is **6 hours** (also the maximum) and is capped at **1 GB** of change history. Free projects can keep **1 manual snapshot**. Backup schedules are not available on Free. Sources: [Neon history window](https://neon.com/docs/postgres/backup-restore/history-window), [Neon instant restore](https://neon.com/docs/introduction/branch-restore), [Neon plans](https://neon.com/docs/introduction/plans).

### Neon restore drill (Tejas performs this)

1. In the Neon Console, open the FinSight project and note the current UTC time.
2. Optional: create the single allowed manual snapshot if one does not already exist.
3. Open **Postgres database → Backup & Restore → Restore from history**.
4. Pick a timestamp inside the 6-hour window, or restore the manual snapshot if the needed point is older than 6 hours.
5. Confirm the restore. Neon keeps the pre-restore state in a backup branch named like `{branch}_old_{restore_point}`.
6. Point a staging `DATABASE_URL` at the restored branch if you restored onto a non-production branch. Do not overwrite production unless this is a real incident.
7. Run `alembic current`, check table row counts, and confirm `GET /health/ready`.
8. If the restore is wrong, restore again from the automatic backup branch.
9. If the needed point is older than 6 hours and no snapshot exists, restore from the latest `pg_dump` into a new database.

- **Restore Verification:** Repeat this drill quarterly.
- **Cache Hygiene:** Pricing cache (`pricing_cache`) and Cost Explorer snapshots (`cost_snapshots`) can be rebuilt after a restore.
- **Cache Hygiene:** Pricing cache (`pricing_cache`) and Cost Explorer snapshots (`cost_snapshots`) can be safely rebuilt by re-running a scan or cost query after a DB restore.
- **Scale-out Trigger:** When running more than one backend replica or scanning dozens of AWS accounts concurrently, migrate scan execution from `BackgroundTasks` to a durable queue and configure shared rate-limit storage.
