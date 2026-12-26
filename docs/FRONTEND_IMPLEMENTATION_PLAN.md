# Alpha OS Frontend Implementation Plan

Status updated: 2026-12-25 (IST). Grounded in the current App Router and
existing API/component architecture. No replacement backend, fake data source,
or duplicate frontend architecture is used.

## Prior phases (2026-12-24 pass)

- Blue/cyan accent tokens; Workstation sidebar collapse; Ctrl/⌘+K palette;
  instrument search → Market Lab symbol; health chips from `/api/health`.
- See git history and `docs/FRONTEND_AUDIT.md` for the baseline pass.

## Current phase — unified product shell & Trading Terminal (2026-12-25, extended 2026-12-26)

| Phase | Scope | Status | Exit criteria |
|---|---|---|---|
| 1 | Repository audit, design docs | **Complete** | `docs/design/*` (5 documents) written from the actual code |
| 2 | Unified shell (`AlphaShell`) | **Complete** | One shell at `/`: global header, 9 workspace tabs, sidebar, command palette, hash deep links |
| 3 | Workspace mapping | **Complete** | All 53 legacy views reachable; Office tabs moved into AI Office workspace |
| 4 | Trading Terminal | **Complete (Phase 1; limits listed in PRODUCT_UX_SPEC)** | Multiple watchlists, presets + persistence, chart overlays (SMA/BB/VWAP), RSI/MACD values, horizontal levels, order ticket with confirmation, charge estimate, risk check, unified blotter with CSV export, resizable/collapsible panels |
| 5 | Pre-trade charge estimate API | **Complete** | `POST /api/paper/estimate` → engine `paper.charges` |
| 6 | AI Office workspace | **Complete** | Office scene, conversation rail, activity, noticeboard, Telegram, CEO chat reused |
| 7 | Responsive and accessibility | **Complete** | Mobile drawer, skip link, focus rings, reduced motion, 390px check in E2E |
| 8 | Automated checks | **Complete** | tsc 0 errors, ESLint 0 errors, production build exit 0 |
| 9 | Browser E2E | **Complete — see `docs/FRONTEND_QA_REPORT.md`** | `scripts/e2e_browser.py` updated for the new IA + Terminal journey + mobile viewport check |
| 10 | Documentation and delivery | **Complete** | Audit, coverage, QA, regression, design docs updated; commit + push verified |

## Delivered changes in this pass

- `src/components/alpha/shell.tsx` — unified shell with 9 workspaces:
  Overview · Trading Terminal · Markets & Research · Quant Lab · Portfolio ·
  Risk Centre · AI Office · Activity & Reports · System & Settings.
- `src/components/alpha/terminal.tsx` — Trading Terminal workspace (Phase 1
  build-out: presets, multiple watchlists, indicators, levels, blotter, CSV).
- `src/lib/indicators.ts` — pure indicator math (SMA, EMA, RSI, MACD,
  Bollinger, VWAP) over stored bars.
- `src/components/alpha/price-chart.tsx` — optional overlay lines and price
  levels on the existing lightweight-charts candlestick chart.
- `src/components/alpha/ai-office.tsx` — AI Office workspace reusing the
  existing office components and `/api/office/state` SSE contract.
- `src/components/alpha/../app/api/paper/estimate/route.ts` — charge estimate.
- `src/app/page.tsx` — now mounts `AlphaShell`.
- `scripts/e2e_browser.py` — updated navigation plus new Terminal, deep-link
  and mobile checks; all prior paper/kill-switch/audit/settings flows kept.
- No npm/Bun dependency added. No Prisma schema change. No trading/risk rule
  change. No backend API contract changed (one additive endpoint).

## Execution constraints

- Live trading remains disabled in code.
- Existing financial calculations untouched; charge estimate delegates to the
  deterministic Python engine.
- Do not claim visual acceptance from compilation alone — browser evidence is
  recorded in `docs/FRONTEND_QA_REPORT.md`.
