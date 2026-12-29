# FinSight Design System — Precision Control Room

**Version:** 1.0 (Phase 6.2 UI/UX Refinement)  
**Product:** FinSight — Read-Only AWS Cloud Financial Intelligence Platform  
**Source of Truth:** `src/index.css` (`@theme inline`, `:root`, `.dark`)  
**Methodology:** Extends the established **Precision Control Room** identity (**Cloud Canvas** light theme and **Abyss Navy** dark theme) using structured visual hierarchy and accessibility discipline — without replacing branding, layout architecture, or core tokens.

---

## 1. Design Philosophy & Visual Direction

FinSight is a read-only AWS FinOps workstation where engineers audit real dollar estimates, CloudWatch evidence, scan diffs, and human-gated remediation plans.

**Core Principles:**
- **Evidence before decoration:** Every pixel clarifies spend, telemetry, formula provenance, or review state.
- **Calm institutional authority:** Crisp neutral canvases, hairline borders, high-contrast ink, and restrained teal accents — no neon glows, floating gradients, or marketing gimmicks inside the workstation.
- **Financial honesty by design:** Estimates are labeled as *estimated, not realized*; missing telemetry (`null`) is rendered as *N/A* or a line-chart gap, never coerced to `$0.00` or `0%`.
- **Dual-theme parity:** **Cloud Canvas** (light) and **Abyss Navy** (dark) are first-class themes sharing identical semantic token roles.
- **Motion with restraint:** Interaction feedback clarifies hover, focus, press, and depth on marketing showcases only. Data tables, charts, financial KPIs, findings, forms, and approval buttons stay completely flat and steady.

---

## 2. Color System & Semantic Tokens

All color values are defined as CSS custom properties in `src/index.css` and mapped via Tailwind CSS v4 `@theme inline`. Components must **only** use semantic `fs-*` tokens (never invent undefined tokens such as `text-fs-danger`).

### Surface & Neutral Hierarchy
| Token | Utility | Cloud Canvas (Light) | Abyss Navy (Dark) | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `--fs-canvas` | `bg-fs-canvas` | `#F4F7FA` | `#0B1220` | Application viewport backdrop |
| `--fs-surface` | `bg-fs-surface` | `#FFFFFF` | `#111C2E` | Primary cards, header, sidebar, tables |
| `--fs-surface-subtle` | `bg-fs-surface-subtle` | `#EDF2F6` | `#18263A` | Table headers, secondary panels, hover washes |
| `--fs-surface-elevated` | `bg-fs-surface-elevated` | `#FFFFFF` | `#203149` | Popovers, menus, tooltips |
| `--fs-border` | `border-fs-border` | `#DCE4EC` | `#293B51` | Primary structural hairlines |
| `--fs-border-subtle` | `border-fs-border-subtle` | `#E7EDF3` | `#1F2F44` | Internal dividers, table rows |

### Typography Ink Hierarchy
| Token | Utility | Cloud Canvas (Light) | Abyss Navy (Dark) | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `--fs-ink` | `text-fs-ink` | `#111C2E` | `#EDF3FA` | Headings, primary data, active values |
| `--fs-ink-secondary` | `text-fs-ink-secondary` | `#26364B` | `#CBD6E4` | Secondary labels, service names |
| `--fs-ink-muted` | `text-fs-ink-muted` | `#4E6075` | `#A2B1C3` | Descriptions, metadata, table headers |

