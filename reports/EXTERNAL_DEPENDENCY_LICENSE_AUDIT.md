# EXTERNAL DEPENDENCY LICENSE AUDIT — Addendum repositories

**Date:** 2026-11-29 · **Scope:** the 10 repositories requested in the addendum (plus carry-over items from the prior research pass where they affect §A–§H). Licence statements marked ✔ were confirmed against fetched licence/LICENSE-page/PyPI evidence; ◐ means "strong evidence but confirm the LICENSE file at integration time before any code reuse".

| Repository | Licence (evidence) | Verdict for Alpha | Risk notes |
|---|---|---|---|
| microsoft/RD-Agent | MIT ✔ (LICENSE + third-party corroboration) | **ALLOWED** | permissive; no copyleft; attribution kept in docs |
| microsoft/qlib | MIT ◐ (MIT is the project's licence; confirm LICENSE file before reuse) | **ALLOWED (reference)** | no code reused this pass |
| AI4Finance-Foundation/FinRL-Trading (FinRL-X) | MIT ◐ (AI4Finance foundation default is MIT; confirm repo LICENSE) | **ALLOWED (interface-adopt)** | design adopted, zero code copied |
| nautechsystems/nautilus_trader | LGPL-3.0 ◐ (project Open-Source Licensing policy page) | **DENIED for embedding** | LGPL obligations + Rust core; use as architecture reference only |
| openbq-org/OpenBB | Apache-2.0 ✔ (release notes document AGPL→Apache-2.0 transition; confirm LICENSE at integration) | **ALLOWED (reference)** | historical AGPL commits must not be copied into proprietary-adjacent code |
| TauricResearch/TradingAgents | Apache-2.0 ✔ (stated in repo metadata) | **ALLOWED (reference)** | — |
| AI4Finance-Foundation/FinRobot | MIT ✔ (PyPI metadata) | **ALLOWED (reference)** | — |
| QuantConnect/Lean | Apache-2.0 ✔ (LICENSE file) | **ALLOWED (reference)** | operational weight, not licence, is the blocker |
| polakowo/vectorbt | Apache-2.0 WITH Commons Clause ✔ (vectorbt.dev/terms + PyPI) | **REVIEW** | Commons Clause: may not sell the software or a service built on it; internal research OK; revisit before any hosted offering |
| freqtrade/freqtrade | GPL-3.0 ◐ (project docs; confirm LICENSE) | **DENIED** | strong copyleft + crypto-exchange scope (out of NSE/BSE mission) |

## Carry-over items relevant to §A–§H (from the prior research pass, unchanged)

| Repository | Licence | Verdict |
|---|---|---|
| ranaroussi/yfinance | Apache-2.0 ✔ | ALLOWED — corporate-actions/fundamentals evaluation |
| TA-Lib/ta-lib-python | BSD-3-Clause ✔ | ALLOWED — evaluation queued |
| bukosabino/ta | MIT ◐ (PyPI) | ALLOWED — evaluation queued |
| PyPortfolio/PyPortfolioOpt | MIT ✔ | ALLOWED — **superseded by in-house `engine/alpha/portfolio.py` this pass** (kept as cross-validation reference) |
| ranaroussi/quantstats | Apache-2.0 ✔ | ALLOWED — tear-sheet evaluation |
| kernc/backtesting.py | AGPL-3.0 ✔ | DENIED |
| mementum/backtrader | GPL-3.0 ✔ | DENIED |
| shiyu-coder/Kronos (+ HF NeoQuasar weights) | to verify at integration | BLOCKED (weights/GPU) |
| jugaad-py/jugaad-data | unverified | REVIEW — must clear licence + NSE ToS before any use |
| huggingface/transformers | Apache-2.0 ✔ | BLOCKED (Kronos dependency only) |

## Policy applied

1. Permissive (MIT/Apache-2.0/BSD/ISC) → integration allowed through the upgrade policy (evaluate → test → owner approval).
2. Weak/ambiguous (LGPL, Commons Clause, MPL) → reference/evaluation only; no embedding without owner sign-off on the specific clause.
3. Strong copyleft (GPL/AGPL/SSPL) → denied; reading as reference is fine.
4. This pass added **zero** external runtime dependencies; all §A/B/E features are in-house deterministic Python (project's own MIT-equivalent posture) with their own tests.

## Attestation

No licence-protected code was copied into Project Alpha OS. The two adopted patterns (FinRL-X weight interface; RD-Agent experiment loop) are ideas, not code, and both projects' licences permit unrestricted design inspiration. Evidence of correct operation for the new in-house modules lives in `engine/tests/test_portfolio.py`, `engine/tests/test_factors.py`, `engine/tests/test_robustness.py`.
