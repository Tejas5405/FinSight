# FinSight — Color System (`Precision Control Room`)

## 1. Brand & Neutral Foundation

Every visual token is defined as a CSS custom property in `src/index.css` and exposed to Tailwind CSS v4 via `@theme inline` (`bg-fs-*`, `text-fs-*`, `border-fs-*`). Hardcoded hex strings inside page components are avoided in favor of semantic tokens.

| Role | Token | Light Mode | Dark Mode | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| Canvas Background | `--fs-canvas` | `#F4F7FA` (Cloud Canvas) | `#0B1220` (Abyss Navy) | Main viewport background |
| Primary Surface | `--fs-surface` | `#FFFFFF` (Surface White) | `#111C2E` (Midnight Navy) | Cards, header, sidebar, tables |
| Subtle Surface | `--fs-surface-subtle` | `#EDF2F6` | `#18263A` (Secondary Surface) | Table headers, segmented controls, code blocks, hover rows |
| Elevated Surface | `--fs-surface-elevated` | `#FFFFFF` | `#203149` | Popovers, dropdowns, floating tooltips, drawer headers |
| Primary Ink | `--fs-ink` | `#111C2E` (Midnight Navy) | `#EDF3FA` | Headings, primary data values, active text |
| Secondary Ink | `--fs-ink-secondary` | `#26364B` (Deep Slate) | `#CBD6E4` | Subheadings, strong labels |
| Muted Ink | `--fs-ink-muted` | `#4E6075` | `#A2B1C3` | Metadata, axis labels, placeholders, helper copy |
| Hairline Border | `--fs-border` | `#DCE4EC` | `#293B51` | Primary card, header, and input boundaries |
| Subtle Divider | `--fs-border-subtle` | `#E7EDF3` | `#1F2F44` | Table rows, internal card rules |
| Brand Navy | `--fs-navy` | `#111C2E` | `#172438` | Authority surfaces, sidebar accent mark, landing dark blocks |

---

## 2. Primary Action & Accent Tokens

| Role | Token | Light Mode | Dark Mode | WCAG Note |
| :--- | :--- | :--- | :--- | :--- |
| Primary Action Fill | `--fs-teal-deep` | `#087F75` | `#2AB8AA` | Light: white text (`4.9:1` AA). Dark: `#0B1220` ink (`7.8:1` AAA). |
| Primary Action Hover | `--fs-teal-deep-hover` | `#06675F` | `#4ED1C4` | Preserves AA/AAA on hover |
| Brand Teal Accent | `--fs-teal` | `#16A99A` | `#3CCBC0` | Focus rings, active chart series, graphic icons (never small white text on `#16A99A`) |
| Mint Highlight | `--fs-mint` | `#A7E8D5` | `#163B3D` | Selection highlight (`#0B1220` text in light, `#A7E8D5` text in dark) |
| Mint Subtle Surface | `--fs-teal-soft` | `#E7F6F4` | `#122D33` | Active nav rail tint, subtle selected states |

---

## 3. Semantic State Tokens

Never rely on color alone — always pair with icons and explicit text labels.

| Semantic State | Foreground Light | Foreground Dark | Soft Surface Light | Soft Surface Dark | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Success / Confirmed** | `#126B58` | `#4FD4B8` | `#E7F5F1` | `#112A2A` | Completed scans, human-approved remediation, verified spend *decreases* |
| **Warning / Advisory** | `#9A630C` | `#EDB456` | `#FDF5E7` | `#292115` | High severity, demo/advisory banners, spend increases, medium confidence |
| **Critical / Error** | `#B42D39` | `#F47C86` | `#FDEEEF` | `#2F191F` | Critical findings, failed scans, API errors, destructive actions |
| **Information / Active** | `#2B629E` | `#74AEF2` | `#EBF3FB` | `#15253B` | Medium severity, running scans, AI-boundary context, links |
| **Neutral / Ignored** | `#4E6075` | `#A2B1C3` | `#EDF2F6` | `#18263A` | Low severity, ignored findings, baseline comparison bars |

### Financial Semantics Guardrail (Mandatory)
- **Potential / Estimated Savings:** Render in **Deep Teal / Slate (`#087F75` light / `#4ED1C4` dark)** and ALWAYS accompany with explicit `(est., not realized)` context so users never mistake modeled potential for realized billing reductions.
- **Confirmed Billing Spend Decrease:** Render in semantic **Success (`#126B58` / `#4FD4B8`)** with negative signed delta (`-$420`).
- **Confirmed Billing Spend Increase:** Render in semantic **Warning (`#9A630C` / `#EDB456`)** (or Critical if anomalous spike) with positive signed delta (`+$610`).

---

## 4. Data Visualization Palette

| Series Order | Name | Light Hex | Dark Hex | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Primary | Precision Teal | `#0F968A` | `#3CCBC0` | Primary trend line, current period, top savings rule |
| Secondary | Cobalt Blue | `#3F7AD6` | `#6B9FF0` | Comparative metric, secondary service series |
| Tertiary | Slate Violet | `#6E63C4` | `#988EE3` | Storage / RDS breakdown series |
| Quaternary | Sky Cyan | `#1F91A3` | `#56BFD0` | Network / auxiliary telemetry |
| Baseline | Muted Slate | `#94A3B4` | `#5C7189` | Prior period comparison bar |
| Alert / Increase | Amber Gold | `#C98520` | `#EAB154` | CPU warning series, spend increases, high severity |
| Critical | Signal Crimson | `#C4434E` | `#EE707B` | Critical severity count, anomaly threshold |

---

## 5. Contrast Verification Summary

- `#111C2E` on `#F4F7FA`: **15.4:1** (AAA)
- `#111C2E` on `#FFFFFF`: **16.5:1** (AAA)
- `#4E6075` on `#FFFFFF`: **6.5:1** (AA)
- `#FFFFFF` on `#087F75`: **4.9:1** (AA)
- `#0B1220` on `#A7E8D5`: **12.8:1** (AAA)
- `#EDF3FA` on `#0B1220`: **16.7:1** (AAA)
- `#EDF3FA` on `#111C2E`: **15.1:1** (AAA)
- `#A2B1C3` on `#111C2E`: **7.9:1** (AAA)
- `#A2B1C3` on `#18263A`: **6.7:1** (AA)
- `#0B1220` on `#2AB8AA`: **7.8:1** (AAA)
- `#4ED1C4` on `#111C2E`: **9.1:1** (AAA)
- `#EDB456` on `#111C2E`: **9.4:1** (AAA)
- `#F47C86` on `#111C2E`: **6.4:1** (AA)
- `#74AEF2` on `#111C2E`: **7.1:1** (AAA)
