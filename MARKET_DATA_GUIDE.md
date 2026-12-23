# MARKET DATA GUIDE — Providers, Labels, Honest Limits

## Status in this build (2026-11-11)

| Provider | Mode | Status | Notes |
|---|---|---|---|
| MOCK | SIMULATED | UP | Deterministic synthetic generator (`engine/alpha/mockgen.py`). Every value labelled MOCK. Used for seeded bars and paper fills. |
| YAHOO | UNOFFICIAL | UP | Unofficial Yahoo Finance quotes/bars (`engine/alpha/yahoo.py`). Delayed, unlicensed; never used for orders. |
| KITE (Zerodha) | LIVE | DISABLED | Adapter coded; inert until API key + subscription configured. |
| ANGEL (SmartAPI) | LIVE | DISABLED | Adapter coded; inert until credentials configured. |
| UPSTOX | LIVE | DISABLED | Adapter coded; inert until credentials configured. |

**There is no live feed in this environment.** Nothing pretends otherwise: the
top bar says `DATA MOCK · LABELLED`, every notice carries `SIMULATED`, and the
CEO's briefing states it in text. Enabling a real broker adapter requires
credentials **plus** market-data licensing review — see "Going live" below.

## Data flow (architecture)

```
Provider adapter (MOCK gen / Yahoo fetch / broker API when enabled)
        ↓
Normalizer  — engine/alpha/* shape: {ts, o, h, l, c, v, source}
        ↓
Quality validator — freshness (bar age), completeness, duplicate guard
        ↓
SQLite storage — PriceBar (instrument, timeframe, ts unique) / NewsItem /
                 EconomicEvent, each row carrying its SOURCE label
        ↓
Agent research services (committee orchestrator, scheduler, Kronos desk)
```

## Label semantics (shown in the UI)

- **SIMULATED** — synthetic MOCK values. Safe for research/demo; never a market fact.
- **UNOFFICIAL** — real-world data via Yahoo's public endpoints; delayed and
  not licensed for redistribution.
- **LIVE** — a real broker feed with proper entitlements. None active here.
- **DISABLED** — adapter present, credentials absent (the honest state).
- **STALE / DATA UNAVAILABLE** — freshness checks failed; rows show this
  instead of silently serving old prices.

## Freshness & safety rules (enforced in code, VERIFIED)

1. **Committee red-team veto:** bars older than 72 h → hard VETO, no
   recommendation (stale data must not look tradable).
2. **36–72 h** → CHALLENGE (flagged in the decision reason).
3. **Monitor cycle:** uses the last two daily bars; providers DOWN post a
   noticeboard ALERT and pause live-market research.
4. **Paper fills** always record `refPriceSource` — a fill never claims a
   price provenance it didn't have.

## Provider adapters (official docs)

- Upstox: https://upstox.com/developer/api-documentation/
- Angel One SmartAPI: https://smartapi.angelone.in/docs
- Zerodha Kite Connect: https://kite.trade/docs/connect/v3/

Each adapter must: authenticate server-side only, respect rate limits, tag
every row with provider + fetch time, and expose a health probe for the
scheduler's connectivity check. Credentials live in the Settings store
(server-side); the browser never sees them.

## Going live (checklist — not performed in this build)

1. Broker account + market-data subscription (NSE/BSE entitlements).
2. API credentials stored server-side (Settings → provider config).
3. Licensing review for redistribution of quotes inside your own UI.
4. SEBI regulatory review for any research-distribution obligations.
5. Flip provider status DISABLED → LIVE; labels update automatically.

**Live order placement remains code-disabled regardless of data status.**

---

## 2026-12-06 Market-Data Engineering Update

- **Purpose enforcement is real**: `GET /api/market-data/consume?kind=bars` filters every row by its source's permitted purposes (MOCK self-cleared synthetic, TEJHQ research-only EOD, YAHOO display-only, unknown sources fail closed). The response reports exactly what was permitted, withheld and why.
- **Purpose vocabulary**: `DISPLAY`, `RESEARCH`, `MODEL_TRAINING`, `NON_DISPLAY_EXECUTION`, `HISTORICAL_REPLAY`, `EXPORT` (plus the original departmental purposes). No third-party source in the zero-budget posture permits training or redistribution.
- **Source-consistent backtests**: mixed-provider history is rejected unless a single source is selected; results carry data source/license lineage in `execution`.
- **Canonical instrument master**: ISIN, exchange token, tick size, product type, expiry/strike/option type, trading status, and `InstrumentAlias` windows for historical identity changes; `src/lib/instruments.ts` resolves identifiers point-in-time.
- **Storage evaluation (documented, not deployed)**: Parquet for immutable research snapshots and DuckDB for analytical queries when history outgrows SQLite; PostgreSQL for multi-worker operational metadata. Unlimited tick history must never live in the primary application database.
- **Capability honesty**: L1/L2 depth, tick events, options chains, OI/IV/Greeks, futures basis and calendars are available only where a provider adapter and entitlement are configured and tested; unconfigured capabilities are labelled unavailable, never simulated as real.
