# FinSight — UX Specification V2

## 1. Core Personas & Workflows

1. **VP Engineering / Finance Lead (Executive Review):** Checks Overview weekly to answer four questions in under 15 seconds:
   - What is current AWS expenditure vs. prior baseline?
   - How much *estimated* monthly waste is detected (and what is confidence)?
   - Which services drove recent cost increases or decreases?
   - Which findings should engineering investigate first?
2. **Cloud / Platform Engineer (Investigation & Remediation):** Moves from Findings → Finding Detail → Evidence Assistant → Remediation Queue to verify utilization charts, deterministic savings formulas, IAM safety, and copyable CLI/Terraform actions.
3. **Security / DevSecOps Reviewer:** Audits `/docs`, `/app/settings`, and the persistent read-only IAM posture banners to confirm FinSight never mutates live AWS infrastructure.

---

## 2. Information Architecture

### Public Surface
- `/` — Public Landing Page (`Precision Control Room` editorial showcase with real screenshots, security posture, and Light/Dark mode toggle)
- `/login`, `/signup` — Secure authentication with internal redirect validation
- `/docs` — Methodology, deterministic formulas, IAM read-only posture, deployment guide
- `/legal/privacy`, `/legal/terms` — Clean legal reference documents

### Authenticated Workstation (`/app/*`)
- `/app/overview` — **Executive Control Room:** KPI strip, multi-view spend/savings/severity visualization, cost delta comparison, optimization priority queue, recent scan activity, full opportunity ledger, contextual Evidence Assistant drawer.
- `/app/findings` — **Investigation Ledger:** Search, severity/status/service/confidence filters, sortable dense financial table, inline Formula disclosure, mobile-friendly horizontal overflow.
- `/app/findings/:id` — **Evidence Workspace:** Resource identity, utilization trend chart, deterministic savings breakdown, risk & confidence ratings, status workflow actions, human-reviewed remediation snippet, scoped Evidence Assistant.
- `/app/scans` — **Scan Operations:** Run scan trigger, scan history ledger, status & region coverage, duration & findings delta.
- `/app/scans/:id` — **Scan Detail:** 4-stage pipeline progression (Discovery → Utilization → Pricing → Findings), service/region coverage, scan comparison diff.
- `/app/costs` — **Cost Intelligence:** Daily spend trend (with honest null gaps), current vs. prior horizontal service comparison, signed cost-change waterfall, billing completeness notice.
- `/app/remediation` — **Human-Reviewed Queue:** Pending / approved / rejected decisions, risk tier, copyable AWS CLI / Terraform snippets, rollback guidance.
- `/app/settings` — **Workspace Settings:** Profile, Appearance (Light / Dark), AWS Account & IAM Read-Only Policy, Security Posture, Detection Rules, Notifications, clearly distinguishing live settings from planned enterprise capabilities.

---

## 3. Interaction Principles

1. **Direct drill-downs:** Clicking a service bar in Overview/Costs navigates directly to filtered Costs/Findings views. Clicking any finding row opens the Evidence Workspace.
2. **Inline mathematical verification:** Clicking `Formula` expands the deterministic math right inside the table or detail view without losing scroll position.
3. **Human-in-the-loop clarity:** Every remediation action requires explicit human review (`Approve` / `Reject`); there is zero misleading "Apply to AWS" automation button.
4. **Honest loading, empty, and error states:**
   - Skeleton loaders match final card/table geometry.
   - Empty states explain *why* and offer one clear next action.
   - Error cards state *what failed*, *where*, and *how to recover*, with a Retry button.
5. **Context resets properly:** Switching findings resets the Evidence Assistant transcript and clears stale mutation errors. Switching accounts/regions updates every scoped query coherently.
6. **Theme persistence:** Light/Dark toggle is accessible on both the Public Landing Page and the authenticated workstation header, persisting via `localStorage` (`finsight-theme-v2`).

---

## 4. Microcopy Rules

- Always qualify unverified savings: `Est. monthly (not realized)` rather than `Monthly savings achieved`.
- Never claim AI computes financial figures: `AI explains structured evidence — savings are calculated deterministically`.
- Keep button verbs concrete: `Run Scan`, `Inspect Evidence`, `Copy CLI`, `Retry Request`, `Open Workspace`.
- Keep static metadata calm and unboxed: `us-east-1 · EC2 · High confidence`.
