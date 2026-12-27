# FinSight — Application Layout Specification

## 1. Shell Architecture

The authenticated workspace (`/app/*`) uses a disciplined **Sidebar + Sticky Utility Header + Single-Column Scrolled Viewport** pattern.

```
┌──────────────────┬─────────────────────────────────────────────────────────────┐
│  Sidebar         │  Sticky Top Utility Bar (56px / h-14)                       │
│  240px expanded  │  [Menu] [Account ▾] [Region ▾] [Range ▾]   [Sync] [🔔][◐][👤]│
│  68px collapsed  ├─────────────────────────────────────────────────────────────┤
│                  │  Compact Posture Notice (Demo / Read-Only AWS)              │
│  • Overview      ├─────────────────────────────────────────────────────────────┤
│  • Findings      │                                                             │
│  • Scans         │  Main Viewport (max-w-[1440px] mx-auto, p-4 sm:p-6)         │
│  • Costs         │  12-column responsive CSS grid                              │
│  • Remediation   │                                                             │
│  • Settings      │                                                             │
│                  │                                                             │
│  Read-only IAM   │                                                             │
│  [Collapse]      │                                                             │
└──────────────────┴─────────────────────────────────────────────────────────────┘
```

### Sidebar Behavior
- **Expanded (`lg+`):** `240px` fixed width (`lg:w-[240px]`), solid `--fs-surface` background with 1px right border (`border-fs-border`).
- **Collapsed (`lg+`):** `68px` rail showing centered icons with native `title` tooltips and `aria-label` clarity.
- **Mobile / Tablet (`< lg`):** Off-canvas drawer (`w-[256px]`) sliding over a dimmed Midnight Navy backdrop (`bg-[#0B1220]/55`). Automatically closes on route change.
- **Active Route Indicator:** Subtle `bg-fs-teal-soft text-fs-teal-deep` (dark: `bg-fs-teal-soft text-fs-teal`) with a crisp left `2px` bar indicator (`bg-fs-teal-deep dark:bg-fs-teal`) inside the nav item — refined, unmistakable, and quieter than a heavy solid block.
- **Brand Mark:** Custom geometric FinSight SVG monogram (precision dual-axis cost signal inside a rounded Midnight Navy square with Teal mark) paired with `FinSight` wordmark.

### Sticky Top Utility Bar (`h-14` / `56px`)
- **Left cluster:** Mobile drawer button (`< lg`), AWS Account selector, Region selector (`sm+`), Date Range selector (`md+`). All controls `h-9`, `whitespace-nowrap`, crisp borders.
- **Right cluster:** Freshness / sync metadata (`xl+`, unboxed monospace with clock icon), Notifications dropdown with unread count badge, Theme toggle (Light / Dark), User Profile dropdown.
- **Height & density:** Tighter `56px` height maximizes above-the-fold financial data visibility at `1280×800` and `1440×900`.

### Persistent Advisory Banner
- Slim single-line bar below the top utility header communicating whether the workspace is displaying **Demo Data (not connected to AWS)** or **Read-Only AWS Posture**.
- Uses muted amber warning surface (`bg-fs-warning-soft text-fs-warning-ink`) with a crisp icon instead of a decorative pulsing dot, plus a right-aligned link to `/app/settings`.

---

## 2. Responsive Breakpoints

Tested across 5 canonical viewports:

| Breakpoint | Dimensions | Sidebar | Top Bar Controls | Grid Adaptation |
| :--- | :--- | :--- | :--- | :--- |
| Desktop Wide | `1440×900` | Expanded `240px` | All visible incl. freshness | Full 4-col KPI, 8/4 charts, full dense tables |
| Desktop Laptop | `1280×800` | Expanded `240px` | All except freshness (<xl) | Full 4-col KPI, 8/4 or 7/5 charts, tables fit cleanly |
| Tablet Landscape | `1024×768` | Expanded/Collapsible | Account, Region, Range | 2-col or 4-col KPI, stacked side-by-side panels where cramped |
| Tablet Portrait | `768×1024` | Off-canvas drawer | Menu, Account, Region, Range | 2-col KPI, stacked analysis sections, horizontal table scroll |
| Mobile Phone | `390×844` | Off-canvas drawer | Menu, Account, Bell, Theme, Profile | 1-col KPI, single-column stacked cards, overflow-x tables or stacked list rows |

---

## 3. Contextual Drawer — Evidence Assistant

- On desktop (`xl+`), the Evidence Assistant opens as a clean fixed right-hand drawer (`w-[380px]`) or docked side panel that never crushes KPI figures below readable widths.
- On smaller viewports (`< xl`), it overlays cleanly as a full-height sheet with a backdrop and explicit Close button (`Escape` key closes it).

---

## 4. Public Layout (`/` Landing, `/login`, `/signup`, `/docs`, `/legal/*`)

- **Landing Header:** Sticky `64px` translucent surface with FinSight logo mark, navigation links (`Product`, `Features`, `Security`, `Docs`, `GitHub`), **Dark Mode toggle**, and `Sign in` / `Open Workspace` actions. Both desktop and mobile menus include the theme toggle.
- **Public Content Container:** `max-w-[1200px]` centered with generous vertical breathing room (`py-16`–`py-24`) contrasting clearly against the higher-density `/app/*` workstation.
- **Auth Pages (`/login`, `/signup`):** Centered dual-column desktop panel (`max-w-[960px]`) pairing a calm Midnight Navy security/posture panel with the clean sign-in form; collapses to a focused single card on mobile.
