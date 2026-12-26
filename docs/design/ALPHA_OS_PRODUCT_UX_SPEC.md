# Alpha OS — Product UX Specification

Date: 2026-12-25 · Branch: feature/alpha-os-futuristic-frontend

## Product identity

Alpha OS is an Indian quantitative trading terminal combined with an AI
investment research office. It serves four user roles:

1. Active stock and F&O traders.
2. Quantitative researchers.
3. Portfolio managers.
4. The Alpha OS owner supervising autonomous AI employees.

Markets are NSE/BSE. Paper trading is the default. Live trading is disabled in
code (`LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false`).

## Design principles

- Trader workflows first: overview → instrument → chart → order → risk → portfolio.
- Deterministic risk engine computes money; AI agents research and propose only.
- Every price, P&L, status and agent state comes from real backend data.
- Data provenance (source, timestamp, label) is always visible.
- Dense but readable; dark-first; monospaced numerals for financial values.
- One unified shell; no second application.

## Information architecture (9 workspaces)

| Workspace | Purpose | Primary sub-views |
|---|---|---|
| Overview | Command center: equity, P&L, risk, regime, active research | Overview |
| Trading Terminal | Multi-panel trading workspace | Trading Terminal (new), Paper Trading, Intraday Desk, Senior Trader Desk |
| Markets & Research | Market intelligence, strategy research, AI committee, data engineering | Market Lab, Market Monitor, Stock Scanner, Market Intelligence, F&O Intelligence, Event Calendar, Regime Monitor, AI Committee, Recommendations, Decision Intelligence, PIA, Suggestions, Discovery, Pipeline, 8 MDE views |
| Quant Lab | Backtests, tournament, models and learning | Backtest Lab, Strategy Tournament (ROADMAP), Model Performance, Learning Intelligence |
| Portfolio | Capital and portfolio accounting | Capital Management, Daily Budget, Owner Financials, Assignments, Day-End Reports |
| Risk Centre | Risk controls and approvals | Risk Management, Approval Centre |
| AI Office | Virtual office, agents, knowledge and skills | The Office, Live Activity, Noticeboard, Telegram, Boss Dashboard, Chief Trading, Companions, Department HQ, CEO ↔ Managers, Decision Ledger, Knowledge Center, Skill Center, Skills Centre, Training Centre, Repository Sync, GitHub Intelligence |
| Activity & Reports | Operations, audit, leaderboard | Operations Center, Compliance & Audit, Agent Leaderboard |
| System & Settings | Providers and settings | Data Providers, Settings |

All 53 existing workstation views remain reachable; nothing was removed.
The former Office shell (Office tabs, office scene, CEO chat) now lives inside
the AI Office workspace of the single shell. The `/` route renders the unified
shell. `/login`, `/market-lab` and `/capital` remain unchanged.

## Trading Terminal specification

Layout (desktop): three columns with drag-resizable dividers and collapse
toggles; the unified blotter spans the width below. On mobile the panels stack
vertically.

1. **Watchlist panel** — multiple named watchlists persisted in localStorage
   (`alpha-watchlists`), seeded once from `/api/market-lab/overview`
   (`watchlist` + `stocks`). Create list, delete list, add current symbol,
   remove row, filter, sort (list / % change / symbol). Each row shows LTP, %
   change and a `NO DATA` marker when an instrument has no stored price.
   Clicking a row selects the instrument and syncs every linked panel.
2. **Chart workspace** — instrument header (symbol, name, exchange, segment,
   F&O badge, source label, LTP, change, day high/low, volume), timeframe
   1D/5M, candlestick + volume chart from `PriceChart` with stored bars from
   `/api/market-lab/symbol`. Indicator toggles: SMA 20/50/200, Bollinger
   (20,2), VWAP drawn as overlay lines on the chart; RSI 14 and MACD
   (12,26,9) shown as latest values and sparklines in the computed-indicator
   card. All values are computed locally from the stored bars by
   `src/lib/indicators.ts` (no look-ahead, no fabricated data). Drawing tool:
   horizontal price levels added by price, drawn as chart price lines and
   saved per symbol (`alpha-chart-levels`). Instrument detail grid shows prev
   close, SMA 50, 52-week range, sector, last bar time, data source/freshness
   and states that market depth is unavailable (no order-book source).
