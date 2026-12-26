# Alpha OS Frontend Page Coverage

Inventory updated: 2026-12-25 (IST). The app has four URL page files; `/` now
renders the unified `AlphaShell` with nine workspaces. Full workspace → view →
component → API mapping is in `docs/design/ALPHA_OS_INFORMATION_ARCHITECTURE.md`.

## URL routes

| Route | Entry/component | Backend/data source | Current coverage |
|---|---|---|---|
| `/` | `src/app/page.tsx` → `AlphaShell` | `/api/health`, `/api/instruments`, plus each view's existing APIs | Implemented; browser E2E verified (see QA report) |
| `/login` | `src/app/login/page.tsx` → `LoginForm` | `/api/auth/setup`, `/api/auth/login` | Verified in browser E2E (login/logout flows) |
| `/market-lab` | `src/app/market-lab/page.tsx` → `MarketLab` | `/api/market-lab/*`, `/api/strategies`, `/api/paper/portfolio`, `/api/risk`, `/api/fno` | Unchanged; standalone page kept |
| `/capital` | `src/app/capital/page.tsx` → `CapitalManagement` | `/api/capital/*` | Unchanged; standalone page kept |

## Unified shell workspaces (primary navigation — `role=tab`)

| Workspace | Default view | Views included |
|---|---|---|
| Overview | `overview` | Overview |
| Trading Terminal | `terminal` | Trading Terminal (new), Paper Trading, Intraday Desk, Senior Trader Desk |
| Markets & Research | `marketlab` | Market Lab, Market Monitor, Stock Scanner, Market Intelligence, F&O Intelligence, Event Calendar, Regime Monitor, AI Committee, Recommendations, Decision Intelligence, PIA, Suggestions, Discovery, Pipeline, MDE Overview/Providers/Live/F&O/Quality/History/Connections/Agent Activity |
| Quant Lab | `lab` | Backtest Lab, Tournament (ROADMAP), Model Performance, Learning Intelligence |
| Portfolio | `capital` | Capital Management, Daily Budget, Owner Financials, Assignments, Day-End Reports |
| Risk Centre | `risk` | Risk Management, Approval Centre |
| AI Office | `office` | The Office, Live Activity, Noticeboard, Telegram, Boss Dashboard, Chief Trading, Companions, Department HQ, CEO ↔ Managers, Decision Ledger, Knowledge Center, Skill Center, Skills Centre, Training Centre, Repository & Skills Sync, GitHub Intelligence |
| Activity & Reports | `operations` | Operations Center, Compliance & Audit, Agent Leaderboard |
| System & Settings | `providers` | Data Providers, Settings |

## Global shell controls

| Control | Action | Data source |
|---|---|---|
| Workspace tabs | Switch workspace and show its views in the sidebar | Static workspace map |
| Sidebar collapse/expand | Changes sidebar width and stores preference | `localStorage` key `alpha-sidebar-collapsed` |
| Command palette (`Ctrl/⌘+K`) | Search views and instruments; view → open in place; instrument → Trading Terminal | Workspace map + owner-authorized `/api/instruments?q=...` |
| Hash deep links | `#/workspace/view`; refresh and back/forward restore the view | `window.location.hash` |
| Header chips | Engine / LLM / Data status; IST clock; `PAPER · LIVE DISABLED`; kill-switch badge | `/api/health` |
| Skip link | Keyboard users jump to `#alpha-main` | — |

## Trading Terminal (new)

| Panel | Data source |
|---|---|
| Watchlist + filter | `/api/market-lab/overview` |
| Instrument header, metrics | `/api/market-lab/symbol` |
| 1D / 5M candlestick chart | `PriceChart` with stored `dailyBars` / `intradayBars` |
| Deterministic indicator snapshot | `indicators` from `/api/market-lab/symbol` |
| Order ticket | `POST /api/paper/orders` (existing contract) |
| Estimated capital impact | qty × price vs `/api/paper/portfolio` cash |
| Estimated statutory charges | `POST /api/paper/estimate` → engine `paper.charges` |
| Pre-trade risk check | `/api/risk` (kill switch, trading enabled, risk budget, open positions) |
| Multiple watchlists (create/delete/add/remove/filter/sort) | `/api/market-lab/overview` + `localStorage` `alpha-watchlists` |
| Chart indicators: SMA 20/50/200, Bollinger (20,2), VWAP overlays | `src/lib/indicators.ts` on stored bars |
| RSI 14 + MACD (12,26,9) values and sparklines | `src/lib/indicators.ts` on stored bars |
| Drawing: horizontal price levels per symbol | `localStorage` `alpha-chart-levels` → lightweight-charts price lines |
| Workspace presets (Intraday, Scalping, Swing, Options, Research) + Reset layout | `localStorage` `alpha-terminal-config` |
| Unified blotter: Orders / Positions / Trades + status filter + CSV export | `/api/paper/orders`, `/api/paper/portfolio`, `/api/paper/journal` |
| Order confirmation step + product select | `POST /api/paper/orders` (existing contract) |
| Panel collapse (buttons, Ctrl/⌘+B, Ctrl/⌘+E), save (Ctrl/⌘+S) | `localStorage` |
| Resizable columns | Pointer-capture dividers (desktop) |

## Named controls preserved for existing flows

- `input[placeholder="SYMBOL"]` and `Place order (SIMULATED)` — Paper Trading
  ticket unchanged; Terminal ticket uses `#terminal-symbol`
  (`placeholder="SYMBOL"`) and opens an explicit `Confirm SIMULATED order` step.
- `ENGAGE KILL SWITCH` / `Lift kill switch (confirm)` — Risk Management unchanged.
- `Sign out` — Settings unchanged.
- `data-workspace` on workspace tabs; `data-view` on sidebar view buttons —
  selectors used by `scripts/e2e_browser.py`.

## Not covered / known limits

- Backtest Lab and Tournament remain roadmap/scaffold views where marked.
- No market-data provider, strategy return, P&L, agent progress, or chart value
  was added as hardcoded demonstration data.
- OfficeApp source file is kept but no longer mounted at `/`.
