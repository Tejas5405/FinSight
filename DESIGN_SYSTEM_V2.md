# FinSight — Design System V2 (`Precision Control Room`)

## 1. Identity & Design Philosophy

**Identity:** Precision Control Room  
**Tagline:** *Financial Precision × Infrastructure Intelligence*

FinSight V2 transforms the interface from a warm editorial theme into a crisp, high-trust enterprise FinOps workstation inspired by institutional financial terminals, disciplined issue trackers, and cloud observability consoles — while preserving an original identity anchored in **Midnight Navy**, **Cloud Canvas**, and **Precision Teal**.

### Core Design Principles
1. **Authority through restraint:** Neutral surfaces and crisp 1px borders (`#DCE4EC` light / `#293B51` dark) carry the layout; color is reserved for actions, data series, and semantic risk.
2. **Evidence before claims:** Every potential savings figure is explicitly labeled `(est., not realized)` and distinguished visually from confirmed/realized billing changes.
3. **Tabular precision:** All currency figures, percentages, timestamps, account IDs, and resource ARNs render in `IBM Plex Mono` with `font-variant-numeric: tabular-nums`.
4. **Zero ornamental clutter:** Static metadata uses unboxed text with `·` separators rather than rounded pill capsules. No decorative pulsing dots, thick left accent bars, glassmorphic glows, or nested bordered cards inside bordered cards.
5. **Dual-mode parity:** Light mode optimizes daytime executive review (`#F4F7FA` Cloud Canvas); Dark mode optimizes extended engineering triage (`#0B1220` Abyss Navy) with optically compensated borders and WCAG 2.2 AA contrast.

---

## 2. Typography Scale

Loaded Google Fonts (preserved across the codebase):
- **UI & Display:** `Inter` (`400`, `500`, `600`, `700`), `font-feature-settings: "cv02", "cv03", "cv04", "cv11"`
- **Financial & Telemetry Data:** `IBM Plex Mono` (`400`, `500`, `600`) with `tabular-nums`

| Role | Font Family | Size | Weight | Line Height | Letter Spacing | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Hero Display | Inter | `2.75rem`–`3.5rem` (44–56px) | `700` | `1.08` | `-0.03em` | Public landing headline |
| Section Display | Inter | `1.75rem`–`2rem` (28–32px) | `600` | `1.2` | `-0.025em` | Landing sections, auth headings |
| Page Title (H1) | Inter | `1.375rem` (22px) | `600` | `1.25` | `-0.02em` | Workspace page titles |
| Card Title (H2/H3) | Inter | `0.875rem` (14px) | `600` | `1.35` | `-0.01em` | Section headers, drawer headers |
| KPI Value | IBM Plex Mono | `1.5rem`–`1.75rem` (24–28px) | `600` | `1.15` | `-0.02em` | Primary numeric callouts |
| Body Default | Inter | `0.875rem` (14px) | `400` | `1.5` | `0` | Prose, explanations, empty states |
| UI Compact | Inter | `0.75rem`–`0.8125rem` (12–13px) | `500` | `1.4` | `0` | Table cells, nav links, controls |
| Micro / Meta | IBM Plex Mono / Inter | `0.6875rem` (11px) | `500` | `1.35` | `0.01em` | Timestamps, axis ticks, column headers |

Minimum readable font size is `11px` (`0.6875rem`) for micro timestamps and table column labels; body and interactive controls stay at `12px`–`14px`.

---

## 3. Spacing, Grid & Radii

Base unit: **4px / 8px** scale.

- **Workspace padding:** `16px` mobile (`p-4`), `24px` desktop (`sm:p-6`), max width `1440px` centered.
- **Section rhythm:** `20px`–`24px` vertical gap between major dashboard bands.
- **Card padding:** `16px`–`20px` header (`px-5 py-3.5`), `20px` content (`p-5`).
- **Grid:** 12-column responsive layout (`grid-cols-12`) for dashboard composition:
  - KPI Strip: `grid-cols-1 sm:grid-cols-2 xl:grid-cols-4`
  - Primary Analysis Row: `lg:col-span-8` + `lg:col-span-4` (or `7 / 5` split)
  - Side-by-side Comparisons: `lg:grid-cols-2`
- **Dense Table Rows:** `40px`–`44px` minimum height with crisp 1px horizontal hairline dividers (`border-fs-border-subtle`).

### Border Radii (Restrained Control Room Geometry)
- `--radius-xs`: `4px` (inline code tags, micro indicators, chart bar tips)
- `--radius-sm`: `6px` (buttons, inputs, selects, dropdown items, sidebar active link)
- `--radius-md`: `8px` (cards, tables, banners, tooltips, drawers)
- `--radius-lg`: `10px` (public showcase frames, auth panels)

---

## 4. Elevation & Motion

- **Single-elevation depth:** Primary workspace surfaces sit flat on Cloud Canvas (`#F4F7FA` / `#0B1220`) separated by 1px borders. Avoid drop shadows on static cards.
- **Floating overlays only:** Dropdown menus, select popovers, tooltips, and slide-over drawers use subtle elevation (`0 8px 24px -6px rgba(11, 18, 32, 0.14)` light / `0 12px 32px -8px rgba(0, 0, 0, 0.55)` dark).
- **Motion discipline:**
  - Control hover/focus transitions: `150ms cubic-bezier(0.2, 0, 0, 1)`
  - Sidebar collapse & drawer transitions: `180ms–220ms ease-out`
  - Charts render statically (`isAnimationActive={false}`) to prevent jitter during account/region filtering.
  - Full `@media (prefers-reduced-motion: reduce)` override disables all non-essential transitions and smooth scrolling.

---

## 5. Accessibility Baseline (WCAG 2.2 AA)

- Text contrast ≥ `4.5:1` for normal text, ≥ `3:1` for large text and UI boundaries.
- Primary buttons use **Deep Teal `#087F75`** with white text (`4.9:1`) or **Midnight Navy `#111C2E`** with white text (`16.5:1`). Teal `#16A99A` is reserved for graphical marks, focus rings, dark-surface icons, or fills paired with dark ink `#0B1220`.
- Visible `focus-visible` ring (`2px` Teal/Bright Teal with `2px` offset) on every interactive element.
- Semantic HTML landmarks (`<aside>`, `<header>`, `<nav>`, `<main>`), explicit `aria-label` attributes on icon buttons, `aria-expanded` on disclosures, `role="status"` / `role="note"` / `role="alert"` on banners and errors.
- No state conveyed by hue alone: severity, status, approval, and confidence always pair color + icon + text label.
