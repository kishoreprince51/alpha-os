# KRONOS INTEGRATION — Specialised Forecasting Model

- Official repository: https://github.com/shiyu-coder/Kronos
- Research paper: https://arxiv.org/abs/2508.02739
- Employee owner: **Kavya — Kronos Forecasting Specialist** (Quant Research)

## What it does in the office

Kronos is a K-line foundation model. In Project Alpha it is the **only**
source of candle-level forecasts — the CEO and general LLMs are never allowed
to invent numerical price paths. The Kronos specialist:

1. takes real OHLCV bars (engine-shaped `{ts,o,h,l,c,v}`),
2. produces multi-horizon scenario forecasts (1–20 bars),
3. reports uncertainty (p5/p25/p50/p75/p95 per step),
4. validates itself walk-forward against a persistence baseline,
5. always discloses backend, model version and input timestamp range.

## Where it runs

| Piece | File | Purpose |
|---|---|---|
| Core module | `engine/alpha/kronos.py` | Backend selection, forecast, validation, honesty labels |
| Engine command | `kronos.forecast` (`engine/cli.py`, `engine/api.py`) | JSON-over-stdio / HTTP transport used by Next.js |
| Standalone service | `services/kronos_service.py` | Direct CLI/import use without the web app (`python3 services/kronos_service.py --symbol ^NSEI --horizon 5`) |
| API route | `GET /api/kronos?symbol=NIFTY50&horizon=5` | Owner/desk on-demand forecast (persists to `KronosForecastRow`) |
| Scheduler | briefing step | Index + top scan-candidate forecast every morning |

## Backends (honest selection)

```python
forecast(symbol, bars, horizon, source)
  → tries  _kronos_forecast()   # real Kronos-mini weights via HF transformers
  → else   _mc_forecast()       # labelled STATISTICAL fallback
```

- **KRONOS_MINI — PARTIAL.** `AutoModelForCausalLM.from_pretrained(
  "shiyu-coder/Kronos-mini", trust_remote_code=True)` with per-sequence
  z-score normalisation and `model.generate(x, horizon)`, per the official
  repo. This path requires `torch` + `transformers` and a model download;
  this sandbox has neither, so it is coded and guarded but **not exercised
  here**. First run on suitable hardware will exercise it; failures degrade
  cleanly to the fallback with the reason recorded in `backend_honesty`.
- **STATISTICAL — VERIFIED.** Monte-Carlo on the same real OHLCV: block
  bootstrap of the last 120 log returns (4000 paths, fixed seed), drift
  shrunk 75 % toward zero, quantile bands per step. Labelled
  `montecarlo-blockbootstrap-v1`, never presented as the Kronos model.

## Output contract (identical for both backends)

```json
{
  "symbol": "NIFTY50", "backend": "STATISTICAL", "model_version": "…",
  "backend_honesty": "…did NOT run…Monte-Carlo scenarios on real OHLCV",
  "horizon_bars": 5, "last_close": 24123.4,
  "input": { "bars": 180, "first_ts": "…", "last_ts": "…", "source": "MIXED" },
  "forecast_steps": [ { "step": 1, "p5": …, "p25": …, "p50": …, "p75": …, "p95": … } ],
  "expected_move_pct": -1.97, "band_width_pct": 6.8,
  "uncertainty_note": "…",
  "validation": { "walk_forward_steps": 100, "directional_hit_rate": 0.48,
                  "persistence_baseline_hit_rate": 0.47, "mae": …, "verdict": "NO_EDGE" },
  "disclaimer": "Forecast scenarios, not guaranteed prices…"
}
```

Validation verdicts: `NO_EDGE` (does not beat random walk — uncertainty bands
still useful, directional claims are not) or `WEAK_EDGE`. The CEO's briefing
quotes the verdict verbatim.

## Verification evidence

- `engine/tests/test_kronos.py` — 6 tests: contract & labels, quantile
  monotonicity, band widening with horizon, seeded determinism, validation
  reporting, insufficient-bars rejection, horizon clamping. **6/6 passed.**
- CLI smoke: `kronos.forecast` returns the full labelled envelope.
- Live: the 2026-11-11 morning briefing carries a real STATISTICAL forecast
  for NIFTY 50 (`expected_move_pct -1.97`, `NO_EDGE` verdict quoted by the CEO).
- `/api/kronos` exercised by the API suite (label + bands + validation checks).

## Upgrading to real Kronos-mini

```bash
pip install torch transformers   # CPU build is sufficient for -mini
# first call auto-downloads weights; thereafter cached
python3 services/kronos_service.py --symbol ^NSEI --horizon 5
```

Kronos-small / -base: swap `MODEL_ID` in `engine/alpha/kronos.py`; benchmark
horizon latency before enabling in the scheduler. Recommended next steps:
(a) A/B the two backends on 1 year of NIFTY bars, (b) record which backend
produced each stored `KronosForecastRow` (already persisted), (c) only ever
surface both with their labels.
