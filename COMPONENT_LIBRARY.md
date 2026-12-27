# FinSight — Component Library Specification

## 1. Primitives (`src/components/ui/`)

All primitives use semantic `--fs-*` tokens via Tailwind v4 `@theme inline`, support both Light and Dark modes automatically, expose `focus-visible` Teal rings, and enforce `whitespace-nowrap shrink-0` on clickable actions.

### Button (`button.tsx`)
| Variant | Light Appearance | Dark Appearance | Usage |
| :--- | :--- | :--- | :--- |
| `default` | Deep Teal `#087F75`, white text (`4.9:1`) | `#2AB8AA`, `#0B1220` text (`7.8:1`) | Primary action (Run Scan, Save, Sign In) |
| `authority` | Midnight Navy `#111C2E`, white text (`16.5:1`) | `#EDF3FA`, `#0B1220` text (`16.7:1`) | Landing primary CTA, high-authority confirm |
| `signal` | Mint `#A7E8D5`, `#0B1220` text (`12.8:1`) | `#1E4D4E`, `#E3F9F2` text | Highlighted secondary action |
| `secondary` | Subtle `#EDF2F6`, Navy text, 1px `#DCE4EC` | `#18263A`, `#EDF3FA`, 1px `#293B51` | Neutral secondary button |
| `outline` | Surface white, Navy text, 1px `#DCE4EC` | `#111C2E`, `#EDF3FA`, 1px `#293B51` | Toolbar buttons, exports, formula toggle |
| `ghost` | Transparent, muted text, subtle hover | Transparent, `#A2B1C3`, subtle hover | Navigation, collapse toggle, close icon |
| `destructive` | Crimson `#B42D39`, white text | `#DC4A57`, white text | Delete / reject irreversible actions |

Sizes: `sm` (`h-8 px-3 text-xs`), `default` (`h-9 px-3.5 text-sm`), `lg` (`h-11 px-5 text-sm`), `icon` (`h-9 w-9 p-0`).

### Card (`card.tsx`)
- Single-elevation flat surface: `rounded-lg border border-fs-border bg-fs-surface text-fs-ink`.
- `CardHeader`: `px-5 py-3.5 border-b border-fs-border-subtle flex flex-col gap-1`.
- `CardTitle`: `text-sm font-semibold tracking-tight text-fs-ink`.
- `CardDescription`: `text-xs text-fs-ink-muted`.
- `CardContent`: `p-5`.
- **Rule:** Never nest bordered `Card` components inside another bordered `Card`. Use hairline dividers (`border-t border-fs-border-subtle`) or subtle surface panels (`bg-fs-surface-subtle`).

### Form & Navigation Controls (`input.tsx`, `select.tsx`, `dropdown-menu.tsx`, `controls.tsx`)
- **Input:** `h-9` (or `h-10` on auth forms), `rounded-md`, `border-fs-border`, `bg-fs-surface`, `focus-visible:ring-2 focus-visible:ring-fs-teal`.
- **Select:** Radix Select trigger matching Input geometry; elevated popover (`bg-fs-surface-elevated shadow-fs-popover`) with Teal check indicator.
- **DropdownMenu:** Elevated popover with `rounded-md` border, crisp hover highlight (`bg-fs-surface-subtle`).
- **Switch:** Accessible Radix switch checking to Deep Teal (`bg-fs-teal-deep`).
- **Tabs:** Clean segmented container (`bg-fs-surface-subtle border border-fs-border p-1`) with active tab elevated (`bg-fs-surface text-fs-ink shadow-xs`).
- **Skeleton:** Quiet shimmer (`animate-pulse bg-fs-surface-subtle`) matching final row/chart dimensions.

---

## 2. Domain Components (`src/components/shared/`)

### FinSightMark (`FinSightMark.tsx`)
Custom geometric SVG logo mark shared across Sidebar, Landing Page, Auth Pages, and Docs. Clean precision grid/signal motif inside a Midnight Navy badge with Teal accent strokes (no raw text `"FS"` fallback box).

### Status Indicators (`StatusIndicators.tsx`)
All indicators pair **Icon + Label + Semantic Color** (zero hue-only signaling, zero pill capsules for static table metadata):
- `SeverityLabel`: `Critical` (ShieldAlert, crimson), `High` (AlertTriangle, amber), `Medium` (AlertCircle, info blue), `Low` (Info, muted slate).
- `StatusLabel`: `Open` (CircleDot, amber), `Accepted` (CheckCircle2, teal), `Ignored` (Slash, muted slate), `Resolved` (CheckCircle2, success).
- `DecisionLabel`: `Not Reviewed`, `Approved (Human)`, `Rejected`.
- `ScanStatusLabel`: `Completed`, `Running`, `Failed`.
- `ConfidenceLabel`: `High confidence`, `Medium confidence`, `Low confidence`.
- `AdvisoryBanner`: Subtle tinted warning/info banner (`role="note"`) for pricing caveats, demo posture, and AI boundaries.
- `ErrorStateCard`: Structured failure card (`role="alert"`) displaying error location, human-readable message, next recovery step, and Retry button.
- `EmptyStateCard`: Calm dashed neutral panel guiding users to the logical next action.

### SavingsAuditDisclosure (`SavingsAuditDisclosure.tsx`)
Expandable inline calculator showing:
- Exact estimated monthly figure in `IBM Plex Mono` labeled `(est., not realized)`.
- Deterministic formula string.
- AWS Price List source & retrieval timestamp.
- Input metrics summary.
- Explicit limitation note affirming that AI never calculates or alters dollar figures.

### Evidence Assistant Panel (`src/components/assistant/AiAssistantPanel.tsx`)
Right-hand investigation drawer combining:
- Context scope header (active finding or account range).
- Clear AI-boundary note (read-only explanation layer grounded in structured evidence).
- Prompt starter chips styled cleanly (subtle bordered buttons, not neon pills).
- Structured message bubbles with expandable evidence references and retry recovery.
