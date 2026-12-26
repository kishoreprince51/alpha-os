# Alpha OS — UX Decision Log

Date: 2026-12-25 · Branch: feature/alpha-os-futuristic-frontend

## Context

Baseline: two disconnected shells (`OfficeApp` at `/` with 7 tabs and
`AlphaApp` Workstation with 52 grouped nav entries), flat 10-group sidebar,
in-memory view state (refresh lost the view), no unified trading terminal,
and no pre-trade charge estimate in the UI. Existing docs:
`docs/FRONTEND_AUDIT.md`, `docs/FRONTEND_IMPLEMENTATION_PLAN.md`,
`docs/FRONTEND_PAGE_COVERAGE.md`, `docs/FRONTEND_QA_REPORT.md`,
`docs/FRONTEND_REGRESSION_REPORT.md`.

## Decisions

| ID | Decision | Alternatives considered | Reason |
|---|---|---|---|
| UX-01 | One unified shell (`AlphaShell`) at `/` with 9 workspaces | Keep two shells and link between them | Requirement: eliminate the feeling of two disconnected applications. Existing Office features move into AI Office workspace. |
| UX-02 | Workspace tabs use `role="tab"`; sub-views are plain buttons with `aria-current` | Nested tabs everywhere | Keeps a single accessible tablist for primary navigation and lets the existing E2E check the 9 workspaces. |
| UX-03 | Hash-based deep links `#/workspace/view` | Query params via Next router | Avoids route churn and server round-trips; preserves view on refresh without new page routes or breaking API contracts. |
| UX-04 | Sidebar shows 9 workspace entries, active workspace expands its views | Show all 53 views at once; full accordion | Requirement: do not show 50+ competing entries simultaneously; keeps discoverability via tabs, sub-nav and command palette. |
| UX-05 | Keep all legacy view keys and `go(viewKey)` resolution | Rename keys | Zero risk to existing components and tests (MarketLab `onOpenRoom`, Overview links). |
| UX-06 | New `TradingTerminal` reuses existing `PriceChart`, `/api/market-lab/*`, `/api/paper/orders`, `/api/risk` | Build a new chart stack or order engine | Preserve architecture and contracts; no duplicate backend. |
| UX-07 | Add `POST /api/paper/estimate` calling engine `paper.charges` | Client-side charge arithmetic | Charges are financial calculations; must stay in the deterministic Python engine with its date-aware schedule. |
| UX-08 | Order ticket shows rejection reason from backend (`e.code`, `e.message`) | Generic "failed" toast | Risk transparency and capital constitution visibility. |
| UX-09 | Keep simulation and data provenance badges in the terminal | De-emphasize labels for visual calm | Non-negotiable honesty labels; simulated fills must never look like real fills. |
| UX-10 | Resizable panels implemented with pointer-capture dividers, no dependency | Add a resizable-panels library | No new dependencies; small local hook. |
| UX-11 | Update `scripts/e2e_browser.py` to the new navigation, adding a Terminal journey | Keep old script unchanged | UI intentionally changed; script must exercise the real new user journeys rather than old tab selectors. All prior flows (paper order, kill switch, audit, settings, logout) are retained. |
| UX-12 | Keep `OfficeApp` source file but stop mounting it at `/` | Delete it | Preserve history and avoid deleting user code; components are reused by AI Office. |
| UX-13 | Instrument selection from command palette opens Terminal | Keep opening Market Lab symbol drawer | Terminal is the primary trading workspace; Market Lab remains in Markets & Research. |
| UX-14 | Navigation labels follow the exact 9-workspace list (Markets & Research, Quant Lab added) | Keep separate Markets and Research groups | User brief fixes the 9 workspace names for Phase 1; `committee` etc. moved to Markets & Research, `lab`/`tournament`/`models`/`learning` to Quant Lab. All view keys unchanged. |
| UX-15 | Watchlists, levels and workspace layout persist in localStorage, not a new database table | Add Prisma models and APIs | Keeps backend, schema and API contracts untouched in Phase 1; watchlist state is per-browser layout state. Server watchlist from `/api/market-lab/overview` seeds the first list. |
| UX-16 | Chart indicators computed in `src/lib/indicators.ts` from stored bars | Ask engine for every indicator or add a charting library | Existing symbol detail returns only a scalar snapshot; pure local formulas reuse stored bars with no new dependency and no fabricated data. Engine snapshot is still shown separately. |
| UX-17 | Two-step order confirmation in the terminal ticket | Single-click submit (existing Paper Trading ticket) | Brief asks for order confirmation; Paper Trading ticket stays single-click for continuity with existing tests. |
| UX-18 | RSI/MACD as values + sparklines; trendlines deferred | Custom canvas drawing layer | Time and risk; lightweight-charts supports price lines natively. Deferred items are listed as Phase 1 limits. |
| UX-19 | Add `.venv/**` and `reports/**` to ESLint ignores | Leave config unchanged | Local Python virtualenv (Playwright) made `eslint .` scan site-package JS. `.venv` is already gitignored; CI is unaffected. |
| UX-20 | Hang the Activity centre bell in the header to AI Office → Live Activity | Build a new notification store | Reuses the existing live activity stream; no duplicate notification backend. |

## Risks and mitigations

- **E2E breakage from navigation change** → script updated and run in CI; all
  previously tested flows preserved.
- **Client bundle growth from importing all views in one shell** → same set of
  components as before (`AlphaApp` already imported them all); no new library.
- **View state lost** → hash routing added.
- **Charges endpoint latency** → debounced (350ms) and only called when
  symbol, qty, price and side are valid; failure shows "estimate unavailable"
  without blocking the order.
- **Order ticket default state** → MARKET/BUY/DAY with qty 10 as in existing
  Paper Trading ticket.
