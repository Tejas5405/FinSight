# FinSight — Data Visualization Guidelines

## 1. Philosophy

Charts in FinSight exist to answer concrete FinOps questions quickly and honestly. Every visualization must declare **metric**, **unit**, **time range**, and **source caveat** (e.g., *Estimated monthly, not realized* or *Cost Explorer billing lag*).

No 3D charts, no donut/pie chart clutter when horizontal bars compare magnitudes better, no radial gauges, and no invented health scores.

---

## 2. Chart Library & Accessibility

- Built on **Recharts** inside explicit-height `ResponsiveContainer` wrappers so layout never collapses or overflows.
- `isAnimationActive={false}` on data series for crisp instantaneous updates when switching accounts, regions, or date ranges.
- All numeric axis ticks, currency values, and tooltip numbers use `IBM Plex Mono` (`tabular-nums`).
- Gridlines use hairline `--fs-border-subtle` (`#E7EDF3` light / `#1F2F44` dark) strictly perpendicular to the primary value axis.
- Axis lines and tick marks are hidden (`axisLine={false} tickLine={false}`) to minimize chartjunk.

---

## 3. Approved Chart Inventory (`src/charts/OverviewCharts.tsx`)

| Component | Visualization Type | Question Answered | Series Palette | Special Rules |
| :--- | :--- | :--- | :--- | :--- |
| `DailyCostTrendChart` | Line Chart | How is daily AWS spend moving over time? | Precision Teal (`#0F968A` / `#3CCBC0`) | `connectNulls={false}` so missing Cost Explorer days render as honest gaps, never false zeroes. |
| `SpendingByServiceChart` | Vertical Bar Chart | Which AWS services drive current spend? | Cobalt Blue / Precision Teal | Clickable bars filter/drill down into `/app/costs?service=...`. |
| `ServiceComparisonChart` | Horizontal Grouped Bar | How does each service compare against the prior period? | Current: Precision Teal; Prior: Muted Slate (`0.55` opacity) | Easy reading of multi-word AWS service names on Y-axis. |
| `CostChangeWaterfallChart` | Signed Bar Chart w/ Zero Baseline | Which services drove increases vs. decreases? | Increase: Amber (`#C98520` / `#EAB154`); Decrease: Success (`#126B58` / `#4FD4B8`) | Crisp `ReferenceLine y={0}`, explicit `+$` / `-$` tooltip formatting. |
| `SavingsByRuleChart` | Horizontal Bar Chart | Where are the largest *estimated* monthly waste patterns? | Deep Teal / Precision Teal | Tooltip explicitly labels `(Est. Monthly Savings — Not Realized)`. |
| `FindingsBySeverityChart` | Vertical Bar Chart | How are open/accepted findings distributed by risk? | Critical Crimson, High Amber, Medium Blue, Low Slate | Matches `SeverityLabel` icon semantics 1:1. |
| `UtilizationTrendChart` | Area Chart | Does CloudWatch telemetry confirm underutilization? | Amber Warning with soft vertical fade | Caps Y-axis intelligently (`25%` when max CPU < `20%`, else `100%`) to make idle baselines legible. |

---

## 4. Tooltip & Hover Contract

- Elevated surface matching active theme (`--fs-surface-elevated`) with crisp 1px `--fs-border`.
- Monospace numeric values with explicit units (`/day`, `/period`, `/mo`, `%`).
- Subtle cursor band (`rgba(15, 150, 138, 0.08)` light / `rgba(60, 203, 192, 0.10)` dark).
- Never truncate units or disguise null/missing data as `$0.00`.

---

## 5. Null, Empty & Incomplete Data Handling

- When `data.length === 0`, render `EmptyStateCard` explaining why (e.g., no completed scan yet or filters returned no findings) instead of blank axes.
- When daily cost points contain `null` values (billing delay or unavailable Cost Explorer interval), preserve gaps (`connectNulls={false}`) and display a clear amber completeness notice adjacent to the chart header.