### Brand & Signal Accent
| Token | Utility | Cloud Canvas (Light) | Abyss Navy (Dark) | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `--fs-navy` | `bg-fs-navy` | `#111C2E` | `#172438` | Authority panels, dark contrast anchors |
| `--fs-slate` | `bg-fs-slate` | `#26364B` | `#26364B` | Supporting dark structural tone |
| `--fs-teal` | `text-fs-teal` / `ring-fs-teal` | `#16A99A` | `#3CCBC0` | Focus rings, dark-mode accent text, chart highlight |
| `--fs-teal-deep` | `bg-fs-teal-deep` / `text-fs-teal-deep` | `#087F75` | `#2AB8AA` | Primary CTA fill, light-mode link/value text (AA contrast) |
| `--fs-teal-deep-hover` | `hover:bg-fs-teal-deep-hover` | `#06675F` | `#4ED1C4` | Primary CTA hover |
| `--fs-teal-soft` | `bg-fs-teal-soft` | `#E7F6F4` | `#122D33` | Active nav item, highlighted savings KPI tint, selected row |
| `--fs-mint` | `bg-fs-mint` | `#A7E8D5` | `#1E4D4E` | Signal button surface (dark CTA band) |

### Semantic Status Tokens
| Token | Light | Dark | Soft Tint (L / D) | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `--fs-success` | `#126B58` | `#4FD4B8` | `#E7F5F1` / `#112A2A` | Resolved findings, spend reductions |
| `--fs-warning` | `#9A630C` | `#EDB456` | `#FDF5E7` / `#261E12` | High severity, spend increases, advisory icons |
| `--fs-warning-ink` | `#6B4408` | `#F4CE8B` | — | Body copy inside `bg-fs-warning-soft` banners |
| `--fs-critical` | `#B42D39` | `#F47C86` | `#FDEEEF` / `#2F191F` | Critical findings, failures, copy/validation errors |
| `--fs-info` | `#2B629E` | `#74AEF2` | `#EBF3FB` / `#15253B` | Medium severity, active scan progress |

> **Rule:** `text-fs-danger` does not exist in `src/index.css` and was replaced with `text-fs-critical` across Settings and Remediation error alerts.

---

## 3. Typography & Numeric Discipline

- **Primary UI & Display Family:** `Inter`, `-apple-system`, `BlinkMacSystemFont`, `'Segoe UI'`, `sans-serif` (with OpenType features `"cv02", "cv03", "cv04", "cv11"` enabled in `src/index.css`).
- **Numeric, ID, & Code Family:** `IBM Plex Mono`, `ui-monospace`, `SFMono-Regular`, `monospace`.
- **Mandatory Numeric Alignment:** All currency values, percentages, resource counts, durations, dates, and deltas use `font-mono tabular-nums`.
- **Hero KPI Tracking:** Large monetary KPI figures (`>= 20px`) apply `tracking-[-0.03em]` for tight financial precision.

### Type Scale
| Role | Classes | Line Height | Tracking |
| :--- | :--- | :--- | :--- |
| Marketing H1 | `font-display text-[2.25rem] sm:text-[2.85rem] lg:text-[3.35rem] font-semibold` | `1.06` | `-0.02em` |
| Section H2 | `font-display text-2xl sm:text-3xl font-semibold` | `1.15` | `-0.02em` |
| App Page Title (H1) | `font-display text-[22px]`–`24px font-semibold` | `1.25` | `-0.02em` |
| Card Title | `text-sm font-semibold` (or `text-base` on detail cards) | `1.35` | `-0.01em` |
| KPI Figure | `font-mono text-xl xl:text-[26px]` / `text-2xl font-semibold tabular-nums` | `1.0`–`1.15` | `-0.03em` |
| Body / Table Cell | `text-xs` (`12px`) to `text-[13px]` (app), `text-sm`–`text-base` (landing) | `1.5` | normal |
| Table Header / Metadata | `text-[11px] font-semibold` (headers) / `font-mono text-[11px]` (IDs) | `1.4` | normal |
| Eyebrow (Landing only) | `font-mono text-xs uppercase` | `1.2` | `+0.12em` |

**Casing Discipline:** Avoid gratuitous uppercase micro-labels inside the workstation (use sentence/title case like `Control Room`, `Not realized`, `· aws-cli`). Reserve uppercase for acronyms (`AWS`, `IAM`, `EC2`, `EBS`, `RDS`, `USD`), 3-char range tokens (`30D`), and landing section eyebrows.

---

## 4. Spacing, Density & Layout Grid

