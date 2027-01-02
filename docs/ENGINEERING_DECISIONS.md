# FinSight — Engineering Decisions (ADRs)

This log records the major architectural trade-offs implemented in FinSight.

---

## ADR-001: Deterministic Backend Math vs. LLM Explanations
- **Context:** Cloud cost tools lose engineer trust immediately if an LLM guesses prices, hallucinates discounts, or changes numbers across refreshes.
- **Decision:** All detection thresholds, unit rates, and monthly savings calculations run strictly in deterministic Python modules (`backend/app/rules/`, `backend/app/pricing/`) and are mirrored for demo preview in `src/lib/savings.ts`. The AI layer (`backend/app/ai/`) only receives redacted structured evidence and runs through an output sanitizer before returning prose.
- **Trade-off:** Requires maintaining explicit pricing formulas and regional unit-rate tables, in exchange for reproducible, auditable math.

---

## ADR-002: Strictly Read-Only AWS Access via STS AssumeRole + ExternalId
- **Context:** Accepting static IAM access keys from browsers or requesting write permissions expands blast radius and creates unacceptable risk for a cost analysis tool.
- **Decision:** The backend assumes a single server-configured read-only IAM role via STS `AssumeRole` + `ExternalId`, holding temporary credentials strictly in memory. Remediation outputs copyable AWS CLI / Terraform snippets for human review — never autonomous execution.
- **Trade-off:** Operators must apply approved changes externally through Terraform/CI, and MVP onboarding configures one role via environment variables rather than multi-tenant role management UI.

---

## ADR-003: Truthful `null` Missing Telemetry & Pending Billing Days
- **Context:** Treating missing CloudWatch datapoints or finalizing Cost Explorer days as `0` produces false idle alerts and artificial spend drops.
- **Decision:** Both backend schemas and frontend charts represent unavailable telemetry (`cpuPercent`, `networkMbps`, `iops`) and pending billing intervals as `null`, never `0`. `UtilizationTrendChart` shows an explicit `N/A` state for non-compute resources (`ebs_unattached`, `snapshot_old`, `eip_unassociated`, `ec2_stopped_with_volumes`), while confirmed zero spend (e.g., `Amazon Glacier: $0.00`) remains explicitly `$0.00`.
- **Trade-off:** UI components must handle three states (measured value, confirmed zero, and unavailable/pending) instead of assuming every metric is numeric.

---

## ADR-004: Omit Live Dollar Estimates for EBS Snapshots Without CUR Data
- **Context:** `ec2:DescribeSnapshots` reports full source volume capacity, not unique incremental block storage. Multiplying full volume size by `$0.05/GB-mo` dramatically overstates actual deletion savings for snapshot chains.
- **Decision:** Live AWS evaluations flag old snapshots (`snapshot_old`) with `priceSource = "unavailable"` and omit fabricated dollar estimates when Cost & Usage Report (CUR) incremental attribution is absent. The portfolio demo dataset shows illustrative full-volume sizing **solely** with an explicit `"Demo dataset only"` limitation on every snapshot finding (`fnd-1007`, `fnd-1015`, `fnd-1019`, `fnd-3002`).
- **Trade-off:** Fewer headline dollar savings in live mode, but zero misleading estimates.

---

## ADR-005: `HttpOnly` Cookie Auth + Origin CSRF Checks (No `localStorage` JWTs)
- **Context:** Persisting bearer tokens in `localStorage` exposes sessions to XSS exfiltration.
- **Decision:** Production auth sets an `HttpOnly`, `SameSite=lax` cookie (`POST /api/auth/login`), paired with Origin/Referer CSRF validation on cookie-authenticated mutating requests in `backend/main.py` and global non-looping `401` handling in the frontend.
- **Trade-off:** Cross-origin deployments must configure `CORS_ORIGINS` and `COOKIE_SECURE` accurately.

---

## ADR-006: Decoupled `FinSightApi` Adapter for Standalone Portfolio Demo
- **Context:** Recruiters and evaluators rarely have a live PostgreSQL instance and AWS sandbox IAM role ready on first click.
- **Decision:** Every React query and mutation talks to the shared `FinSightApi` interface (`src/api/client.ts`). When `VITE_USE_MOCK_API="true"` (or no API base URL is configured), `src/api/mock.ts` serves a mathematically consistent, deterministic 3-account / 25-finding dataset with persistent demo disclaimers, a guided walkthrough, and safe `resetDemoData()` restoration.
- **Trade-off:** Changes to the backend contract must be mirrored in `http.ts`, `mock.ts`, and their unit test suites (`src/api/http.test.ts`, `src/api/mock.test.ts`).

---

## ADR-007: Defer Multi-Tenancy, MFA, and Cloud Execution from MVP
- **Context:** Adding multi-tenant billing/workspaces, TOTP/WebAuthn MFA, and automated cloud mutation engines before completing live AWS sandbox validation would add complexity without strengthening core FinOps accuracy.
- **Decision:** Keep MVP focused on single-role read-only verification, accurate detection/pricing, scan diffs, and honest disclaimers. MFA is explicitly labeled `NOT ENFORCED` in Settings rather than falsely shown as enabled.
- **Trade-off:** Production multi-team adoption requires follow-up milestones for MFA, RBAC, and scheduled background workers.
