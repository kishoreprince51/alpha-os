# SENIOR TRADER DECISION ENGINE — IMPLEMENTATION REPORT

Project Alpha OS · 2026-12-07 · Master prompt: "Senior Trader Decision Engine, Advanced Trade Management and Intelligent Risk System"

**Mode**: paper/simulation only. `LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false` remain hardcoded; this upgrade changes nothing about that.

---

## 1. What was built

A connected trading decision and position-management system — not an indicator collection. The central flow lives in `engine/alpha/trade_decision/` (pure, deterministic Python; dict-in/dict-out; no network, no broker) and is orchestrated for every applicable strategy and AI agent by `senior_trader.py`:

```
MARKET ANALYSIS → SETUP DETECTION → TRADE PLAN → RISK CALCULATION →
EXECUTION VALIDATION → ORDER → POSITION MANAGEMENT → EXIT → TRADE REVIEW
```

| Module | Lines | Responsibility (master prompt §) |
|---|---|---|
| `market_context.py` | 307 | Direction, trend strength (EMA/ADX/HH-HL structure + disagreements), volatility (ATR/HV/percentile/expansion-contraction), breadth (A/D from rows), structure (S/R pivots, PDH/PDL, PW ranges, VWAP from intraday) — §2 |
| `market_regime.py` | 82 | Regime classification + per-method allow/block policy; policy may narrow, never widen — §2 |
| `setup_analyzer.py` | 165 | 11 entry methods scored with auditable evidence rules; every cited rule is enforced (pullback distance gate added this round) — §3 |
| `entry_planner.py` | 185 | Entry zone, preferred price, trigger, confirmations, invalidations, max entry deviation, order type, holding period, regime compatibility, confidence + stop/target plans; policy-driven stop-method chain with honest fallback — §3, §4 |
| `stop_loss_engine.py` | 266 | 11 stop methods (FIXED_PCT … DISASTER), geometry validation (LONG stop<entry, SHORT stop>entry), tick compliance, no-widening gate, stale-price freeze, risk-authorization cap, full audit chain; break-even / profit-protection / trailing ladder — §4 |
| `target_engine.py` | 156 | 7 target methods, T1/T2/T3 ladder, partial booking that sums to qty and round-falls to lot — §5 |
| `exit_engine.py` | 146 | 13 exit signal families; mandatory exits (stop/target/time/regime/integrity/risk-limit/kill-switch/EOD/expiry) outrank any agent or LLM — §5, §17 |
| `position_sizer.py` | 168 | Risk-fraction sizing with costs, spread, slippage, lot/freeze/margin/participation/concentration caps; never sizes up on unused capital; zero-qty is a block, not a skip — §6 |
| `rr_expectancy.py` | 101 | R-multiple, expectancy, break-even win-rate from real history only; unknown stays unknown (no invented probabilities) — §7 |
| `liquidity_analyzer.py` | 167 | Spread, depth, ADV floor, freshness, price bands, participation/freeze caps, slippage model (labeled); missing critical inputs BLOCK — §8 |
| `portfolio_exposure.py` | 177 | Gross/net/sector/correlation/strategy exposure, per-position risk share, new-trade check — individually acceptable but collectively excessive trades are blocked — §11 |
| `execution_planner.py` | 97 | Broker-profile-compatible order types only; unsupported types refuse honestly — §12 |
| `trade_manager.py` | 180 | Break-even arming, profit-protection lock, ATR/swing/step/percentage trailing, partial booking, stale-price honesty — §15 |
| `decision_validator.py` | 162 | The 20-question pre-trade checklist: PASS/FAIL/WARNING/NOT_APPLICABLE, critical failures block authorization — §14 |
| `trade_review.py` | 165 | Independent post-trade review: gross/net, costs, R, MAE/MFE, entry/exit quality, flags (stop moved incorrectly, late entry, slippage, unplanned averaging, discretionary exit) — §16 |
| `fno_strategy.py` | 301 | Leg-level validation (lot multiples, CE/PE/FUT, calendar annotation), portfolio Greeks (Black-Scholes), payoff, APPROXIMATE margin (labeled — real SPAN refused), IV rank/percentile/skew (withheld below 60 samples, never fabricated), expiry-risk progression, defined/undefined-risk flagging, strategy catalogue incl. iron condor/butterfly/calendar — §10 |

Engine CLI commands (all verified): `decision.evaluate`, `decision.checklist`, `decision.sizing`, `decision.rr`, `decision.expectancy`, `decision.exposure`, `decision.stop_change`, `decision.manage`, `decision.exit_check`, `decision.review`, `market.context`, `fno.iv_stats`, `fno.strategy`, `fno.margin`, `fno.greeks_portfolio`.

