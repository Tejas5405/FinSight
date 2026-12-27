# FinSight Design & Verification Audit

**Audit Scope:** Public Editorial Website (`/`, `/login`, `/signup`, `/docs`, `/legal/privacy`, `/legal/terms`) and Authenticated FinOps Workstation (`/app/overview`, `/app/findings`, `/app/findings/:id`, `/app/scans`, `/app/costs`, `/app/remediation`, `/app/settings`)  
**Viewports Tested:** `1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844` (headless Chromium via `playwright-cli`)  
**Status:** Round 1 audit completed -> defects fixed in code -> Round 2 verification passed.

---

## 1. Critical Issues

1. **Demo Session Lost on Direct Deep Link / Page Reload (`src/hooks/useAuth.tsx`)**
   - **Observed Behavior:** Entering demo mode via `"Explore the demo"` stored user state solely in React memory (`useState`). Navigating directly to or reloading `/app/findings/fnd-1001` redirected back to `/login?redirect=%2Fapp%2Ffindings%2Ffnd-1001`.
   - **Root Cause:** No non-sensitive demo session marker existed in `sessionStorage` to rehydrate demo mode on reload.
   - **Resolution:** Added a non-sensitive `sessionStorage` demo marker (`finsight-demo-session`), restored on mount when no real token is required, and cleared explicitly on `signOut()`. Real backend access tokens remain strictly in React memory.

2. **Charts Rendering Blank or Half-Drawn on Initial Paint (`src/charts/OverviewCharts.tsx`, `src/pages/CostsPage.tsx`, `src/pages/LandingPage.tsx`)**
   - **Observed Behavior:** Navigating to `/app/costs` and `/app/findings/:id` or resizing to `1024×768` left `Daily Spending by Service`, `Monthly Spending Comparison`, and `UtilizationTrendChart` visibly empty or half-drawn during initial paint (`~250–400ms`), and low idle CPU series (`1.2%–2.8%`) hugged the `0%` floor of a fixed `0–100%` axis so heavily that the chart appeared blank.
   - **Root Cause:** Recharts `Bar` and `Area` default to `isAnimationActive={true}` (~1500ms sweep), and `UtilizationTrendChart` forced `domain={[0, 100]}` without visible data points.
   - **Resolution:** Disabled chart sweep animations (`isAnimationActive={false}`) for immediate data visibility across all workstation and hero charts, added visible point markers (`dot={{ r: 2.5 }}`) and adaptive headroom (`[0, 25]` when peak CPU `< 20%`) on `UtilizationTrendChart`.

---

## 2. Major Usability Issues

1. **Findings Filter Controls Truncated (`src/pages/FindingsPage.tsx`)**
   - **Observed Behavior:** At `1440×900`, `"All Statuses"` and `"All Rules"` were squished inside a single `lg:col-span-1` 2-column subgrid and rendered as `"All S..."` and `"All R..."`.
   - **Resolution:** Updated the filter toolbar layout to a balanced `sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-7` grid (`xl:col-span-2` for search + 1 full column each for Severity, Service, Region, Status, Rule) so every filter label renders untruncated.

2. **Findings Table Rightmost Column Clipped at `1440×900` (`src/pages/FindingsPage.tsx`, `src/pages/OverviewPage.tsx`)**
   - **Observed Behavior:** Inside the `1440×900` shell (`~1144px` content width next to the `248px` sidebar), the 8-column Findings table clipped the rightmost `Detected` header (`"D..."`) and date values (`"Dec..."`) inside the horizontal scroll container.
   - **Resolution:** Tightened horizontal cell padding (`px-2.5 py-2.5`), constrained `Est. Savings` disclosure column width (`min-w-[170px]`) and title column max-width (`max-w-[230px]`), and condensed date formatting (`Dec 26`) so all 8 columns fit cleanly within `1440×900` without horizontal table clipping.

