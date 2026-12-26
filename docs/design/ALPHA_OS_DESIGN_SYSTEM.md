# Alpha OS — Design System

Date: 2026-12-25 · Branch: feature/alpha-os-futuristic-frontend

## Tokens (existing `src/app/globals.css`)

| Token | Dark | Light | Use |
|---|---|---|---|
| `--background` | `#080D18` | `#080D18` | App canvas |
| `--card` | `oklch(0.184 0.016 256)` | white | Panels, cards |
| `--primary` | `oklch(0.72 0.14 225)` (cyan-blue) | `oklch(0.58 0.16 235)` | Accent, active nav, focus |
| `--border` | `oklch(1 0 0 / 8%)` | `oklch(0.905 0.01 255)` | Hairlines |
| `--muted-foreground` | `oklch(0.73 0.012 252)` | `oklch(0.52 0.02 255)` | Secondary text |
| `--destructive` | `oklch(0.68 0.19 22)` | `oklch(0.577 0.245 27.325)` | Errors |
| `--radius` | `0.75rem` | same | Modest rounding |

Semantic colors (Tailwind classes used across components):

- Gain / positive: `emerald-500/400`; Loss / negative: `red-500/400`;
  Warning: `amber-500/400`; Simulated: `violet-400/500`.
- Market data labels: MOCK amber, UNOFFICIAL orange, SIMULATED violet,
  LIVE only when a live feed is actually authorized.

## Typography

- UI: Geist Sans (`--font-geist-sans`), 13–14px body, 10–11px metadata,
  20–24px section titles.
- Financial values: `.num` utility → Geist Mono, tabular numerals,
  `letter-spacing: -0.02em`. Right-aligned in tables.
- Tracking: eyebrow labels use uppercase 10px `tracking-[0.18em]`.

## Spacing and layout

- Content max width: `max-w-[1600px]`, padding `p-4 sm:p-6`.
- Grid gap: `gap-3` for KPI rows, `gap-4` for panels.
- Header height 56px (`h-14`); sidebar width 256px expanded / 64px collapsed.
- Terminal: three columns with drag dividers; min widths 220px / 400px / 320px.

## Shared components (`src/components/alpha/shared.tsx`)

Existing primitives are reused, not duplicated:

`Kpi`, `SectionTitle`, `NoticeBox`, `Loading`, `ErrorNote`, `Sparkline`,
`Meter`, `AnimatedNumber`, `Stagger`, `StaggerItem`, `MockBadge`,
`UnofficialBadge`, `SimBadge`, `VerdictBadge`, `ResearchDisclaimer`, `fmt`
(inr, pct, num, time, ago), `api`, `EASE_OUT`, `pnlCls`.

UI kit (`src/components/ui/`): `Button`, `Badge`, `Card`, `Input`, `Label`,
`Skeleton`, `Switch`, `Table`, `Tabs`, `Sheet`, `ScrollArea`, `Toast`.
No new UI dependency was added.

## New patterns in the unified shell

- **Workspace tab bar**: `role="tablist"` + `role="tab"` with
  `aria-selected`, active underline pill.
- **Sidebar sub-nav**: buttons with `aria-current="page"`, 8px dot active
  marker, keyboard focus ring from global `outline-ring/50`.
- **Breadcrumb**: `WORKSPACE / view` in 10px uppercase muted text.
- **Trading ticket**: segmented BUY (emerald) / SELL (red) toggle; labelled
  numeric inputs with `.num`; risk check rows with status dot; result banner
  colored by outcome.
- **Resizable divider**: 6px hit area with `cursor-col-resize`; pointer capture
  updates column width; hidden on mobile (panels stack).

## Motion

- `MotionConfig reducedMotion="user"` wraps the shell.
- View transitions: 320ms fade/translate; nav active pill uses spring.
- CSS `@media (prefers-reduced-motion: reduce)` disables all office/ambient
  animations and transitions.
- Chart and market-monitoring surfaces avoid decorative animation.

## Accessibility

- Skip link to `#alpha-main`.
- All interactive elements are native `button`/`input`/`select` with labels
  (`aria-label` where icon-only).
- Dialogs use Radix with title/description.
- Focus visible ring via existing global rule.
- Color is never the only signal (text labels accompany gain/loss states).
