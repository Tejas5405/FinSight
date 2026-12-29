# FinSight — Unslop Visual & UX Audit

**Scope:** Complete frontend UI/UX audit across all routes (`src/`), covering both **Cloud Canvas** (light) and **Abyss Navy** (dark) themes.  
**Method:** Static source inspection across all frontend pages/components + automated Chromium inspection via `playwright-cli` across 8 viewports (`1440×900`, `1280×800`, `1024×768`, `768×1024`, `430×932`, `390×844`, `375×812`, `320×720`) + visual screenshot review.  
**Baseline Date:** Phase 6.2 UI/UX Quality Transformation  
**Note on Methodologies & Licensing:** Unslop audit methodology (`github.com/heydamir/unslop`, CC BY 4.0 — conceptual attribution only), UI UX Pro Max design-system principles (`github.com/nextlevelbuilder/ui-ux-pro-max-skill`, MIT — not installed), and original zero-dependency CSS/React interaction patterns inspired by React Bits (`github.com/DavidHDev/react-bits`, MIT + Commons Clause — **no package installed and no component code copied**).

---

## 1. Baseline Score: **78 / 100**

FinSight already has a strong engineering-first foundation (clean dual-theme CSS tokens, disciplined financial honesty, zero neon slop, zero emojis as icons, zero console errors). Points were deducted strictly for concrete, verified visual, accessibility, responsive, and micro-craft defects observed in the live app and source code.

| Category | Weight | Score | Notes |
| :--- | :---: | :---: | :--- |
| Visual Identity & Anti-Slop Discipline | 20 | 17 / 20 | Strong Cloud Canvas / Abyss Navy palette, zero `border-l-4`, zero gradients/tickers. Deductions for nested walkthrough cards, duplicate status pill, and minor uppercase/bracketed micro-clutter. |
| Layout Hierarchy & Above-the-Fold Focus | 15 | 10 / 15 | Desktop Overview pushes chart half off-fold due to 6 nested walkthrough cards; mobile `390×844` shows zero KPIs above the fold; chart/header controls wrap awkwardly on `Overview` and `Costs`. |
| Responsive Robustness (320px–1440px) | 15 | 11 / 15 | Confirmed `+36px` horizontal overflow on `/app/settings` at `320×720` and transient/table-container overflow risk (`+177px` detected during resize sweep on `/app/overview` at `375×812`). |
| Accessibility (WCAG 2.2 AA & Semantics) | 20 | 13 / 20 | All 7 Recharts wrappers lack `role="img"` + `aria-label`; missing Skip-to-main links; inconsistent `focus-visible` rings on several custom buttons/tabs; dead `text-fs-danger` token on error messages. |
| Typography & Numeric Precision | 10 | 8 / 10 | Good `Inter` + `IBM Plex Mono` + `tabular-nums` pairing; `block` + `line-clamp-1` conflict breaks single-line truncation in `FindingsPage`; hero KPI tracking can be tightened slightly. |
| Interaction Craft & Subtle Depth | 10 | 9 / 10 | Responsive, instant charts (`isAnimationActive={false}`), clear hover states; missing tactile press settle on `Button`, sticky sidebar on long pages, and subtle pointer depth on landing showcases. |
| Honesty, Trust & Financial Safety | 10 | 10 / 10 | Exemplary: explicit demo notices, `null` vs `$0.00` discipline, human-gated remediation, read-only IAM posture, bounded AI warnings. |
| **Total Baseline** | **100** | **78 / 100** | **Strong foundation; targeted surgical fixes push quality into the low-to-mid 90s.** |

---

## 2. Verified Issues (Prioritized, Minimum-Effective Fixes)

### High Severity

