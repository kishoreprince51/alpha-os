# Project Baseline — Alpha OS

Date of this baseline: 2026-12-23 (cycle completed 2026-12-24 IST).
Repository: https://github.com/kishoreprince51/alpha-os
Branch: `release/github-publication`
Baseline HEAD before this remediation cycle: `4f85053`
(follow-up commits and CI run are recorded in `FINAL_ACCEPTANCE_REPORT.md`).

## 1. Repository identity

Alpha OS is an Indian-market (NSE/BSE) AI quantitative research and
paper-trading platform. It is research-only; live trading is disabled in
configuration and code.

## 2. Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16.5 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, Radix UI, lucide-react, lightweight-charts, framer-motion/motion |
| Backend | Next.js route handlers (Node runtime), Prisma 6 + SQLite (`db/custom.db`), zod validation, owner session auth |
| Python engine | Python 3.11, pandas, numpy, duckdb 2.0.1, optuna 5.1.0 (see `engine/requirements.txt`) |
| Package manager | Bun 1.4.4 |
| CI | GitHub Actions (`.github/workflows/ci.yml`) |

## 3. Architecture overview

- **`src/proxy.ts`** — edge auth gate. All paths except static assets,
  `/login`, `/api/auth/*`, `/api/health` and `/api/mcp/*` require a valid
  owner session cookie when `AUTH_SESSION_SECRET` is set.
- **`src/app/api/**`** — 175 route files / 248 verb handlers. Guards:
  169 `ownerGuard`/`requireOwner`, 5 intentionally public, 1 `mcpAuthorized`.
  Source: `reports/API_93_ROUTE_COVERAGE.md`.
- **`src/lib/api.ts`** — shared helpers: `requireOwner`, `parseStrictJson`,
  `boundedJsonObject`, plus the existing `ownerGuard` and `api` wrapper.
- **Frontend entry** — `/` renders `OfficeApp`
  (`src/components/office/office-app.tsx`) with 7 tabs: The Office, Market
  Lab, Capital, Live Activity, Noticeboard, Telegram, Settings. A **Workstation**
  button mounts the full `AlphaApp` (`src/components/alpha/alpha-app.tsx`, 50+
  views: monitoring, scanner, AI committee, recommendations, paper trading,
  risk, approval centre, backtest lab, audit, settings, etc.) with a return
  button to Office.
- **Other routes** — `/login`, `/market-lab`, `/capital`.
- **Python engine** — `engine/alpha/*` pure modules (indicators, risk, orders,
  paper, backtest, portfolio, factors, robustness, learning, strategy
  validation, trade decision, regime, data-quality/regime context, plus new
  `corporate_actions.py` and `breadth.py`). Exposed to the app through CLI/MCP
  bridges and `src/lib/*` Python helpers.
- **DuckDB analytical layer** — `src/lib/duckdb_analytics.py` exports SQLite
  `Instrument`/`PriceBar` data to atomic Parquet files under `data/parquet/`
  and loads them into `data/alpha_analytics.duckdb`.
- **Optuna wrapper** — `src/lib/optuna_integration.py` runs seeded TPE studies
  over real data, validates each trial through the Alpha OS validation
  pipeline, validates the best trial on an untouched holdout, and never
  promotes or places orders.

## 4. Environment and safety flags

From `.env` (values only, no secrets):

- `LIVE_TRADING_ENABLED=false`
- `ENABLE_LIVE_ORDER_EXECUTION=false`
- `AUTH_SESSION_SECRET` is set; `AUTH_DEV_BYPASS` is not set.

## 5. Database state (seeded local SQLite)

- `db/custom.db` is the seeded local database and is gitignored.
- `Instrument`: 43 rows. `PriceBar`: 27,811 rows (21,500 daily MOCK bars,
  11 TEJHQ rows, 6,300 5-minute MOCK bars).
- 40 malformed seeded daily MOCK rows exist in the source data; the DuckDB
  export rejects and counts them instead of importing them.

## 6. Dependencies and audit

`package.json` overrides:

```json
"overrides": { "deepmerge-ts": "8.0.3", "effect": "3.22.6", "semver": "7.8.6" }
```

`bun audit` → `No vulnerabilities found (checked 512 packages)`.

## 7. Test and verification surface

| Area | Command | Current status |
|---|---|---|
| Engine tests (Python) | `.venv/Scripts/python.exe -m pytest engine/tests/ -q` | 606 passed in 410.58s (32 test files) |
| Auth tests | `bun run scripts/test_auth.mjs` | see `FINAL_TEST_AND_COVERAGE_REPORT.md` |
| API integration | `bun run scripts/api_test.mjs` | see `FINAL_TEST_AND_COVERAGE_REPORT.md` |
| Security regressions | `bun run scripts/test_public_routes.mjs` | see `FINAL_TEST_AND_COVERAGE_REPORT.md` |
| TypeScript | `bunx tsc --noEmit` | passes |
| Production build | `bun run build` | passes (standalone + assets copy) |
| ESLint | `bun run lint` | 0 errors, 2 warnings |
| Browser E2E | `python scripts/e2e_browser.py` | see `E2E_TEST_RESULTS.md` |
| Dependency audit | `bun audit` | clean |
| Route matrix | `node scripts/api_route_matrix.mjs` | 175 routes, 248 verbs |

## 8. CI workflow (`.github/workflows/ci.yml`)

Jobs: `typecheck-and-build`, `lint`, `dependency-audit`, `engine-tests`,
`api-and-security-tests`, `browser-e2e` (Playwright Chromium, uploads
screenshots/results as an artifact). All jobs fail on error. Live-trading
flags are pinned to `false` at workflow level.

## 9. Documentation index

Audit and status documents live in `docs/audit/`; integration docs are
`docs/DUCKDB_PARQUET.md`, `docs/OPTUNA_INTEGRATION.md`,
`docs/PORTFOLIO_OPTIMIZATION.md`.