- **Base unit:** `4px` Tailwind scale.
- **Workstation Shell:**
  - Sidebar: `240px` expanded / `68px` collapsed (`lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto` so primary navigation and read-only posture stay reachable on long pages).
  - Top Utility Bar: fixed `56px` (`h-14`), sticky `top-0 z-30`, always `<= 15%` viewport height even at `320×720` (`7.8%`).
  - Demo / Advisory Banner: slim `py-1.5` strip directly under top bar; tight copy on mobile so KPIs appear promptly above the fold.
  - Main Content Container: `max-w-[1440px] mx-auto p-4 sm:p-6 min-w-0 overflow-x-clip`.
- **Card Padding:** `p-4` on KPI cards, `p-5` on standard detail/section headers, `px-4 py-3.5` on compact guided cards.
- **Vertical Rhythm:** `space-y-5` on high-density overview/findings views; `space-y-6` on analytical/settings pages; `py-16 lg:py-24` on public landing sections.

---

## 5. Radii, Borders & Elevation

- **Border Radius:**
  - Controls, buttons, inputs, small frames: `rounded-md` (`6px`).
  - Workstation cards, banners, charts: `rounded-lg` (`8px`).
  - Public showcase screenshot frames & dark code authority blocks: `rounded-xl` (`12px`).
  - Never use pill radii (`rounded-full`) for static metadata tags or rectangular action bars.
- **Hairlines over Shadows:** Inside `/app/*`, separation relies on `1px solid var(--fs-border)` and `var(--fs-border-subtle)` — **not** heavy drop shadows or thick `border-l-4` callout stripes.
- **Elevation (`--fs-shadow-popover`):** Reserved strictly for popovers, menus, drawers, and the two `LandingPage` product screenshot frames.
  - Light: `0 10px 28px -8px rgba(17, 28, 46, 0.14), 0 2px 6px -1px rgba(17, 28, 46, 0.06)`
  - Dark: `0 14px 36px -10px rgba(0, 0, 0, 0.6), 0 2px 8px -2px rgba(0, 0, 0, 0.4)`

---

## 6. Component Architecture & Rules

- **Cards (`src/components/ui/card.tsx`):** Flat `1px` border on `bg-fs-surface`. Avoid bordered cards nested inside bordered cards (`DemoWalkthroughCard` uses a clean hairline grid with `border-t`/`divide` or subtle surface shift rather than 6 heavy nested boxes).
- **Buttons (`src/components/ui/button.tsx`):**
  - Variants: `default` (primary teal-deep), `authority` (navy/light contrast), `signal` (mint on dark), `secondary`, `outline`, `ghost`, `destructive`.
  - Tactile press: `active:scale-[0.985]` with `motion-reduce:transform-none`.
  - Focus: `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal focus-visible:ring-offset-2 focus-visible:ring-offset-fs-canvas`.
- **Tables:** Wrapped in `overflow-x-auto` inside a `min-w-0` parent container (`Card className="overflow-hidden"`). Right-align numeric columns (`tabular-nums`), keep action/status selects accessible, avoid `block` alongside `line-clamp-1` (Tailwind v4 conflict breaks single-line truncation).
- **Status Labels (`src/components/shared/StatusIndicators.tsx`):** Unboxed dot/icon + crisp label rather than rainbow pill soup.
- **Interactive Form Inputs & Checkboxes:** Native checkboxes use `accent-fs-teal-deep dark:accent-fs-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal` instead of OS default blue.
- **AI Evidence Assistant (`src/components/assistant/AiAssistantPanel.tsx`):** Side drawer on desktop (`lg:w-[376px] lg:sticky lg:top-[72px]`), persistent amber safety notice separating AI explanations from deterministic math.

---

## 7. Data Visualization & Charting Standards