## 2. TypeScript bridge and lifecycle (`src/lib/decision.ts`)

Owns NOTHING: it assembles authorized, labeled office data (entitlement-gated bars via RESEARCH purpose, labeled ORDER_PRICING reference prices, real RiskConfig, account state) and calls the engine. Liquidity inputs (ADV value/volume, today/recent volume, staleness) are computed from the same labeled bars — real office data, never optimistic defaults; if volume data is missing the analyzer fail-closes the entry.

Persistence (all audited): `TradePlan` (full decision document + checklist), `TradeEvent` (timeline: TRADE_CREATED → RISK_APPROVED/RISK_BLOCKED → ENTRY → STOP_UPDATE → PARTIAL_EXIT/TRAILING → FINAL_EXIT → REVIEW, with actor, old/new value, reason), `TradeReview` (independent post-trade analysis).

## 3. API surface (new)

| Endpoint | Purpose |
|---|---|
| `POST /api/decision/evaluate` | Full senior-trader decision for a symbol; NO_TRADE is a first-class 200 with structured `reason_code` |
| `POST /api/decision/checklist` | 20-question checklist (explicit inputs or `symbol` mode; policy flows through) |
| `POST /api/decision/sizing` | Deterministic sizing calculator wired to live RiskConfig |
| `GET /api/trades` | Trade-management monitor: entry/current price, initial+current stop, T1-T3, unrealized P&L, initial risk, R-multiple, risk remaining, next target, event timeline |
| `POST /api/trades` | `{action:"STOP"}` → engine no-widening gate; `{action:"MANAGE"}` → management tick |
| `POST /api/trades/stop` | Dedicated stop-modification endpoint (same gate; refusals persisted) |
| `POST /api/trades/manage` | Dedicated management-tick endpoint (manager + exit engine) |
| `GET /api/trades/events` | Timeline query (symbol/order/plan filtered) |
| `GET/POST /api/review` | Stored reviews; on-demand generation (also auto-fires on full close) |
| `GET /api/risk/exposure` | Portfolio exposure dashboard (engine-computed) |
| `GET /api/risk/alerts` | Risk alert centre (breaches + kill switch + recent events) |
| `POST /api/fno/analyze` | `mode=strategy|iv|margin|greeks` |

## 4. UI — Senior Trader Desk (`src/components/alpha/trading-desk.tsx`)

Eight tabs, every number from the backend (no static demo values): **Decision** (structured plan + verdict + NO_TRADE explanation), **Checklist** (20 answers with evidence), **Sizing** (calculator with caps visible), **Trade Mgmt** (open positions, stop modification, management tick), **Review** (post-trade journal), **Exposure** (portfolio risk), **Alerts** (risk alert centre), **F&O** (strategy/IV/margin/Greeks). Wired into the office shell under EXECUTION → "Senior Trader Desk". Paper-mode badges wherever fills are simulated.

## 5. AI agent integration (§17)

- `approveRecommendation` routes EVERY committee recommendation through `evaluateDecision` first; a NO_TRADE refuses the approval with the structured reason (recorded as `DECISION_NO_TRADE` audit + `RISK_BLOCKED` status). Engine outage degrades to the deterministic risk gate with an honest `DECISION_ENGINE_UNAVAILABLE` audit — never silently skipped.
- Order lifecycle writes RISK_APPROVED / RISK_BLOCKED / ENTRY / TRAILING events with actor attribution (`AGENT:CEO` etc.).
- Stop modifications: users and agents meet the identical `decision.stop_change` gate; the endpoint cannot tell them apart. Attempted violations are persisted as blocked TradeEvents and audited (`STOP_MODIFY_REFUSED`).
- The exit engine's mandatory verdict outranks the manager's advisory action; `overridable: false` is returned in-band, and no agent path mutates risk config.

## 6. Defects found and fixed during this round (verification-driven)

