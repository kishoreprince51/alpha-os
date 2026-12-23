# PHASE_2A_SECURITY_AND_LICENSE_REVIEW.md

Date: 2026-12-20

## Security
- No broker credentials requested, stored or logged.
- Live trading stays disabled; no broker endpoint connected.
- No production DB schema, OMS, ledger, risk thresholds or capital limits changed.
- Isolated service runs in WSL2 venv, not in production runtime. It has no database driver or path to Alpha OS trading tables.
- PoC reads only its own TEST_ONLY fixture and writes only to `experiments/nautilus_poc/out`.
- No scraping, no CAPTCHA bypass, no paid subscription, no hidden network calls from PoC.
- Provider matrix uses official docs only; UNVERIFIED items are marked.
- Residual risk: release candidate dependency (2.0.0rc11); future production use needs pinning, SBOM and review. WSL environment shares host RAM; heavy runs could affect host.

## Licenses
| Component | License | Obligation / finding |
|---|---|---|
| NautilusTrader | LGPL-3.0 | Used as isolated external library; no modification; notice retained. If distribution occurs, comply with LGPL notice/source-for-library rules. |
| pandas | BSD-3-Clause | Notice retained in venv. |
| numpy | BSD-3-Clause | Notice retained. |
| OpenBB | Apache-2.0 (V5) | Reference only in Phase 2A. |
| backtesting.py | AGPL-3.0 | Not installed, not vendored. |
| freqtrade | GPL-3.0 | Not installed, no code reused. |
| TradeNote | GPL-3.0-or-later | No code copied; Prisma models unchanged. |
| TradingAgents | Apache-2.0 | No code added; patterns only. |

No incompatible licensed code was copied. No credentials in source, logs or reports.