- **Library:** Recharts via `src/charts/OverviewCharts.tsx`, themed dynamically via `useChartPalette()`.
- **Palette Mapping:**
  - Primary series / current period / savings: `teal` (`#0F968A` light / `#3CCBC0` dark)
  - Service spend distribution: `blue` (`#3F7AD6` light / `#6B9FF0` dark)
  - Comparison baseline: `slate` (`#94A3B4` light / `#5C7189` dark at `0.55` opacity)
  - Spend increase / high severity / CPU utilization: `amber` (`#C98520` light / `#EAB154` dark)
  - Spend decrease: `success` (`#126B58` light / `#4FD4B8` dark)
  - Critical severity: `critical` (`#C4434E` light / `#EE707B` dark)
- **Truthfulness Rules:**
  - `connectNulls={false}` on `DailyCostTrendChart` and `UtilizationTrendChart` so missing intervals render as visible gaps.
  - When all CPU points are `null`, render the explicit `N/A` unavailable state — never plot `0%`.
  - Disable synthetic Recharts mount animations (`isAnimationActive={false}`) for crisp, instantaneous workstation rendering.
- **Accessibility Requirement:** Every chart wrapper renders `role="img"` and a descriptive `aria-label` summarizing chart type, unit, data count, and key values/missing gaps.

---

## 8. Interaction States & Focus System

Every interactive element (buttons, links, segmented tabs, saved filter presets, theme selectors, scenario toggles, suggested prompts, icon buttons) must define explicit:
- **Hover:** subtle surface tint (`hover:bg-fs-surface-subtle` or `hover:border-fs-teal/45`) within `150ms`.
- **Active / Press:** `active:scale-[0.985]` on `Button` (disabled under `prefers-reduced-motion`).
- **Focus-Visible:** `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal` (with `focus-visible:ring-offset-2` on solid controls). Never rely solely on browser default outlines or remove outlines without replacement.
- **Disabled:** `disabled:pointer-events-none disabled:opacity-50`.
- **Skip Navigation:** All layouts (`AppLayout`, `LandingPage`, `PublicPageLayout`) include a visually hidden **Skip to main content** link pointing to `#main-content`.

---

## 9. Motion & Interactive Effects Guidelines

Implemented with **zero external animation dependencies** in `src/components/ui/interactive.tsx` and CSS rules in `src/index.css` (inspired by free MIT React Bits interaction patterns; **no Pro components or third-party animation bundles**):

| Effect | File | Where Allowed | Where Forbidden | Performance & Safety |
| :--- | :--- | :--- | :--- | :--- |
| `SpotlightCard` (subtle pointer-tracking sheen) | `src/components/ui/interactive.tsx` | `LandingPage` feature/workflow/security cards & `DemoWalkthroughCard` steps | Tables, KPI values, findings rows, forms | Pure CSS variables (`--spot-x`, `--spot-y`) — 0 React re-renders; disabled on touch (`pointer: coarse`) and `prefers-reduced-motion` |
| `TiltFrame` (gentle `±2.5°` GPU tilt) | `src/components/ui/interactive.tsx` | The 2 `LandingPage` product screenshot frames only | Charts, tables, monetary KPIs, findings, buttons, inputs | GPU `transform` only — 0 React re-renders; disabled on touch & `prefers-reduced-motion` |
| `Reveal` (subtle compositor fade + `10px` lift) | `src/components/ui/interactive.tsx` | Below-the-fold sections on `LandingPage` only | Above-the-fold hero, workstation tables/KPIs | `IntersectionObserver` (unobserves once visible), immediate fallback, bypassed under `prefers-reduced-motion` |
| Button press settle | `src/components/ui/button.tsx` | All `Button` controls | — | `active:scale-[0.985]` + `motion-reduce:transform-none` |

**Global Reduced Motion:** `src/index.css` enforces `@media (prefers-reduced-motion: reduce)` resetting `scroll-behavior`, `animation-duration`, and `transition-duration` to `0.01ms`.

---

## 10. Accessibility Baseline (WCAG 2.2 AA)

