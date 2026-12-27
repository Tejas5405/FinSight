# FinSight Component Inventory

## 1. Core UI Primitives (`src/components/ui/`)
- **`Button` (`button.tsx`)**: Variants `default` (Forest Green `#245C46`), `secondary` (Warm Stone `#ECE9DF`), `outline` (Warm Hairline `#DDD9CD`), `ghost`, `destructive`, `signal` (Signal Lime `#C9E879` + `#171D19` ink). Sizes `default` (`h-10`), `sm` (`h-9`), `lg` (`h-11`), `icon` (`h-10 w-10` / `h-9 w-9`).
- **`Card` (`card.tsx`)**: `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`. Clean white panel (`#FFFFFF` / dark `#161D1A`) with `1px` warm grey border and `8px` radius.
- **`Input` (`input.tsx`)** & **`Skeleton` (`input.tsx`)**: Accessible single-line input with forest focus ring and subtle warm loading placeholders.
- **`Select` (`select.tsx`)**: Radix Select styled for warm workstation light/dark surfaces with keyboard navigation.
- **`DropdownMenu` (`dropdown-menu.tsx`)**: Notifications popover and user profile menu.
- **`Switch`, `Tabs` (`controls.tsx`)**: Accessible switches for settings rules and segmented selectors.

## 2. Shared FinOps Components (`src/components/shared/`)
- **`StatusIndicators.tsx`**:
  - `SeverityLabel` (Critical / High / Medium / Low with explicit icon + text)
  - `StatusLabel` (Open / Accepted / Ignored / Resolved)
  - `DecisionLabel` (Pending Review / Approved (Human) / Rejected / Completed)
  - `ScanStatusLabel` (Completed / Running / Failed)
  - `ConfidenceLabel` (High / Medium / Low confidence)
  - `AdvisoryBanner` (Restrained amber/neutral guardrail notice)
  - `ErrorStateCard` & `EmptyStateCard` (Recovery-focused error and empty states)
- **`SavingsAuditDisclosure.tsx`**:
  - Expandable financial disclosure button + panel used on Overview, Findings, Finding Details, and Remediation.
  - Reveals: `Formula`, `Inputs`, `Price source`, `Retrieval date`, `Confidence`, `Limitations`, and explicit separation between estimated vs. realized savings.
- **`AiAssistantPanel.tsx` (`src/components/assistant/`)**:
  - Collapsible evidence-backed assistant available on Overview, Finding Details, and Costs with suggested prompts, persistent AI safety banner, loading/error/retry states, and clickable `Evidence Used` links back to findings.

## 3. Data Visualizations (`src/charts/OverviewCharts.tsx`)
- `DailyCostTrendChart`: Period-aware spending trend with baseline comparison context and exact dollar tooltip.
- `SpendingByServiceChart`: Horizontal/vertical comparison chart with interactive service click drill-down.
- `SavingsByRuleChart`: Deterministic savings grouped by detection rule.
- `FindingsBySeverityChart`: Distribution of open/accepted findings by severity.
- `UtilizationTrendChart`: 14-day CloudWatch CPU/telemetry chart for finding investigations.

## 4. Public Website Modules (`src/pages/LandingPage.tsx`)
- Sticky 3-zone editorial header + responsive mobile menu.
- Asymmetric Hero with live Recharts + UI product preview (`Illustrative Demo Data`).
- Live Ledger Summary Strip (`Product preview` section).
- Cost Visibility Problem contrast grid.
- 6 Varied-Composition Capabilities Modules.
- `CONNECT → SCAN → UNDERSTAND → OPTIMIZE` sequential architecture track.
- Interactive Evidence-Backed Savings Calculator (switch sample resources/inputs live).
- Read-Only IAM & Security Blueprint (real JSON policy, zero fake certifications).
- Final CTA & Quiet Editorial Footer (with `/docs`, `/legal/privacy`, `/legal/terms` — zero theme button in footer).
