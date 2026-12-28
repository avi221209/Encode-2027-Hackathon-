# Design System: SpendRight AI
**Product:** SpendRight AI — EnCode 2027 ("Spend It Right")  
**Architecture:** Zero-dependency Vanilla HTML5, CSS3, ES6+ JS (`web/styles.css`)

---

## 1. Visual Theme & Atmosphere

SpendRight AI is designed as a **calm, editorial finance and media-buying instrument**—closer to Stripe's billing ledgers, Linear's crisp workspaces, and Notion's paper hierarchy than an "AI chatbot."

- **Editorial restraint:** Warm off-white paper canvas, crisp white surfaces separated by `1px` warm-stone hairlines, generous whitespace, and clear typographic hierarchy.
- **Anti-slop discipline:** Strictly **no** purple/indigo gradients, **no** neon glows, **no** glassmorphism blur overlays, **no** dark-mode-only sci-fi chrome, and **no** cluttered filter sidebars.
- **Numerical honesty:** Every `₹` budget allocation, view forecast, ROI multiple, and `[P10–P90]` confidence interval uses tabular monospace numerals so a brand manager can scan numbers vertically like a financial statement.
- **Restrained signal color:** Color is reserved for real decisions—Deep Forest Emerald for verified efficiency and approved spending, and Warm Amber for `"Needs Review"` trade-offs and simulated fee-card disclosures.

---

## 2. Color Palette & WCAG AA Contrast Roles

| Token | Descriptive Name | Hex | Functional Role | Verified Contrast |
|---|---|---|---|---|
| `--bg-canvas` | Warm Alabaster Paper | `#FAF9F6` | Page background canvas | Base light surface |
| `--bg-surface` | Crisp White | `#FFFFFF` | Primary cards, inputs, tables, drawers | Base card surface |
| `--bg-subtle` | Soft Stone Wash | `#F3F2EE` | Table headers, secondary pills, range tracks | Subtle contrast surface |
| `--border-hairline` | Warm Stone Hairline | `#E5E4DF` | `1px` card, divider, and input borders | Structural separator |
| `--border-strong` | Slate Hairline | `#D4D3CD` | Hover borders and secondary button strokes | Interactive boundary |
| `--ink-primary` | Deep Charcoal Ink | `#18181B` | Headings, creator IDs, primary `₹` totals | `17.72:1` on `#FFFFFF`, `16.83:1` on `#FAF9F6` (AAA) |
| `--ink-secondary` | Muted Slate | `#52525B` | Descriptions, labels, agent reasoning prose | `7.73:1` on `#FFFFFF`, `7.34:1` on `#FAF9F6` (AAA) |
| `--ink-muted` | Quiet Pewter | `#71717A` | Micro-captions, timestamps, post-count metadata | `4.83:1` on `#FFFFFF` (AA) |
| `--accent-emerald` | Deep Forest Emerald | `#0F5132` | Primary CTAs, approved plan state, Verified status, ROI gains | `9.36:1` with `#FFFFFF` text (AAA) |
| `--accent-emerald-hover` | Pine Shadow | `#0B3D26` | Primary button hover/active state | `11.8:1` with `#FFFFFF` text (AAA) |
| `--accent-emerald-tint` | Soft Sage Wash | `#EDF7F1` | Verified badges, approved banner fill, positive diff cells | `8.55:1` with `#0F5132` text (AAA) |
| `--accent-amber` | Warm Amber | `#B45309` | `"Needs Review"` markers, simulated-fee borders/icons, 50% cap cues | `5.02:1` on `#FFFFFF`, `4.77:1` on `#FAF9F6` (AA) |
| `--accent-amber-ink` | Roasted Ochre | `#92400E` | Badge text on warm amber pill fills | `6.37:1` on `#FEF3C7` (AA+) |
| `--accent-amber-tint` | Soft Parchment Amber | `#FFFBEB` | `"Needs Review"` callout background, simulated-fee pill background | `4.84:1` with `#B45309` (AA) |
| `--accent-amber-pill` | Pale Gold Pill | `#FEF3C7` | High-legibility warning / simulated-card tag fill | `6.37:1` with `#92400E` (AA+) |
| `--danger-ink` | Deep Crimson | `#991B1B` | Infeasible constraint errors / failed audit state only | `7.60:1` on `#FEF2F2` (AAA) |
| `--danger-tint` | Pale Rose | `#FEF2F2` | Error alert surface | `7.60:1` with `#991B1B` (AAA) |

---

## 3. Typography Rules

