# FinSight UX Specification

## 1. Core User Tasks
FinSight is engineered around eight sequential engineering and FinOps tasks:
1. **Understand current cloud spending:** Top-level monthly expenditure, comparison period baseline, and daily spend trend on `/app/overview` and `/app/costs`.
2. **Identify what became more expensive:** Month-over-month deltas, top spending services, and service-level resource drill-downs on `/app/costs`.
3. **Find potentially wasted infrastructure:** Prioritized Opportunity Table on `/app/overview` and full investigation ledger on `/app/findings`.
4. **Understand why a resource was flagged:** Dedicated 8-section investigation layout on `/app/findings/:id` with detection rule metadata and AI explanation.
5. **Examine underlying evidence:** CloudWatch / Cost Explorer metrics table (`metric`, `observedValue`, `threshold`, `window`, `source`) and 14-day utilization chart shown openly without tab hiding.
6. **Verify potential savings calculations:** Every dollar estimate includes an expandable disclosure revealing Formula, Inputs, Price source, Retrieval date, Confidence, and Limitations. Potential savings are never presented as realized savings.
7. **Decide whether a recommendation is safe:** Human review gate on `/app/remediation` with ordered steps, risk notes, rollback instructions, and copy-only CLI/Terraform blocks.
8. **Track optimization outcomes:** Scan comparisons (`New`, `Resolved`, `Unchanged`) on `/app/scans` and `/app/scans/:id`, plus finding status and remediation approval state persisted in `FinSightApi`.

## 2. Primary User Journeys
- **Journey A — Public Visitor to Live Demo Exploration:**
  `Landing (/)` -> click `Explore the demo` -> automatically signs into demo session (`elena.vance@acme-cloud.io`) -> lands on `/app/overview` with `acme-prod-core` preloaded -> inspects spend trend, clicks an Opportunity row -> opens `/app/findings/:id` -> expands savings calculation -> reviews AI Assistant evidence link -> navigates to `/app/remediation`.
- **Journey B — Multi-Filter Investigation & Saved Views:**
  User on `/app/findings` (or switching Top Bar `Region` selector) -> filters by search query, severity, service, status, or region -> saves filter combination as a named view -> reloads/switches preset -> clicks row to inspect full 8-section finding dossier.
- **Journey C — Scan Execution & Diff Comparison:**
  User opens `/app/scans` -> clicks `Run Scan` -> observes multi-stage read-only progress (`Connecting STS Read-Only Role` -> `Discovering Regions` -> `Collecting CloudWatch Telemetry` -> `Evaluating Deterministic Rules` -> `Completed`) -> clicks latest scan to review `New`, `Resolved`, and `Unchanged` findings.
- **Journey D — Financial Drill-Down & Missing-Data Clarity:**
  User switches `Date Range` (`7d` / `30d` / `90d`) in Top Bar or `/app/costs` -> inspects daily trend, selects a service row -> examines top resources and MoM comparison, with missing reporting days explicitly distinguished from `$0.00` spend.
- **Journey E — Safe Human Remediation Review:**
  User opens `/app/remediation` -> reviews risks and rollback notes -> copies AWS CLI or Terraform snippet (with visual confirmation) -> sets status to `Approved` or `Rejected` (persisted via `FinSightApi`; zero infrastructure commands ever executed).

## 3. Navigation & Responsive Behavior
- **Public Marketing Site (`/`):** Sticky 3-zone bar (`FinSight` | `Product`, `Capabilities`, `How it works`, `Security`, `Documentation` | `Sign in`, `Get started`) with accessible mobile menu drawer at `< 1024px`. Theme stays true to the warm `#F3F1E9` editorial identity with zero theme toggle in the footer.
- **Application Shell (`/app/*`):**
  - Desktop (`>= 1024px`): `248px` expandable / `72px` collapsed left sidebar + `64px` sticky top utility bar (Account selector, Region selector, Date range selector, Data freshness indicator, Notifications menu, Theme toggle, User profile menu).
  - Tablet & Mobile (`768px`, `390px`): Off-canvas slide-over navigation drawer, compact contextual header, tables reflow cleanly into readable stacked records or scroll cleanly inside bounded containers with zero horizontal page overflow.

## 4. Truthfulness & Guardrails
- All demo datasets are explicitly labeled (`Illustrative Demo Data` / `Demo Dataset`).
- Potential monthly savings are explicitly differentiated from realized savings.
- AI explanations clearly disclose that AI explains recorded evidence and never computes savings or executes AWS commands.
- AWS cross-account connection settings are explicitly marked `Planned Integration — Not Connected`.
