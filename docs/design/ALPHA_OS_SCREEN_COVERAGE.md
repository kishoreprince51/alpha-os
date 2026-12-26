# Alpha OS — Screen Coverage

Date: 2026-12-25 · Branch: feature/alpha-os-futuristic-frontend

Status legend: DONE · PARTIAL · NOT DONE · BLOCKED · NOT APPLICABLE.

## Shell

| Screen | Status | Evidence |
|---|---|---|
| Unified shell (header, workspace tabs, sidebar, command palette, hash deep-links) | DONE | `src/components/alpha/shell.tsx`, `src/app/page.tsx` |
| Mobile drawer + tablet layout | DONE (CSS breakpoints `lg:`) | shell.tsx; responsive verified in browser pass where possible |
| Command palette instrument → Terminal handoff | DONE | shell.tsx |
| Trading mode badge / kill switch indicator | DONE | header chips from `/api/health` |

## Workspaces

| Workspace | Status | Notes |
|---|---|---|
| Overview | DONE | Existing `Overview` reused; equity, P&L, positions, risk, regime, committee feed, recommendations |
| Trading Terminal | DONE | New `TradingTerminal` (`src/components/alpha/terminal.tsx`): watchlist, chart, order ticket, charges estimate, risk check, positions, orders |
| Markets | DONE | Existing Market Lab, Monitor, Scanner, Intelligence, F&O, Calendar, Regime, 8 MDE views reused |
| Research | DONE | Existing Committee, Recommendations, Backtest Lab, Tournament (ROADMAP badge preserved), Models, Decision, PIA, Suggestions, Discovery, Pipeline |
| Portfolio | DONE | Existing Capital Management, Budget, Owner Financials, Assignments, Day-End Reports |
| Risk Centre | DONE | Existing Risk Management (kill switch) + Approval Centre |
| AI Office | DONE | New `AiOfficeHome`/`AiOfficeActivity` reusing OfficeScene, ConversationRail, ActivityFeed, MeetingTranscript; Noticeboard, Telegram, Boss, Chief, Companions, Departments, Comms, Ledger, Knowledge, Skill Center, Skills, Training, Repo Sync, GitHub |
| Activity & Reports | DONE | Existing Operations Center, Compliance & Audit, Leaderboard, Learning Intelligence |
| System | DONE | Existing Data Providers, Settings |

## Trading Terminal panels

| Panel | Status | Data source |
|---|---|---|
| Watchlist + filter | DONE | `/api/market-lab/overview` (`watchlist`, `stocks`) |
| Instrument header + metrics | DONE | `/api/market-lab/symbol` (`instrument`, `metrics`) |
| Chart 1D / 5M | DONE | `PriceChart` with `dailyBars` / `intradayBars` |
| Indicator snapshot | DONE (when engine returns) | `indicators` from symbol detail |
| Order ticket | DONE | `POST /api/paper/orders` (existing contract) |
| Estimated capital impact | DONE | qty × price vs `/api/paper/portfolio` cash |
| Estimated charges | DONE | new `POST /api/paper/estimate` → engine `paper.charges` |
| Risk check summary | DONE | `/api/risk` config + kill switch |
| Simulation status | DONE | `SimBadge` + text |
| Positions + recent orders | DONE | `/api/paper/portfolio`, `GET /api/paper/orders` |
| Resizable panels | DONE | pointer drag dividers (desktop) |

## Existing behavior preserved

- All 53 legacy view keys remain mapped (see INFORMATION_ARCHITECTURE.md).
- `/login`, `/market-lab`, `/capital` routes unchanged.
- `OfficeApp` file retained; office features moved into AI Office workspace.
- Paper order ticket in Paper Trading unchanged (same placeholder/button).
- Kill switch controls in Risk Management unchanged.
- Settings sign-out unchanged.
- Live trading disabled; capital/risk engines unchanged.

## Verification checklist

| Check | Status | Evidence |
|---|---|---|
| TypeScript (`bunx tsc --noEmit`) | PASS | TSC_EXIT=0, 2026-12-26 |
| ESLint (`bun run lint`) | PASS | 0 errors, 6 pre-existing warnings |
| Production build (`bun run build`) | PASS | BUILD_ID `Z1MeSCRmREDEDDg12SQfX` |
| Browser E2E (`scripts/e2e_browser.py`) | PASS | 57/0, desktop + 390px mobile, deep-link reload; `reports/e2e_design/results.json` |
| Remote commit verified | PASS | release/github-publication @ 2a0dfc47bb6c6879f74916a542e53bc7ec48fd58; CI run 51924754259 success (6 jobs) |