- **Prose Sans-Serif (`--font-sans`):** `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`. Used for headings, plain-language goal inputs, agent conflict explanations, and action labels. Zero external font CDN requests required.
- **Numeric Monospace (`--font-mono`):** `'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, monospace` paired with `font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1;`.
  - **Mandatory rule:** Every `₹` budget figure (`₹10,00,000`), creator fee, view count, ROI multiple (`3.54x`), `[P10–P90]` confidence band, and backtest metric uses `.num` / `--font-mono`.
- **Scale & Hierarchy:**
  - Page Title (`H1`): `1.5rem` (`24px`), weight `650`, tracking `-0.02em`, line-height `1.25`.
  - Section Heading (`H2`): `1.0625rem` (`17px`), weight `600`, tracking `-0.015em`.
  - KPI Figure: `1.625rem` (`26px`) monospace, weight `600`, tracking `-0.02em`.
  - Body Prose: `0.9375rem` (`15px`), line-height `1.55`.
  - Metadata & Badges: `0.75rem` (`12px`), weight `500–600`, uppercase tracking `0.03em` only for micro-labels.

---

## 4. Component Stylings

* **Cards & Containers:** Crisp white (`#FFFFFF`) with `1px solid #E5E4DF` hairline borders, `10px` subtly rounded corners (`--radius-lg`), and whisper-light elevation (`0 1px 2px rgba(24, 24, 27, 0.03)`)—no drop-shadow haze or glowing outlines.
* **Buttons:**
  * **Primary (`Approve Plan` / `Build Plan`):** Deep Forest Emerald (`#0F5132`) fill, crisp white (`#FFFFFF`) text, `8px` corners, `min-height: 44px` on touch devices, darkening cleanly to `#0B3D26` on hover.
  * **Secondary (`Review Backtest` / `Export CSV`):** White (`#FFFFFF`) fill, `1px solid #D4D3CD` border, Charcoal Ink (`#18181B`) text, shifting to `#F3F2EE` on hover.
  * **Ghost (`Reset` / `Quick Sample`):** Transparent fill, Muted Slate (`#52525B`) text, `#F3F2EE` hover wash.
* **Inputs & Goal Prompt:** Full-width Crisp White (`#FFFFFF`) input or textarea with `1px solid #D4D3CD` border, `8px` corners, generous `14px 16px` padding, and clear `#0F5132` focus ring.
* **Status & Disclosure Badges:** Pill-shaped (`9999px`) tags with `1px` hairline borders:
  * `Verified` / `PASS`: `#EDF7F1` fill, `#0F5132` ink.
  * `Needs Review` / `Simulated Fee Card`: `#FEF3C7` fill, `#92400E` ink, `#B45309` dot/accent.
  * `Rising` / `Stable` / `Fading`: Clean neutral or emerald/slate pills without alarmist colors.
* **Confidence Band Visual (`[P10–P90]`):** Minimal horizontal track (`#F3F2EE`, `6px` height, rounded pill) showing the P10-to-P90 range bar in muted emerald (`#A7D7BE`) with a crisp `#0F5132` P50 median tick mark, accompanied by tabular `[P10 – P50 – P90]` figures directly underneath.
* **Conflict Trade-Off Callout:** Left `3px` Warm Amber (`#B45309`) accent rule inside a `#FFFBEB` surface explaining why a `"Rising"` + `"Needs Review"` creator is capped at `50%` (`1` test post instead of `3`).

---

## 5. Layout Principles & Responsive Breakpoints

- **No filter sidebars:** The entire brand manager journey lives inside a **single centered editorial column** (`max-width: 1120px`, horizontal padding `32px` on desktop, `16px` on mobile) so non-technical users never hunt across multi-pane dashboards.
- **Desktop (`1280×800`):**
  - Compact `64px` top header (brand mark, simulated-data disclosure pill, `"4/4 Backtest Proof"` button).
  - Plain-language Goal Bar + parsed constraint chips directly below.
  - `4-column` KPI summary strip (`Budget Cap`, `Allocated`, `Expected P50 Outcome`, `Safe Range [P10–P90]`).
  - `2-column` or clean `3-column` creator card grid (`repeat(auto-fill, minmax(320px, 1fr))`) with generous `20px` gaps, followed by the Pushback + Before/After Diff panel and bottom Approval Action bar.
- **Mobile (`375×812`):**
  - Single-column vertical stack (`16px` outer gutters).
  - KPI strip collapses to `2×2` or `1-column` (`>= 480px` 2-up, `< 480px` 1-up) with `0` horizontal scroll.
  - All interactive buttons and editable chips meet `44×44px` minimum tap targets.
- **Accessibility & Focus States:**
  - Every interactive element uses `:focus-visible { outline: 2px solid #0F5132; outline-offset: 2px; }`.
  - Respects `@media (prefers-reduced-motion: reduce)` by disabling transitions.
  - Includes `@media print` rules so clicking **"Print / Save PDF Brief"** produces a clean black-on-white procurement sheet.
