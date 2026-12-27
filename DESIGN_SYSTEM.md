# FinSight Design System
**Design Language:** `FINANCIAL PRECISION × INFRASTRUCTURE INTELLIGENCE`

## 1. Brand Philosophy
FinSight pairs the analytical rigor of a financial research workstation with the clarity of an engineering operations console. Rather than relying on dark neon aesthetics or generic SaaS templates, the interface is light-first, editorial, and structured around quiet typography, subtle 1px hairline borders, and strict separation between deterministic financial figures and AI-assisted explanations.

## 2. Color Tokens
### Light Mode (Default Canvas)
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--fs-canvas` | `#F3F1E9` | Primary warm paper canvas for both editorial marketing and workspace background |
| `--fs-surface` | `#FFFFFF` | Structured cards, tables, drawers, and chart containers |
| `--fs-surface-subtle` | `#ECE9DF` | Subtle hover rows, table headers, segmented tracks |
| `--fs-ink` | `#171D19` | Graphite ink primary text and high-contrast headings |
| `--fs-ink-muted` | `#525C55` | Secondary metadata, axis labels, helper text (WCAG AA compliant on `#F3F1E9` and `#FFFFFF`) |
| `--fs-border` | `#DDD9CD` | Hairline 1px warm grey dividers and card borders |
| `--fs-brand` | `#245C46` | Forest green primary CTAs, active navigation indicators, positive deltas |
| `--fs-brand-hover` | `#1C4937` | Forest green hover/active state |
| `--fs-signal` | `#C9E879` | Signal lime fill-only highlight accents (paired strictly with `#171D19` ink; never used as text or border on light backgrounds) |
| `--fs-amber` | `#854D0E` / `#D89B45` | `#854D0E` for WCAG AA light-mode amber text/icons; `#D89B45` reserved for fills, charts, and dark-mode accents |
| `--fs-critical` | `#B91C1C` | Accessible red for critical findings and destructive states |
| `--fs-info` | `#1D4ED8` | Restrained blue for informational series and secondary telemetry |

### Dark Mode (Alternative Workstation Theme)
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--fs-canvas` | `#0F1412` | Deep forest-graphite background |
| `--fs-surface` | `#161D1A` | Elevated workstation panels and data tables |
| `--fs-surface-subtle` | `#1D2723` | Segmented controls, table headers, row hover |
| `--fs-ink` | `#ECEAE2` | Warm stone primary ink |
| `--fs-ink-muted` | `#A2ACA5` | Secondary descriptions and chart ticks |
| `--fs-border` | `#27322D` | Quiet dark forest-grey hairline borders |
| `--fs-brand` | `#3B8E6C` | Accessible forest accent on dark surfaces |
| `--fs-signal` | `#C9E879` | High-legibility lime highlights (always `#171D19` text) |

### 60 / 30 / 10 Color Budget
- **60% Neutral Canvas:** `#F3F1E9` warm paper (`#0F1412` in dark mode).
- **30% Structural Surfaces:** `#FFFFFF` panels, `#ECE9DF` subtle tracks, `#DDD9CD` 1px borders.
- **10% Intent Accent:** `#245C46` primary buttons/active states, `#C9E879` selective highlights, `#D89B45` / `#B91C1C` semantic states.

## 3. Typography
- **UI & Editorial Headings:** `Inter` (`400`, `500`, `600`, `700`) with `-0.02em` tracking on display headings and `text-wrap: balance` on headlines.
- **Financial & Infrastructure Numerals:** `IBM Plex Mono` (`400`, `500`, `600`) paired with `font-variant-numeric: tabular-nums` on every dollar figure, ARN, resource ID, metric observation, and timestamp.

### Type Scale
- Hero Headline: `clamp(2.25rem, 4.2vw, 3.65rem)`, line-height `1.06`, weight `600`
- Editorial Section Heading: `1.75rem–2.25rem` (`28px–36px`), line-height `1.15`, weight `600`
- Workstation Page Title: `1.375rem–1.5rem` (`22px–24px`), weight `600`
- Body Copy: `0.9375rem–1rem` (`15px–16px`), line-height `1.6`
- Table / Dense Telemetry: `0.75rem–0.8125rem` (`12px–13px`), monospace for IDs & amounts

## 4. Spacing, Radii & Elevation
- **Spacing Scale:** Strictly based on `4px` (`0.25rem`) and `8px` (`0.5rem`) increments (`gap-2`, `gap-3`, `gap-4`, `gap-6`, `p-4`, `p-5`, `p-6`, `py-16`, `py-24`).
- **Corner Radius:** Mostly `6px` (`rounded-md`) for inputs/buttons/table controls, `8px` (`rounded-lg`) for structured panels, `10px–12px` for hero product showcase containers. Zero giant pill containers (`rounded-full` excluded from metadata and navigation bars).
- **Single-Elevation Depth:** Panels rely on `1px` warm borders rather than heavy drop shadows or nested cards inside cards.

## 5. Data Visualization Standards
- Every chart includes a clear title, explicit monetary or percentage units, labeled observation timeframe, gridlines with quiet warm borders, accessible tooltips with exact amounts, and interactive drill-down where appropriate.
- Line/area charts for cost over time; horizontal bar charts for rule savings & service spend; tables for resource-level evidence.

## 6. Accessibility & Motion
- **WCAG 2.2 AA:** Minimum 4.5:1 text contrast; `focus-visible` forest ring (`2px`) on every interactive element; explicit text labels alongside every status color or icon.
- **Pointer Targets:** Key controls target `40px–44px` height on touch/mobile and `>= 24px` minimum across compact table triggers.
- **Motion:** Routine hover/state transitions settle in `150ms`; `@media (prefers-reduced-motion: reduce)` disables non-essential transitions and animations.
