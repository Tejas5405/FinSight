# FinSight Route Map

## Public Routes
| Path | Component | Purpose & Implementation Status |
| :--- | :--- | :--- |
| `/` | `LandingPage` | Editorial warm-paper public website (Hero, Preview, Problem, 6 Capabilities, 4-Step Flow, Interactive Savings Calculator, Security, CTA, Footer). |
| `/login` | `LoginPage` | Sign-in form + one-click Demo Workstation login (`elena.vance@acme-cloud.io`). |
| `/signup` | `SignupPage` | Account creation form (client-side validation + demo session entry). |
| `/docs` | `DocsPage` | FinSight architecture, deterministic savings formulas, IAM policy specification, and FastAPI backend integration guide. |
| `/legal/privacy` | `PrivacyPolicyPage` | Clearly labeled placeholder legal notice stating draft status prior to commercial launch. |
| `/legal/terms` | `TermsOfServicePage` | Clearly labeled placeholder terms notice stating draft status prior to commercial launch. |

## Authenticated Workstation Routes (`/app/*`, guarded by `RequireAuth` + `AppLayout`)
| Path | Component | Purpose & Implementation Status |
| :--- | :--- | :--- |
| `/app` | `Navigate` | Redirects to `/app/overview`. |
| `/app/overview` | `OverviewPage` | Prioritized FinOps workspace: KPIs with period/baseline context, Daily Spend Chart + Action Queue, Opportunity Table with expandable savings disclosures, AI Assistant toggle. |
| `/app/findings` | `FindingsPage` | High-density findings investigation table with search, Region/Severity/Service/Status/Rule filters, sorting, pagination, and saved filter presets. |
| `/app/findings/:id` | `FindingDetailPage` | Open 8-section finding dossier (Resource overview, Detection rule, Evidence, Utilization metrics, Expandable savings math, AI explanation, Remediation, Risks & caveats) + AI Assistant. |
| `/app/scans` | `ScansPage` | Multi-stage `Run Scan` simulator, scan history table (duration, resources, findings, savings, status), and quick link to scan diff view. |
| `/app/scans/:id` | `ScanDetailPage` | Individual scan telemetry + `New`, `Resolved`, and `Unchanged` finding comparison diff. |
| `/app/costs` | `CostsPage` | Financial exploration workspace with `7d`/`30d`/`90d` control, daily cost trend, MoM comparison, top services, drill-down, missing-data vs `$0.00` indicator, and AI Assistant. |
| `/app/remediation` | `RemediationPage` | Human-reviewed approval workflow (`Pending Review`, `Approved`, `Rejected`, `Completed`), copy-only AWS CLI & Terraform blocks, ordered steps, and rollback notes. |
| `/app/settings` | `SettingsPage` | Profile, Light/Dark theme selection, AWS STS Role ARN & External ID configuration (`Planned Integration — Not Connected`), Read-only IAM policy preview, Detection rules, Notifications. |

## Backward-Compatible Redirects
- `/overview` -> `/app/overview`
- `/findings` -> `/app/findings`
- `/findings/:id` -> `/app/findings/:id`
- `/scans` -> `/app/scans`
- `/scans/:id` -> `/app/scans/:id`
- `/costs` -> `/app/costs`
- `/remediation` -> `/app/remediation`
- `/settings` -> `/app/settings`
- `*` -> `/`
