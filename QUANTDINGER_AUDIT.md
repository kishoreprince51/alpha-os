# QUANTDINGER_AUDIT.md

Audit date: 2026-12-18. Source: cloned `vendor/quantdinger`.

## Repository facts

- URL: https://github.com/OpenByteInc/QuantDinger
- Commit: `b46e6a3e589d8f51a8b0232c99a8d0c48643a0de` (2026-12-18, "Tune Strategy V2 presets…")
- VERSION: `5.6.1` (backend); `quantdinger-mcp` package `0.9.2`
- License: Apache-2.0 (LICENSE + LICENSES/Apache-2.0.txt)
- Default branch: main
- Clone mode: `git clone --depth 1` into `vendor/quantdinger`

## Architecture

- Backend: Python **Flask** API (`backend_api_python/app`, factory `create_app()`), 555 pytest files, 85-line `requirements.txt` (Flask, pandas, TA-Lib, litellm, akshare, yfinance, etc.).
- Strategy engine: Strategy API V2 (`app/services/strategy_v2/`): contract compiler, isolated `initialize`/`handle_data`, param discovery, instruments, runtime, sandbox, storage.
- Indicator engine: 444 Python indicators in `library/indicators/*.py` with `my_indicator_name`, `# @param` metadata, chart-output contract.
- Strategy library: 205 Python strategies in `library/strategies/*.py`, each with `# @param` metadata and `initialize`/`handle_data`.
- Factor Lab: `app/services/factors`, routes `factors.py`, `strategy_v2/factor_research.py`, `factor_portfolio.py`, `factor_benchmark.py`.
- Strategy Evolution: `app/services/strategy_evolution`, route `strategy_evolution.py`.
- Backtesting: `app/services/backtest`, `backtest_center.py`, `strategy_v2/backtest` routes; job queue (`tasks`, `workers`).
- MCP server: `mcp_server/` (`quantdinger-mcp`): **80 tools** (`@_tool` count), STDIO / SSE / streamable-http transports, token scopes R/B/W/T/N, risk annotations, idempotency headers.
- CLI: `cli/` package.
- Frontend: separate repos — `QuantDinger-Vue` (desktop), `QuantDinger-Mobile` (Apache-2.0). Not in this repo.
- Markets: Crypto, USStock, CNStock, HKStock, Forex, Futures, MOEX. **No NSE/BSE/India support.**
- Skills/tooling: `.agents/skills/quantdinger-contribute`, `.claude/skills`, docs (api, architecture, security, deployment, strategies).

## Market assumptions found

- Every one of the 205 strategies uses a `Crypto:` symbol (e.g. `Crypto:BTC/USDT@swap`).
- Strategy V2 market parser supports cnstock/usstock/hkstock/crypto/forex/futures/moex — no India market key.
- Data providers target crypto/US/China/HK; Indian instruments, lot sizes, expiries, STT/GST/stamp and NSE/BSE sessions are absent.

## Licensing / dependency observations

- Upstream: Apache-2.0 (permissive, attribution required).
- Dependencies include third-party packages with their own licenses; review before redistribution.
- MCP server has its own LICENSE (Apache-2.0).

## Risk / integration notes

- Strategy V2 compiles source in an isolated sandbox with time/memory limits (good).
- Default markets and cost model are not India-aware — must be adapted, not assumed.
- Heavy Python dependency set (TA-Lib, akshare, litellm, etc.) — resource footprint must be measured before running alongside Alpha OS on constrained hardware.

## Blockers

- Hosted QuantDinger services need credentials/billing; local self-hosted is the path.
- No official Indian market pack exists upstream.