3. **Order ticket** — instrument input (`placeholder="SYMBOL"`), side
   BUY/SELL, quantity, order type MARKET/LIMIT, limit price, optional
   stop-loss/target, product INTRADAY/DELIVERY, validity DAY/GTC. Shows
   notional value, available paper cash, capital-impact check, estimated
   statutory charges from `/api/paper/estimate` (engine `paper.charges`) and a
   pre-trade risk-check summary (kill switch, trading enabled, risk budget,
   risk-based suggested quantity, open positions). Submission is two-step:
   click **Place order (SIMULATED)**, review the summary, then click
   **Confirm SIMULATED order**. The backend `/api/paper/orders` response
   decides the result banner; rejection shows the backend error code and
   message. No fake success is ever shown. Live execution is disabled in code.
4. **Unified blotter** — tabs Orders / Positions / Trades (from
   `/api/paper/orders`, `/api/paper/portfolio`, `/api/paper/journal`), filter
   by symbol, status filter for orders (ALL/OPEN/FILLED/REJECTED/CANCELLED),
   CSV export of the current filtered table.
5. **Workspace presets** — Intraday, Scalping, Swing, Options, Research set
   timeframe, indicator set, order type and validity; panel widths, collapse
   state, active preset, watchlist and symbol persist in localStorage
   (`alpha-terminal-config`, `alpha-terminal-symbol`) and survive refresh.
   Reset layout restores defaults. Keyboard: Ctrl/⌘+B watchlist toggle,
   Ctrl/⌘+E ticket toggle, Ctrl/⌘+S save preferences.

### Phase 1 limits (honest scope)

- Trendline and freehand drawing are NOT implemented; only horizontal price
  levels are supported.
- Multi-chart split view, chart templates and historical replay are not
  implemented in Phase 1.
- Options preset uses equity paper orders only; the paper order API has no
  option-chain order entry. The preset sets indicators/timeframe and is
  labelled accordingly.
- RSI and MACD are shown as numeric panels and sparklines, not as a separate
  oscillator pane in the chart.
- Market depth, tick data, footprint/order-flow and liquidity heatmaps are not
  shown because no such data source exists in Alpha OS.

## Overview specification

Keeps the existing Overview component. Shows paper equity (simulated), today
P&L, open positions, risk state, latest committee decisions, market regime,
recommendations, provider status and the research disclaimer. Each metric is
connected to its existing API.

## Risk and capital specification

The existing Risk Management and Approval Centre views are reused inside the
Risk Centre workspace. Capital Management and Daily Budget are in Portfolio.
The virtual-capital constitution remains enforced by the existing backend
capital engine. No UI control bypasses it.

## AI Office specification

- The virtual office (`OfficeScene`) and conversation rail remain available.
- Agent monitoring is also possible without entering the scene: Live Activity
  and Noticeboard views show real activity, meetings and notices.
- CEO chat opens from the AI Office header.
- All status indicators come from `/api/office/state` (SSE with polling
  fallback). No fabricated activity.

## Visual system

- Dark-first deep navy background `#080D18`, blue/cyan primary accent.
- Geist Sans for UI, Geist Mono for financial values (`.num`).
- Restrained semantic colors: emerald for gains, red for losses, amber for
  warnings. Violet for SIMULATED badges.
- Cards with modest radius, hairline borders, no heavy glassmorphism.
- Motion library already installed (`motion/react`); reduced-motion honored
  through `MotionConfig reducedMotion="user"` and CSS media query.
- Keyboard: Ctrl/⌘+K command palette; all nav controls are buttons with
  visible focus rings; skip-to-content link in the shell.
- Responsive: desktop sidebar, tablet collapsed/expanded, mobile drawer.

## Explicit non-goals

- No real broker execution.
- No fake market data or decorative non-functional controls.
- No new frontend framework or dependency.
- No change to financial calculations, risk rules or API contracts.

## Phase 1 terminal build-out (2026-12-26)

Added after the initial shell: multiple watchlists, workspace presets with
persistence and reset, chart indicator overlays (SMA/Bollinger/VWAP), RSI/MACD
values, horizontal level drawings, order confirmation step, product select,
blotter tabs with filters and CSV export, panel collapse and keyboard
shortcuts. Navigation labels follow the requested 9-workspace list exactly:
Overview, Trading Terminal, Markets & Research, Quant Lab, Portfolio, Risk
Centre, AI Office, Activity & Reports, System & Settings.
