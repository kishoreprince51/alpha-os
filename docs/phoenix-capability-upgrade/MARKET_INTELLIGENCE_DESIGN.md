# Market Intelligence Centre Design (Module D)

## 1. What existed before

- `engine/alpha/breadth.py::compute_breadth(universe, lookback=20)` — advance/decline counts, A/D ratio, breadth-positive %, `% above short/long SMA`.
- `engine/alpha/regime.py::classify(index_bars, vix_bars)` — transparent rule-based regime label, volatility state, index context and reasons; exposed at `/api/regime` and the Regime Monitor page.
- Local `PriceBar` store with 27,800 rows across 43 instruments; indices present: `NIFTY50`, `BANKNIFTY`, `INDIAVIX`.
- No unified market overview, no highs/lows stats, no volume participation, no sector heatmap/rotation, no institutional-activity status block, no automated reports.

## 2. New engine module (`engine/alpha/market_intel.py`)

### `build_intelligence(indices, universe, sectors=None, vix_bars=None, lookback=20)`

Inputs: `indices` and `universe` as `{symbol: bars[]}` maps of labeled daily bars; `sectors` as `{symbol: sector}`; optional VIX bars.

Outputs:
- `indices.rows[]`: per index `{ symbol, close, change_pct, ret_5d_pct, ret_20d_pct, ret_60d_pct, trend, last_ts, data_points }`. Trend is classified by existing regime helper conventions.
- `primary_index`: prefers `NIFTY50`, then `NIFTY`, `BANKNIFTY`, else first available.
- `breadth`: result of existing `compute_breadth(universe, lookback)` (reused, not reimplemented).
- `highs_lows`: per symbol with ≥30 bars, compares the last bar's high/low to the prior 252-bar (52w) and 20-bar extremes (current bar excluded from reference). Reports counts and method; reports `available:false` with reason when not computable.
- `volume_participation`: average of (last volume / prior 20-bar average volume) and % of symbols above average; method stated.
- `sectors`: groups universe by sector from the instrument master; per sector `{ sector, symbols, avg_return_pct, advance_ratio, pct_above_sma20, relative_strength_vs_index_pct, rank }`; `rotation: { leaders, laggards, note }` — descriptive trailing-return ranking, not a forecast.
- `regime`: wrapper around existing `regime.classify` on the primary index + VIX:
  - `regime`, `vol_state`, `vix`, index context, `reasons[]` (from existing classifier);
  - `confidence` (25–95): heuristic `45 + min(EMA50/EMA200 separation % × 3, 30) + 10 if trend clear + 5 if vol HIGH/EXTREME − 10 if VIX missing`; `confidence_basis` states it is not a probability;
  - `methodology { inputs[], rules[], model }` — rule list: VIX>25 CRISIS, VIX>18 HIGH_VOLATILITY, EMA50>EMA200 & price>EMA50 & 60d return>5% BULL_TRENDING, inverse BEAR_TRENDING, VIX<11 LOW_VOLATILITY_CRUSH, else SIDEWAYS;
  - `as_of` (last index bar ts), `computed_at` (UTC iso);
  - `historical_validation`: in-sample descriptive walk through past points every 20 bars from bar 220, classifying with the same rule and measuring the next 5-bar index return per regime (`samples`, `mean_forward_5d_return_pct`, `positive_pct`), with a note that it is descriptive and not a forecast. Points are limited by the stored history length (needs ≥220 bars before a point).
  - Returns `available:false` with reason if the primary index has <210 bars.
- `institutional_activity`: always `{ available: false, reason, source: "NONE" }` — no free, legally accessible exchange FII/DII or derivatives-positioning feed is configured; values are never fabricated or estimated.
- `data_freshness`: latest bar timestamp across supplied histories, index/universe symbol counts and skipped count, source description (`local PriceBar store (labeled MOCK / TEJHQ)`).
- `label`: `DERIVED_FROM_LOCAL_BARS` (module `DATA_LABEL`), `limitations[]`.

### `generate_report(kind, intel, fno=None)`

