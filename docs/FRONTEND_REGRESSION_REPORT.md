# Alpha OS Frontend Regression Report

Run date: 2026-12-26 (IST). Scope: Phase 1 unified shell + Trading Terminal.

## Change boundary
- Replaced OfficeApp+AlphaApp duality with single `AlphaShell` at `/`.
- Added `TradingTerminal` reusing `PriceChart`, `/api/market-lab/*`, `/api/paper/orders`, `/api/paper/portfolio`, `/api/risk`; new additive `POST /api/paper/estimate`.
- Added `src/lib/indicators.ts` (SMA/EMA/RSI/MACD/Bollinger/VWAP). No backend trading/risk/capital logic changed. Live trading remains disabled in code.

## Regression results

| Area | Result | Evidence |
|---|---|---|
| TypeScript | PASS | `bunx tsc --noEmit` (TSC_EXIT=0) |
| Lint | PASS | 0 errors, 6 pre-existing warnings |
| Production build | PASS | BUILD_ID `Z1MeSCRmREDEDDg12SQfX` |
| Legacy view keys | Preserved | all 53+ still resolve via `go(viewKey)` |
| `/login`, `/market-lab`, `/capital` routes | Unchanged | not modified |
| Paper trading + risk | Unchanged backend; exercised in E2E | order placed, risk check, kill switch engage/lift |
| Office SSE/polling | Preserved | office features moved into AI Office workspace |
| Theme/visual tokens | Unchanged | existing tokens reused |
| Browser E2E | PASS | 57/0, mobile 390px, deep-link reload |
| Mobile layout | PASS | no horizontal overflow at 390px |

## Follow-up
- Commit, push feature branch, merge to release/github-publication, push github remote, verify remote SHA, poll CI (6 jobs).