- **Contrast:** Primary and secondary ink exceed 4.5:1 on both Cloud Canvas (`#111C2E` on `#FFFFFF` ≈ 17.1:1; `#4E6075` on `#FFFFFF` ≈ 6.4:1) and Abyss Navy (`#EDF3FA` on `#111C2E` ≈ 15.1:1; `#A2B1C3` on `#111C2E` ≈ 7.1:1). Error states use `text-fs-critical` (`#B42D39` light / `#F47C86` dark).
- **Landmarks & Skip Link:** `<header>`, `<aside aria-label="...">`, `<nav aria-label="...">`, `<main id="main-content">`, `<footer>`, plus keyboard skip-to-content link.
- **Charts & Icons:** Decorative icons carry `aria-hidden="true"`; icon-only buttons carry explicit `aria-label`; all 7 Recharts wrappers carry `role="img"` + data-summarizing `aria-label`.
- **Forms & Live Regions:** Filter controls, selects, switches, and search inputs carry explicit `aria-label`; live scan progress and error banners use `role="status"` / `role="alert"`.

---

## 11. Responsive Architecture (8-Viewport Target Matrix)

Verified across **8 canonical viewports** in both **Cloud Canvas** and **Abyss Navy**:

| Tier | Viewports | Layout Rules |
| :--- | :--- | :--- |
| Desktop Wide | `1440×900`, `1280×800` | Sticky 240px sidebar, 4-column KPI strip, 7/5 chart + queue split, single-row card/page headers |
| Tablet Landscape | `1024×768` | Collapsible/sticky sidebar, 2-column KPI strip, clean wrapping without overlapping controls |
| Tablet Portrait | `768×1024` | Off-canvas drawer sidebar, 2-column grids, region/date selectors accessible |
| Mobile Large–Compact | `430×932`, `390×844`, `375×812` | Mobile drawer nav, `56px` sticky header (`<= 8%` height), compact demo banner, collapsible walkthrough steps so KPIs show above fold, horizontal scroll isolated inside table wrappers |
| Mobile Minimum | `320×720` | Zero horizontal document overflow (`scrollWidth === 320`), no `whitespace-nowrap` long status pills, wrapping toolbars and code blocks |

---

## 12. Iconography & Brand Mark

- **Mark:** `src/components/shared/FinSightMark.tsx` (geometric SVG emblem paired with `Inter` semibold wordmark).
- **Icons:** `lucide-react` exclusively (`14px`–`16px` crisp stroke icons; `strokeWidth` default). Zero emojis used as UI icons.

---

## 13. Copywriting & Financial Clarity Rules

- Always qualify savings as estimated / not realized (*"Est. Savings (Not Realized)"*, *"Potential savings are estimates, not guaranteed or realized savings"*).
- State clearly when operating on simulated demo data versus live STS AWS connectivity.
- Name missing telemetry explicitly as `N/A` or `No data` rather than blank or zero.
- Use direct, plain engineering verbs (*Run Scan*, *Inspect Findings*, *Approve plan*, *Copy command*, *Reset Filters*).

---

## 14. Anti-Patterns (Strictly Forbidden)

1. Hardcoded AI-slop aesthetics: neon gradients, glowing orbs, thick `border-l-4` accent stripes, fake live tickers, animated KPI counters on real money.
2. Undefined Tailwind tokens (e.g., `text-fs-danger`).
3. Nested card-in-card grids filled with bordered mini-cards.
4. `whitespace-nowrap` on long prose/status strings that break `320px` layouts.
5. `block` combined with `line-clamp-*` in Tailwind v4 (breaks truncation).
6. 3D tilt or floating parallax on data tables, charts, financial figures, forms, or approval buttons.
7. Adding heavy animation/UI dependencies when CSS variables + lightweight React handle the interaction cleanly.
8. Concealing missing metrics, mock status, or human-review requirements.

---

## 15. Maintenance & Governance

- Update `src/index.css` **first** whenever modifying a semantic color token, then update this document in the same change.
- Verify every UI PR against: `tsc --noEmit`, `npm run build`, unit tests, and Playwright checks across `320px`–`1440px` in both **Cloud Canvas** and **Abyss Navy** themes.