3. **Overview Action Buttons Stacking on Tablet (`src/pages/OverviewPage.tsx`)**
   - **Observed Behavior:** At `1024×768` and `768×1024`, `"Evidence Assistant"` and `"Run Scan"` stacked vertically instead of remaining aligned side-by-side.
   - **Resolution:** Added `shrink-0` and kept the button pair inline (`flex-row items-center gap-2 shrink-0`) across tablet and desktop breakpoints.

---

## 3. Visual Inconsistencies

1. **Sidebar Active Link Color Transition Lag (`src/layouts/AppLayout.tsx`)**
   - **Observed Behavior:** Switching rapidly from `Scans` to `Costs` temporarily showed two highlighted items (`Scans` fading out while `Costs` text lagged on `#245C46` background).
   - **Resolution:** Removed slow `transition-colors` lag on sidebar active/inactive background swaps so active states snap cleanly with crisp `#FFFFFF` on `#245C46` contrast.

2. **Dense X-Axis Tick Labels on 30-Day Trend Chart (`src/charts/OverviewCharts.tsx`, `src/pages/CostsPage.tsx`)**
   - **Observed Behavior:** 30-day date ticks (`11-28`, `11-30`, `12-02`...) sat tightly packed with minimal breathing room.
   - **Resolution:** Added `minTickGap={26}` on `XAxis` components across trend charts for crisp date spacing.

---

## 4. Accessibility Problems

1. **Finding Row Title Used `<button>` Instead of Semantic `<Link>` (`src/pages/FindingsPage.tsx`)**
   - **Observed Behavior:** The Finding title control inside the Findings table was rendered as a `<button>` calling `navigate()`, preventing browser link context menus (open in new tab, copy link URL) and standard link semantics.
   - **Resolution:** Replaced the title `<button>` with a semantic React Router `<Link to={...}>` while preserving row navigation.

2. **Assistant Toggle Missing Explicit Expanded State (`src/pages/OverviewPage.tsx`, `src/pages/FindingDetailPage.tsx`, `src/pages/CostsPage.tsx`)**
   - **Observed Behavior:** The `"Evidence Assistant"` toggle button lacked `aria-expanded={assistantOpen}`.
   - **Resolution:** Added `aria-expanded={assistantOpen}` on the toggle button across Overview, Finding Detail, and Costs.

---

## 5. Responsive Issues

1. **Mobile Recharts Zero-Dimension Mount Warning (`src/pages/LandingPage.tsx`)**
   - **Observed Behavior:** At `390×844` mobile, the desktop hero preview (`hidden md:block`) mounted a Recharts `ResponsiveContainer` inside a `display: none` ancestor, triggering a Recharts `width(0) and height(0)` console warning.
   - **Resolution:** Gated the desktop Recharts `ResponsiveContainer` behind a media-query hook (`useMediaQuery('(min-width: 768px)')`) so hidden mobile containers never mount zero-width SVG charts.
   - **Viewport Overflow Check:** Verified `document.documentElement.scrollWidth <= window.innerWidth` (`overflow: false`) across all 5 tested viewports (`1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`) on both the public website and workstation routes.

---

## 6. Functionality Failures

1. **Deep-Link Reload Recovery in Demo Mode:** Fixed via non-sensitive `sessionStorage` demo marker in `src/hooks/useAuth.tsx` (see Critical Issue #1).
2. **All Interactive Workflows Verified Passing:** Landing page savings scenario switcher, `"Explore the demo"` entry, TopBar AWS Account / Region / Date Range filtering, Findings saved filter presets + inline status persistence, Finding Detail 8-section inspection + Evidence Assistant contextual Q&A (`Evidence Used` citations), Scans 4-stage simulated read-only scan + comparison delta, Costs date range + service drill-down + missing-data vs `$0.00` clarity, Remediation copy CLI/Terraform + human approval workflow, and Settings light/dark mode toggle all operated without runtime or console errors.