| ID | Location | Evidence | Why It Harms UX | Minimum-Effective Fix |
| :--- | :--- | :--- | :--- | :--- |
| **H-1** | `src/pages/SettingsPage.tsx:192`, `src/pages/RemediationPage.tsx:368,399` | Uses nonexistent class `text-fs-danger` (`src/index.css` only defines `--fs-critical`). | Copy-error `role="alert"` messages render in default body color instead of critical red, reducing error visibility. | Replace `text-fs-danger` with `text-fs-critical` in all 3 locations. |
| **H-2** | `src/pages/SettingsPage.tsx:127-131` | Bordered pill with `whitespace-nowrap` containing `"Demo account — live AWS connection not configured."` | Causes **`+36px` horizontal overflow** on `/app/settings` at `320×720` **and duplicates** the identical status line directly below at line 137. | Remove the redundant top-right bordered pill; keep the clean status block inside the card body. |
| **H-3** | `src/charts/OverviewCharts.tsx` (all 7 charts) | Zero `role="img"` / `aria-label` on Recharts container divs (flagged on `/app/costs` × 3 and `/app/findings/fnd-1002` × 1 across all 8 viewports). | Screen readers encounter silent SVG trees with no summary of chart type, units, data points, or missing intervals. | Add `role="img"` and dynamic descriptive `aria-label` summarizing chart contents, units, and gaps to all 7 chart components. |
| **H-4** | `src/components/shared/DemoWalkthroughCard.tsx:88-169` & `src/pages/OverviewPage.tsx:269` | 6 bordered sub-cards inside a bordered `Card` above KPIs; consumes the entire `390×844` mobile first screen and pushes the Overview chart halfway off `1440×900`. | Violates card-nesting restraint and hides primary KPIs below the fold on mobile. | Streamline into a compact hairline grid (no nested bordered sub-boxes), default steps collapsed on mobile (`< sm`) with an accessible expand toggle so KPIs appear immediately above the fold, and add subtle `SpotlightCard` sheen on desktop pointer hover. |
| **H-5** | `src/pages/OverviewPage.tsx:427` | `sm:flex-wrap` causes `Daily Trend | By Service | Cost Changes` segmented control to wrap onto a second line below the title at `1440×900`. | Wastes vertical header height and breaks horizontal scanning balance in the hero chart card. | Tighten card header title copy + apply `xl:flex-nowrap` with `justify-between` so title and control share one crisp row. |
| **H-6** | `src/pages/CostsPage.tsx:125` | `flex-wrap` stacks `7 Days | 30 Days | 90 Days` and `Evidence Assistant` unevenly at desktop width. | Creates an awkward ragged right header block. | Use `sm:flex-nowrap shrink-0` so range tabs and assistant toggle align cleanly on one row on desktop/tablet. |
| **H-7** | `src/layouts/AppLayout.tsx:292,557` | Resize sweep caught transient `+177px` horizontal overflow on `/app/overview` at `375×812` with `<table` measuring `1069px` inside `overflow-x-auto`. | Any flex/grid ancestor missing `min-w-0` or `overflow-x-clip` risks leaking wide table widths to the document root on narrow phones. | Enforce `min-w-0 overflow-x-clip` on the main column wrapper and `min-w-0` on `<main>`. Re-verify all 8 viewports × 2 themes cleanly. |

### Medium Severity

