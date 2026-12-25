# Data Source and License Register

## 1. Operating constitution preserved

- ₹0 market-data budget: no paid API, subscription or broker feed is used or required by this upgrade.
- No scraping, no reverse-engineered private APIs, no broker dependency for research.
- No Phoenix Screener code, assets or databases were copied; only capability categories from the brief were used as requirements.
- Every value shown is labelled with its source class; historical/simulated values are never presented as live.

## 2. Source classifications used in this upgrade

| Class | Where it appears |
|---|---|
| `SIMULATED` | Option chains (`mock.chain`, `mockgen.generate_chain`) → `/api/fno` `label`/`dataSourceClass`, F&O page badge, F&O report snapshot; noticeboard posts conservatively tagged `SIMULATED` |
| `MOCK` | Local `PriceBar` rows produced by the deterministic mock generator (seed dataset); surfaced as `data_source` in scanner results and `MOCK` badge on scanner/market intelligence |
| `Historical` / local EOD (`TEJHQ` or similar synced source) | Supported by `PriceBar` and `getBars`; if present, shown as `data_source` / source string. Publicly downloadable EOD data is historical EOD, not live. |
| `DERIVED_FROM_LOCAL_BARS` | Market intelligence payload label (computed from whatever labeled bars exist locally) |
| `DERIVED_FROM_CHAIN_OI` | Max-pain calculation output source |
| `NONE` | Institutional activity block (FII/DII unavailable) |
| `LIVE_AUTHORIZED` | Not used by any new module. No live-authorized feed is configured for option chains, FII/DII, or the new pages. |

Local store contents at verification time: 43 instruments — 40 NSE equities (sectors: BANK, IT, FMCG, ENERGY, AUTO, METALS, PHARMA, FINANCIALS, INFRA, TELECOM), indices NIFTY50, BANKNIFTY, INDIAVIX; 27,800 daily `PriceBar` rows; 26 F&O-flagged symbols. No BSE instruments, no SENSEX, no sector indices.

## 3. Module-by-module data sources

| Module | Data used | Class | Limitations |
|---|---|---|---|
| Scanner rules | Local daily bars via `getBars(id, "1d", 260, "RESEARCH")`; NIFTY50 bars for RS | MOCK / synced EOD as stored | NSE-only universe (40 EQ); no intraday bars; no corporate-action adjustment inside rule indicators |
| F&O chain & strategies | `mock.chain` around last labeled spot; deterministic mock IV/OI/LTP/`ltp_prev` | SIMULATED | No live chain; single expiry per symbol; no historical option data; IV rank/percentile unavailable |
| Backtesting | Local daily bars (`PriceBar`), `paper.charges` date-aware statutory schedule | MOCK / synced EOD as stored | Equity daily only; no F&O backtests; charge schedule approximation for periods not covered by tables |
| Market intelligence | Local daily bars for indices + EQ universe, instrument master sectors | MOCK / synced EOD; derived | FII/DII blocked; no SENSEX/sector indices; universe not full market; regime validation in-sample |
| Market reports | Derived from the above; F&O positioning uses SIMULATED snapshot | DERIVED_FROM_LOCAL_BARS | Deterministic template reports |

## 4. Why no free live option chain / FII-DII feed is integrated

- NSE/BSE do not publish a free, stable, licensed real-time option chain or FII/DII API for this use; third-party websites and unofficial endpoints are prohibited by the operating constitution (no scraping / reverse-engineered private APIs).
- Therefore the F&O centre operates as a research lab on clearly labelled simulated chains and historical/derived analytics, and institutional activity is shown as unavailable. If a compliant source becomes available, it plugs into the same `chain` contract and label fields.

## 5. Dependencies and licenses (no new packages added)

The upgrade introduced **no new third-party dependency** in either the Node or Python layer. Existing dependencies remain under their original licenses; authoritative texts are in each package's `LICENSE` file (`node_modules/<pkg>/`, Python site-packages).

| Dependency | Role in this change | License (existing) |
|---|---|---|
| Next.js / React | App framework, existing | MIT |
| Prisma ORM (client/runtime) | New models `ScanDefinition`, `ScanSignal`, `MarketReport` | Apache-2.0 |
| Python: pandas, numpy | Indicator/rule/market computations (existing) | BSD-3-Clause |
| Python: pytest | Test runner | MIT |
| Lucide React icons | Existing UI icons | ISC |
| Radix UI, Tailwind CSS, Recharts/motion and other UI packages | Existing design system | MIT (Recharts MIT, Tailwind MIT, Radix MIT; check each package for exact text) |
| SQLite | Embedded database file `db/custom.db` | Public domain |

Platform/data attribution: market-data providers are recorded in the existing `MarketDataSource` registry and entitlement layer; mock bars/chains are self-generated deterministic synthetic data (no third-party attribution needed). QuantDinger adapter (existing) references `OpenByteInc/QuantDinger` for catalogue metadata only; no QuantDinger source was copied in this change.

## 6. Obligations

- Keep labels (SIMULATED/MOCK/DERIVED) intact whenever data is displayed or passed to agents.
- Do not attach a live label to mock/simulated output.
- If a synced provider is used later, verify its license terms and register it in the existing source registry/entitlements before enabling `RESEARCH` purpose access.
- No vendor redistribution of restricted data is performed.
