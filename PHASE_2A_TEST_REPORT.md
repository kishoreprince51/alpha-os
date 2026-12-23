# PHASE_2A_TEST_REPORT.md

Date: 2026-12-20
Environment: WSL2 Ubuntu 26.04, Python 3.14.4, nautilus-trader 2.0.0rc11, isolated venv. All fixtures TEST_ONLY synthetic.

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| T01 | Fixture labelled TEST_ONLY | Header contains TEST_ONLY / NOT MARKET DATA | Present | PASS | `experiments/nautilus_poc/test_poc.py` test_01 |
| T02 | PoC runs and exports contract | environment=SIMULATION_ONLY, engine/version pinned, dataset TEST_ONLY, orders>=2, fills>=2, positions=1 | All true | PASS | test_02, `out/poc_result_*.json` |
| T03 | Repeatability | Two runs identical summary and fills | Identical (₹100,027.80, same AvgPx/FilledQty) | PASS | test_03 |
| T04 | Capital consistency | Final balance = ₹100,027.80 | ₹100,027.80 | PASS | test_04 |
| T05 | Malformed bar rejected | high < low raises | Raised exception | PASS | test_05 |
| T06 | No writes outside experiments | Outputs under `experiments/nautilus_poc/out` | Confirmed | PASS | test_06 |
| T07 | Instrument mapping / timestamp preservation | Equity RELIANCE on XNSE; 60 bars with ISO timestamps | Bars processed, iterations=60 | PASS | `run.log`, result JSON |
| T08 | Simulated order lifecycle & fills | 2 orders, 2 fills, 1 closed position | 2 / 2 / 1 | PASS | result summary |
| T09 | Fees | ₹20 per fill × 2 deducted | Balance below gross (final 100,027.80) | PASS | result summary |
| T10 | Failure isolation / recovery | Kill mid-run, next run succeeds | KILLED_RC -9; RECOVERY_POC_OK True | PASS | subprocess test output |
| T11 | Throughput 10k bars | Complete run | 0.66 s, 15,150 bars/s, peak 198.7 MB | PASS | `out/throughput.json` |
| T12 | Partial fills / rejected orders | Simulated | NOT TESTED in PoC (DefaultFillModel full fill) | NOT TESTED | — |
| T13 | Slippage model | One-tick slippage tested | NOT TESTED (no-slippage assumption) | NOT TESTED | — |
| T14 | Invalid / stale data rejection by Alpha gateway | Blocked | NOT TESTED in PoC (Alpha-side validation exists, not wired to PoC) | NOT TESTED | — |
| T15 | Absence of production DB writes | No DB file touched | PoC code writes only to experiments out/; no DB path present | PASS (by design + T06) | code review |
| T16 | Alpha OS Python 3.11 baseline tests | Suite passes | 14 collection errors: `ModuleNotFoundError: pandas` in system Python | FAIL (pre-existing env) | pytest output |

Summary: 11 PASS, 1 FAIL (pre-existing environment dependency), 3 NOT TESTED (out of PoC scope).
No expected result was changed to get a pass.
