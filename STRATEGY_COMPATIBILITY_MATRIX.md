# STRATEGY_COMPATIBILITY_MATRIX.md

Audit date: 2026-12-18.

Compatibility matrix for candidate sources against Alpha OS / QuantDinger Strategy API V2 / NSE-BSE.

| Source | Strategy API V2 compatible | NSE/BSE equity compatible | NSE F&O compatible | Main adaptations needed | Verdict |
|---|---|---|---|---|---|
| QuantDinger 205 (BTC/USDT perp) | Presumed yes (native format) | No — wrong market/session/costs | No — crypto perp semantics | Market hours, session calendar (Asia/Kolkata), lot size, costs (STT/GST/stamp), symbol mapping, margin, expiry. Do not assume direct compatibility. | NOT IMPORTED |
| Market Lab swing (MIT) | Adapt | Likely yes (equity swing) | Partial | Map indicators, stock universe, cost model | NOT IMPORTED |
| PyneCore strategies | Convert | Partial | Partial | Pine-to-Python equivalence is not guaranteed; verify equivalent backtests in both environments | NOT IMPORTED |
| Options Strategy Radar | No (no license) | N/A | Concept only | Re-implement financial math independently | NOT COPIED |
| QLib models | Research output only | Research only | Research only | Output feeds Strategy Intelligence; no order authority | NOT CLONED |
| TradingAgents | Research only | Research only | Research only | Adapt data sources to India | NOT CLONED |

## Compatibility gates implemented

- Asset class + target market enums in registry: EQUITY, INDEX, FUTURES, OPTIONS, CRYPTO, MULTI; NSE, BSE, NSE_FNO, CRYPTO_PERP, OTHER.
- Strategy adapted to NSE stores `target_market` and `target_market_adaptations`.
- Crypto perp strategies must be re-tested before NSE use; never auto-compatible.

## Status

No compatibility test was run against real QuantDinger Strategy API V2 (repo not cloned). Matrix records expected adaptations, not verified results.
