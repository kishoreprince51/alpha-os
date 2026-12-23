# TESTING_REPORT.md — Project Alpha v1

**Executed:** 2026-11-11 · **Environments:** sandbox (Python 3.12.16, Next.js 16 dev server, SQLite) · **Rule honored:** nothing is claimed VERIFIED unless the test actually ran and passed in this session.

---

## 1. Unit & scenario tests — Python engine (`engine/tests/`, pytest)

**Result: 52 passed, 0 failed (≈5.1 s).**

```
$ python3 -m pytest tests/ -q
....................................................                     [100%]
52 passed in 5.12s
```

Coverage by module:
- **Indicators (11):** Wilder RSI bounds + monotonic extremes, MACD/Bollinger/ATR shapes, Supertrend direction flips, ADX trending market, VWAP, swing levels, candle patterns (engulfing/doji), snapshot field contract + insufficient-data rejection, MTF confluence conflicts.
- **Risk engine (17):** fixed-fractional sizing, notional caps, cap-adjusted sizing (₹5000-risk trade sized 125→78 by 10% exposure cap; max-loss ≤ configured), wide-stop-never-ups, no-martingale, kill switch blocks everything, daily/weekly/consecutive halts + auto-kill flags, event-window block, R:R gate, sector concentration, single-stock pyramiding block, max positions, short-side geometry, wrong-side stop, capital-survival stress numbers.
- **Paper trading + scenarios (9):** intraday/delivery charges (brokerage/STT/stamp), seeded deterministic fills, limit-order reachability, P&L net of charges, SL/TP triggers, valuation excluding unavailable prices, no-martingale guard; **scenarios:** sudden crash (portfolio −2% ⇒ block + halt), gap-through-stop (forensics acknowledge), stale/zero feed refused (`INVALID_REF_OR_QTY`), 3-losing-day sequence trips halt, broker outage ⇒ `PRICE_UNAVAILABLE` (no invented prices).
- **Scanner/Quant/Regime/F&O/Mockgen/Events/Forensics (15):** ranking + flags + skips bad data, walk-forward honesty (EDGE/NO_EDGE verdicts, Brier ≥ 0), predict-latest probability bounds, insufficient-data errors, regime classification incl. crash regime, put-call parity (< ₹0.01), bull-call-spread defined risk, naked-short warning, chain metrics + liquidity, **mockgen determinism across two full generations**, VIX sanity band, event gap-risk flag, forensic structure.

## 2. API integration suite (`scripts/api_test.mjs`, against the live dev server)

**Result: 36 checks passed, 0 failed.** (Two forensics assertions merged after verifying manual orders legitimately carry no forensics.)

```
═══ RESULT: 36 passed, 0 failed ✓ ALL GREEN
```

Sections verified live over HTTP:
1. Health: engine transport (engine v1.0.0), kill switch initial state.
2. Market data: search, MOCK labels on every monitor row, simulated-tick flags.
3. Scanner: completes, ranked results with component scores, "NOT a probability of profit" note.
4. **Committee golden path:** completes; ≥10 persisted messages incl. RED_TEAM + RISK_MANAGER; mode ∈ {LLM, FALLBACK} recorded; decision ∈ {BUY, SELL, HOLD, NO_TRADE}. (Observed: LLM mode, 4 GLM calls, ~22 s.)
5. Approval guards: approval without `{confirm:true}` → 428; disclaimers present.
6. Risk rails: dry-run checks array; wrong-side stop BLOCKED; `leverageEnabled:true` → 403; out-of-range config → 400.
7. Paper trading: manual order fills SIMULATED with charges; position appears; close produces journal entry; response well-formed.
8. **Kill switch:** engage → committee 423 + orders 423; lift without confirm → 428; lift with confirm OK (audited).
9. Leaderboard: 12 agent profiles + transparent formula; audit contains KILL events; events calendar populated.
10. F&O: PCR metrics; bull-call spread defined-risk (no warning); naked short option → UNDEFINED-RISK warning.

## 3. Browser end-to-end (agent-browser, Chromium)

- App opens at `/` — **zero console errors, zero page errors**.
- **Overview** renders: paper equity ₹9,99,051 (SIMULATED), P&L, risk state ACTIVE, committee history with decision badges, regime card (BEAR TRENDING, VIX 7.98, MOCK badge).
- **AI Committee:** clicked *Convene Committee* in the UI → session pill appeared (HOLD) → decision card with score −0.27, mode LLM, decision reason; **Discussion Room** tab shows full transcript (Master, Market Analyst BEARISH conf 0.68, Technical NEUTRAL conf 0.40 …) with expandable evidence; **Red Team Audit Room** and **Risk Gate** tabs filter correctly.
- **Risk Management:** config editor (editable), Capital Survival Report with live stress numbers, ENGAGE KILL SWITCH control.
- **Portfolio & Paper Trading:** tabs (Portfolio/Orders/Journal/Manual), SIMULATED badge, equity curve rendered.
- **Mobile (390×844):** hamburger nav, responsive layout, sticky footer verified.

## 4. Engine transport & live-data checks

- CLI chain smoke: `indicators` → `scan` → `regime.classify` JSON-in/JSON-out round trips OK.
- Yahoo adapter live: `RELIANCE.NS` quote ₹1,324.40 (UNOFFICIAL label attached) at time of testing; 429 responses map to `DATA_SOURCE_UNAVAILABLE` (compliant degrade).
- Seed: 43 instruments, 21,500 daily bars, 6,300 5-min bars, 60+ news items, 14+ events, 12 agent profiles, risk defaults, 5 provider statuses — regenerated deterministically (`bun run db:seed`).

## 5. Known test gaps (honest)

- Ollama LLM path is coded but untested (no Ollama in this environment) — the deterministic fallback is what's exercised when the breaker opens.
- Broker adapters (Kite/Angel/Upstox) are inert without credentials; their HTTP signing is untested by necessity.
- No automated test for the Windows .bat scripts (verified by construction: steps mirror the exact commands executed in this session).
- Prediction settlement (leaderboard) exercised via the read path; a 7-day-later cron test would strengthen it.

## 6. How to re-run everything

```bash
npm run test:engine   # cd engine && pytest -q        (52 tests)
npm run dev           # start Next.js (port 3000)
npm run test:api      # 36-check integration suite against the running server
# browser: open http://localhost:3000, run a committee, approve/reject, kill switch drill
```

---

## 2026-12-06 Remediation Test Evidence

Full detail: `reports/FINAL_TEST_RESULTS.md`. Headlines (actual output):

- Python engine: **231 passed** (was 125 at baseline; +150 new tests incl. 40 backtest-execution, 22 risk-hardening, 25 leakage/factor/lifecycle, 10 portfolio, 9 golden-cost, plus registry/lifecycle cases).
- Strict factor suite (warnings-as-errors): **32 passed** (was 4 failed / 3 passed at baseline).
- Market-data suite: **82 passed, 0 failed** (includes permission enforcement).
- Investment office v4: **32/32**.
- Paper ledger: **22/22** (account scoping, state machine, duplicate-fill idempotency, outbox, reconciliation).
- `tsc --noEmit` clean; `eslint` 0 errors; `bun run build` success with `typescript.ignoreBuildErrors=false`.
- Runtime: production server boots; `GET /api/health` 200 with 12 real components; `POST /api/health` engine ping 200.
- Blocked: Docker build (no daemon), browser E2E expansion, security scans (tools absent), broker/LLM/Telegram/Kronos (no credentials).