Deterministic markdown reports for `PRE_MARKET`, `INTRADAY`, `POST_MARKET`, `WEEKLY_REVIEW`, `SECTOR_ROTATION`, `FNO_POSITIONING`. Sections are included only when the underlying data is available: data label, index overview table, regime block + validation, breadth/highs-lows/volume, sector rotation table, and for F&O positioning the supplied F&O snapshot (SIMULATED label). Returns `{ kind, title, body, data_label, sections_present }`.

## 3. Service and API

`src/lib/market-intel/service.ts` (server-only):
- `loadMarketIntelPayload()`: reads active instruments; index instruments (`segment=INDEX`) get 320 daily bars each (`getBars(..., "RESEARCH")`); `INDIAVIX` bars are separated as `vix_bars`; EQ instruments (≤300) get 260 daily bars into `universe` plus a `sectors` map from the instrument master. Instruments with <2 bars are excluded and counted as skipped.
- `computeMarketIntel()`: `runEngine("market.intel", payload, 120s)`.
- `loadFnoSnapshot()`: for the F&O report only, builds the SIMULATED NIFTY50 chain via `mock.chain`, then metrics/max pain/OI buildup, labeled SIMULATED.
- `REPORT_KINDS` constant shared with the route and UI.

`src/app/api/market-intelligence/route.ts`:
- `GET`: `{ intel, reports (latest 8 metadata), reportKinds }`.
- `POST { kind }`: validates kind, recomputes intel (so reports reflect current bars), optionally loads F&O snapshot for `FNO_POSITIONING`, runs `market.report`, persists `MarketReport` (dayKey in IST), best-effort posts a `NoticeboardPost` (`kind:"RESEARCH", source:"SYSTEM", dataLabel:"SIMULATED"` is the fixed noticeboard tag set for the post; the report body itself carries the true data label) with payload `{ reportId, reportKind, dataLabel, generatedAt }`, audits `MARKET_REPORT_GENERATED`, returns the report + `noticeboardId`.

*Note on the noticeboard tag:* `NoticeboardPost.dataLabel` is set to `SIMULATED` conservatively because noticeboard posts may be consumed by LLM agents; the actual report label is preserved inside the report record and payload.

## 4. Frontend (`src/components/alpha/market-intelligence.tsx`)

- Nav entry **Market Intelligence** under RESEARCH.
- Data freshness strip: label, latest bar time, index/universe counts, skipped, lookback, source, computed time.
- Index overview cards: close, today change, 5d/20d/60d returns, trend badge, last bar date, bar count.
- Regime card: regime, vol state, confidence (heuristic), index close/60d/VIX/EMA separation, reasons, methodology inputs/rules/model, confidence basis, as-of/computed timestamps, historical validation table + note.
- Breadth/participation card: advancers/decliners/unchanged, A/D ratio, breadth positive %, above 20-SMA / long SMA, highs/lows, volume participation, methods.
- Sector heatmap & rotation: colour-scaled return and RS cells (emerald/rose alpha by magnitude), advance ratio, % above 20-SMA, symbols, leaders/laggards badges, note.
- Institutional activity card: explicit UNAVAILABLE notice (reason + source) when unavailable.
- Automated reports: kind selector (6 kinds), Generate button, rendered report body with title/kind/time/data label, and recent stored report metadata table.
- Limitations notice from engine payload.
- Loading, error and refresh states; all fetches via the shared `api` helper.

## 5. Limitations and blocked items

- **SENSEX and sector indices**: not present in the local instrument master; index overview shows only stored indices (`NIFTY50`, `BANKNIFTY`, `INDIAVIX` is used as VIX input, not displayed as an index card since it is extracted into `vix_bars`). Adding them requires storing history under `INDEX`/sector-index instruments (no paid feed).
- **FII/DII and derivatives positioning**: blocked by data source (see above).
- **Breadth/highs-lows/sector stats** cover the local 40-symbol NSE EQ universe, not the full market.
- Regime historical validation is in-sample and limited to the stored index history; it is explicitly non-predictive.
- Reports are deterministic template reports, not LLM narrative; feeding them to agents relies on the existing noticeboard/research pipeline.