| ID | Location | Evidence | Why It Harms UX | Minimum-Effective Fix |
| :--- | :--- | :--- | :--- | :--- |
| **M-1** | `src/pages/FindingsPage.tsx:539` | `className="block ... line-clamp-1"` on finding title link. | In Tailwind v4, `block` overrides `line-clamp-1`'s `display: -webkit-box`, causing long titles to wrap to 2 uneven lines in dark/light captures. | Remove `block` so single-line truncation works cleanly. |
| **M-2** | `src/layouts/AppLayout.tsx:199,523-554` | Sidebar uses `lg:static` (scrolls off-screen on tall pages); mobile demo banner wraps to 4 lines. | Users lose nav access and `Read-only IAM posture` context when scrolled into long tables; mobile banner eats above-the-fold space. | Make `<aside>` `lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto`; tighten mobile demo banner copy/padding (`text-[11px] leading-snug py-1.5`). |
| **M-3** | `src/layouts/AppLayout.tsx`, `src/pages/LandingPage.tsx`, `src/pages/PlaceholderPages.tsx` | Missing **Skip to main content** links and `id="main-content"` landmarks. | Keyboard and assistive-tech users must tab through header/sidebar navigation on every page load. | Add visually hidden sr-only-until-focus skip links and `id="main-content"` on `<main>`. |
| **M-4** | `OverviewPage.tsx:371`, `AppLayout.tsx:218`, `LandingPage.tsx:288`, `RemediationPage.tsx:302` | Minor uppercase/bracketed micro-clutter (`NOT REALIZED`, `CONTROL ROOM`, boxed `Demo Capture` pill, `[AWS-CLI]` / `[TERRAFORM]` tags). | Adds mechanical visual noise inconsistent with a calm precision financial tool. | Switch to crisp sentence/title case (`Not realized`, `Control Room`), unboxed quiet metadata text on `LandingPage`, and inline `· aws-cli` / `· terraform` in `RemediationPage`. |
| **M-5** | `src/pages/SettingsPage.tsx:246-260` | Raw browser checkboxes render OS-default bright blue inside FinSight's teal control-room palette. | Visual mismatch with semantic accent system. | Style checkboxes with `accent-fs-teal-deep dark:accent-fs-teal` + `focus-visible:ring-2 focus-visible:ring-fs-teal`. |
| **M-6** | `OverviewPage.tsx`, `FindingsPage.tsx`, `LandingPage.tsx`, `SettingsPage.tsx`, `DemoWalkthroughCard.tsx`, `AiAssistantPanel.tsx`, `AppLayout.tsx` | Several custom buttons/links omit explicit `focus-visible:ring-2 focus-visible:ring-fs-teal` styling. | Keyboard focus indicators become inconsistent across controls. | Add explicit `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fs-teal` on all interactive controls missing it. |
| **M-7** | `OverviewPage.tsx`, `CostsPage.tsx`, `ScansPage.tsx`, `ScanDetailPage.tsx` | Large `font-mono` dollar totals use default/loose tracking. | Slightly loose digit rhythm compared to Bloomberg/Stripe-grade financial typography. | Apply `tracking-[-0.03em]` on hero KPI monetary readouts. |
| **M-8** | `src/components/ui/button.tsx`, `src/pages/LandingPage.tsx` | Buttons lack subtle tactile press settle; `LandingPage` feels slightly static on desktop pointer exploration. | Missed opportunity for tasteful, restrained craft without distracting the workstation. | Add `active:scale-[0.985] motion-reduce:transform-none` on `Button`; add zero-dependency `SpotlightCard`, `TiltFrame` (2 landing screenshots only), and `Reveal` (below-the-fold landing sections only). |

### Low Severity — Pre-Existing Non-Visual Bug (Documented, NOT Modified)

| ID | Location | Observation | Action Taken |
| :--- | :--- | :--- | :--- |
| **L-1** | `src/pages/FindingsPage.tsx:106` | `VALID_SERVICES` contains `'EIP'` while `AwsService` (`src/types/index.ts:13`) and `SERVICES` (`src/pages/FindingsPage.tsx:46`) use `'VPC'`. Deep-linking `/app/findings?service=VPC` resets the service filter to `'all'`, and `CostsPage.tsx:434` links Elastic IP/VPC spend to `?service=EIP`. | **Left untouched** per strict non-modification rule covering application/business/filter logic. Recommended as a small follow-up PR. |

---

## 3. What Was Already Strong (Preserved Untouched)

- **Auth flows (`src/pages/AuthPages.tsx`)**: Clean split authority layout with dark grid panel, explicit demo session notice, and zero clutter.
- **Finding Detail (`src/pages/FindingDetailPage.tsx`)**: Excellent numbered 1–8 audit flow, explicit `N/A` telemetry handling, clear AI safety separation, and complete keyboard-accessible controls.
- **Savings Audit Disclosure (`src/components/shared/SavingsAuditDisclosure.tsx`)**: Transparent formula breakdown, pricing source, retrieval timestamp, confidence, and caveats.
- **Status Indicators (`src/components/shared/StatusIndicators.tsx`)**: Restrained icon/dot + text hierarchy with zero rainbow pill soup.
- **Charts Visual Design (`src/charts/OverviewCharts.tsx`)**: Dual-theme palette, `connectNulls={false}` gap truthfulness, clean mono axes, zero animations (`isAnimationActive={false}`). Only accessible names (`role="img"` + `aria-label`) are being added.
- **Color Palette & Fonts (`src/index.css`, `index.html`)**: Cloud Canvas & Abyss Navy with `Inter` + `IBM Plex Mono` already coherent and WCAG AA compliant — no wholesale replacement needed.
- **Zero Console Errors / Zero Broken Images**: Verified across all 11 routes and 8 viewports in baseline Chromium testing.