| # | Defect | Root cause | Fix + regression test |
|---|---|---|---|
| D1 | PULLBACK setup fired 6.28% away from resistance while its evidence claimed "within pullback distance" | Distance rule cited but never enforced | `max_pullback_distance_pct` policy enforced (default 3.0); evidence now cites the enforced rule — `TestPullbackDistanceGate` (3 tests) |
| D2 | Entry planner could produce geometrically impossible stops (swing stop inside the entry zone) | Single stop method; failure only refused | Policy-driven stop-method chain (structure-anchored setups → SR, trend → SWING, breakout → ATR) with honest ATR fallback and `fallback_from` audit; misconfiguration still raises loudly — `TestStopMethodChain` (4 tests) |
| D3 | `plan_entry` crashed on `regime=None` | Missing `None` guard | Guarded — covered by new tests |
| D4 | **Every MARKET order fill crashed** (`illegal order transition PENDING_FILL → FILLED`) | State machine hardening (phase 3-4) never registered the `PENDING_FILL` state that MARKET orders use | `PENDING_FILL` registered with legal transitions; cancel / cancel-all / DAY-expiry / worker sweep / optimistic-claim all cover it — 8 new ledger tests (30 total) |
| D5 | `LIQUIDITY_INSUFFICIENT` for every symbol | Bridge passed `adv_value: null` despite real bar volumes | ADV/volume computed from labeled bars; missing volume still fail-closes (runtime-verified: HDFCBANK ADV ₹186.8cr) |
| D6 | Freshness threshold hardcoded (15 min) | §19 requires configurability | `max_freshness_minutes` policy parameter threaded through orchestrator |
| D7 | Manual stop TIGHTEN blocked on stale feed | R5 applied to all changes | R5 scope refined to recalculations/widenings; a pure tighten de-risks without a live quote (geometry/R2/R6 still enforced); widen-on-stale still refused (runtime-verified both paths) |
| D8 | Checklist Q17 failed while evidence said margin available | API route passed boolean `true` instead of the amount | Engine echoes real margin figures; route uses them (runtime-verified: 18 PASS / 1 WARNING / 1 N/A) |
| D9 | Manual full close produced no FINAL_EXIT event and no auto-review | Timeline/review only wired in the trigger-based exit path | Fill path now emits PARTIAL_EXIT/FINAL_EXIT lifecycle events and auto-runs the independent review on every full close (runtime-verified round trip) |

D1–D3, D8, D9 were found by this round's own verification probes against real office data — exactly the INSPECT→REPRODUCE→FIX→REGRESSION loop; D4 was found while runtime-verifying the desk end-to-end.

## 7. Safety invariants enforced in code

1. Long: `stop < entry < target`; Short: `target < entry < stop` — every stop/target validated against direction.
2. A stop never widens (R2); never moves beyond the initial risk authorization (R6); every change returns original → new → reason → actor for the audit chain (R7).
3. Gaps fill at the worst honest price (R4); stale prices freeze recalculations (R5).
4. Sizing only rounds DOWN to the permitted unit; zero quantity is a documented block.
5. Missing/stale critical inputs (bid/ask, ADV, trading status, freshness, equity) BLOCK new risk — never an optimistic default.
6. Mandatory risk exits are not overridable by any actor, including AI (`overridable: false` in-band; no code path lets an agent mutate risk config).
7. All thresholds (risk fraction, ATR multiple, R:R minimum, spread/ADV/freshness limits, partial plan) are per-strategy policy with defaults — no universal hardcoded constant.
8. F&O: leg-level validation, portfolio-level Greeks/payoff, margin labeled APPROXIMATE, IV rank withheld below sample floor, naked short options flagged UNDEFINED-RISK.

## 8. Honest limitations

- Order book: paper mode has no real depth; the bridge supplies a labeled simulated book (6 bps tier) and the analyzer treats depth as conservative-cap-only.
- Margin: labeled approximation (premium + short-option stress), not SPAN; the engine refuses to pretend otherwise.
- Event risk: the checklist consumes `event_hours` when an event calendar supplies it; without a configured calendar Q10 is NOT_APPLICABLE (never guessed).
- IV analytics need ≥60 ATM-IV history points; below that, rank/percentile return UNKNOWN with the reason attached.
- Greeks use Black-Scholes closed forms (European approximation); American/exotic adjustments are out of scope.
- No profitability claims anywhere: expectancy is computed only from real, sampled trade history with confidence caveats.

## 9. Acceptance criteria mapping (§21)

1–12: implemented and verified (structured plans on every candidate — runtime evidence; validated risk plans; long/short stop correctness tested; partial-exit logic tested; sizing respects budgets; portfolio limits across strategies; liquidity/data-quality gates; F&O uses contract specs; lifecycle auditable end-to-end; NO_TRADE supported with 17 reason codes; post-trade review functional incl. auto-generation; committee approval path routes through the engine).
13: deterministic risk gateway cannot be bypassed — decision verdicts are candidates only; order placement re-checks risk; stop gate identical for all actors.
14–16: regression suites (Python 434, market-data 82, office 32, ledger 30), tsc/eslint clean, production build passes.
17: paper/simulation mode unchanged; live trading remains disabled in code.
