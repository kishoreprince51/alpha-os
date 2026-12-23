# 01 — MASTER FEATURE INVENTORY

**Project:** Project Alpha OS (workspace `PROJECT_ALPHA_SENIOR_TRADER_UPGRADE 2`)
**Audit date:** 2026-12-06/07 (IST)
**Mode:** Independent, read-only audit. No application source was modified.
**Status vocabulary:** PASS · FAIL · PARTIAL · MOCK_ONLY · BLOCKED · NOT_IMPLEMENTED · NOT_TESTED · NOT_APPLICABLE

> Every row below was counted from the working tree, not from previous reports. Presence in source is **not** a pass; execution evidence is recorded in the phase reports and the traceability matrix.

## 1. Measured repository size

| Asset | Count | Method |
|---|---|---|
| API route handlers (`src/app/api/**/route.ts`) | **93** | `find src/app/api -name route.ts` |
| Prisma models | **85** | `grep -c "^model " prisma/schema.prisma` |
| SQLite tables (migrated fresh DB, incl. FTS shadow tables) | **91** | `sqlite_master` on `/tmp/qa-live.db` |
| React/TSX components | **44** | `find src/components -name '*.tsx'` |
| Top-level pages | **2** (`/`, `/login`) | single-page `OfficeApp` + login |
| Python engine modules | **44** | `engine/alpha/**/*.py` |
| Indicator functions | **17** | `engine/alpha/indicators.py` |
| Built-in backtest strategies | **4** (`SMA_CROSS`, `RSI_REVERSION`, `BREAKOUT_20`, `SUPERTREND`) | `src/app/api/backtest/route.ts` |
| Departments | **19** | `src/lib/office/roster.ts` |
| Employee/agent roles | **60** | `src/lib/office/roster.ts` role union |
| Versioned trading skills | **11** `SKILL.md` | `trading-memory/*/SKILL.md` |
| Market-data / broker provider adapters | **8** | `GET /api/providers` |
| Schedulers started at boot | **4** (office, learning, Telegram poller, skills workforce) | server boot log |
| Test harnesses | 13 JS `.mjs`/`.ts` + 21 Python test modules | `scripts/test_*`, `engine/tests` |
| Docker Compose services | **3** (`engine`, `app`, `app-data` volume) | `docker-compose.yml` |

## 2. API surface by domain (93 routes)

| Domain | Routes | Representative capability |
|---|---|---|
| market-data | 11 | overview, quotes, history, quality, calendar, connections, entitlements |
| paper | 9 | accounts, orders (+process), positions, portfolio, journal, reconcile, forensics, risk-monitor |
| office | 7 | state, stream (SSE), assignments, finance, reports, knowledge, agent detail |
| risk | 6 | evaluate, config, alerts, exposure, kill switch |
| learning | 6 | overview, experiences, lessons, retrieve |
| workflows | 5 | list, detail, retry, reconcile, sleep test |
| auth | 5 | setup, login, logout, session, password |
| trades | 4 | list, events, manage, stop |
| decision / committee / recommendations | 3 / 3 / 3 | senior-trader evaluate, checklist, sizing; committee run; approve/reject |
| fno | 2 | chain analytics and strategy/Greeks/margin/IV |
| Other | 27 | instruments, backtest, kronos, models, strategies, skills, providers, scheduler, regime, scan, settings, telegram, MCP, audit, approvals, budget, events, health |

Full route list: `/tmp/routes.txt` (captured from the working tree).

## 3. Implemented and independently executed

| Feature | Evidence | Status |
|---|---|---|
| Owner bootstrap, login, logout, session revocation | Live HTTP on :3125 (setup 200, weak 422, logout revokes, post-logout 401) | PASS |
| Auth gate on protected APIs, CSRF origin rejection | `GET /api/learning` 401 unauth; evil Origin POST 403 | PASS |
| Public health with component truth | `/api/health` 200, `DEGRADED 7/12`, honest reasons | PASS |
| Senior-trader decision orchestration | `POST /api/decision/evaluate` returned documented `NO_TRADE / NO_VALID_SETUP` after market-analysis + regime + setup stages | PASS (negative path) |
| Deterministic risk gate / single-stock cap | 100,000-share order → 422 `MAX_SINGLE_STOCK` | PASS |
| Kill switch engage → block → disengage | Engage 200, order 423 `KILL_SWITCH_ENGAGED`, disengage 200 | PASS |
| Paper order lifecycle (market fill) | 1 RELIANCE BUY filled; position and stop recorded | PASS |
| Backtest API, four strategies, persisted runs | 4 runs on MOCK RELIANCE, train/test/folds/monthly/charges persisted | PARTIAL (MOCK data only) |
| F&O portfolio Greeks endpoint | Two-leg call spread returned per-leg + portfolio Greeks | PASS (analytic) |
| Kronos API honesty fallback | `backend=STATISTICAL`, explicit "Kronos-mini did NOT run" | PASS (honesty) / BLOCKED (real model) |
| Market-data permission enforcement | 17 bypass tests + backtest entitlement gate | PASS |
| Trade learning pipeline (unit/integration) | `test:learning` **65/65** | PASS |
| Paper ledger integrity | **30/30** | PASS |
| Skills Manager safety | **24/24** | PASS |
| Office v4 knowledge/finance | **32/32** | PASS |
| Engagement via API without credentials | Telegram `configured:false`, delivery `NOT_CONFIGURED` | BLOCKED |

## 4. Present but not connected / not exercised

| Area | Finding | Classification |
|---|---|---|
| GitHub repositories | 52/52 exist; **zero runtime imports or package dependencies** on any of them | NOT_INTEGRATED (research only) |
| SkillsDirectory | Registry API reachable (200); v1 API requires a key not present; mock suite 21/21 | BLOCKED live / PASS mock |
| Live market data | All 8 provider adapters `DISABLED`; dataset is MOCK | MOCK_ONLY |
| Kronos-mini | No torch/transformers/weights in environment; statistical fallback labelled | BLOCKED |
| LLM agents | `LLM_PROVIDER=none`; no model configured | BLOCKED |
| Telegram bot | No token/chat configured | BLOCKED |
| ML model training | `/api/models` returns empty `runs`; no training executed | NOT_TESTED |
| Strategy tournament | 3 scaffold strategies `PENDING`; no experiments/promotions | NOT_IMPLEMENTED / PARTIAL scaffold |
| Live broker | No broker credentials; live flags false | BLOCKED by design |
| Docker | CLI installed, daemon not running | BLOCKED |

## 5. Frontend

- One authenticated SPA (`src/app/page.tsx` → `OfficeApp`) with **44 components**; `/login` is the only other page.
- Root HTML returned 200 (99 KB) with the app shell; `/login` redirects when already authenticated.
- Module views (Senior Trader, Learning, Risk, F&O, Office, etc.) are client-side tabs, not URL routes, so deep-linking is limited. No visual/interaction pass was performed in this audit (no screenshots requested).

## 6. Disconnected or misleading labels found

1. `BacktestRun.verdict = "EDGE"` can be emitted for a strategy with **negative absolute out-of-sample return** when it merely beats a falling buy-and-hold benchmark (RSI_REVERSION: OOS −5.87% vs B&H −32.03%). The comparison is relative; the label does not state that.
2. `.env.example` is referenced by `setup.ps1` and its own generated `.env` comment but **does not exist** in the repository.
3. The three supplied E2E harnesses hard-code `/home/z/my-project` and call `lsof`; they cannot run on the Windows target and report a harness error while the wrapper shell can still exit 0.
