# Project Alpha OS — Independent QA Report

**Reviewer stance:** this review was executed as a fresh audit of the remediation commits (`ad2612d`, `0640bb7`, `5966085`, and final packaging) — the reviewer re-derived results independently instead of trusting the implementation report. Probes were deliberately chosen OUTSIDE the fix-cycle test surface.

## 1. Independent re-verification (probes not used by the fix tests)

| Probe | Method | Result |
|---|---|---|
| **Equity identity, mixed directions with costs** | Two symbols, long winner (+30%) and short winner (−30%), spread 6bps, ₹2L capital — final equity re-derived as `start + Σ net_pnl` | **249,236.87 == 249,236.87** (exact) |
| **Options stamp duty re-derived by hand** | `0.003% × ₹1,00,000 BUY = ₹3.00` vs implementation | **3.00 == 3.00**; SELL stamp 0.00; SELL STT 150.00 == 0.15% × 1L |
| **Schedule band boundaries** | 2024-09-30 vs 2024-10-01 futures STT | 12.50 (old band) → 20.00 (new band) — bands are effective-dated and inclusive-correct |
| **Permission bypass variants NOT in the fix tests** | whitespace-padded source id `" yahoo "` for RESEARCH; lowercase `"mock"` export; whitespace purpose `" research "` | padded source **denied** (fail closed); lowercase normalized correctly (self-generated data exportable by design); whitespace purpose **rejected** (strict — documented behaviour, not an accident) |
| **Full-suite re-run after all fixes** | pytest + all bun suites + tsc + build | see FINAL_TEST_RESULTS §2 — all green |

## 2. QA questions answered (master-prompt §13-I)

**Can the same issue occur elsewhere?**
- The equity-accounting defect existed ONLY in the portfolio simulator; the live paper ledger (`src/lib/risklib.ts::computeAccountState`) already used the correct identity (`equity = capitalBase + realizedToDate`) and was verified independently. The single-symbol simulator uses a P&L-style ledger that is internally consistent (ledger identity test passes). No third equity path exists.
- The stamp-duty side error existed only in `paper.charges`; every charges caller goes through that one function (verified by grep).

**Is there another way to bypass the validation?**
- Purpose strings: closed vocabulary, unknown → exception (tested, plus whitespace variant probed).
- Sources: unknown → denied; DB records can narrow or authorize, expiry is checked BEFORE list membership; case/whitespace variants normalize to fail-closed (probed).
- Residual risk (disclosed): `filterBarsByPurpose` is synchronous and does not consult DB `permissionsJson` (hot-path design); the DB-authoritative gate is `assertSourcePermitted`, used at route boundaries. An operator who edits the built-in `SOURCE_PURPOSES` map in code bypasses DB records — mitigated by the audit trail on every filtering decision and the route-level gate.

**Is the financial formula independently correct?**
- Equity identity re-derived above; charge components re-derived against two official sources (NSE investor page, Zerodha charges page) with the source URLs and verification timestamp embedded in the schedule and per-charge line items.
- Stamp-duty side/rate correction is the single most consequential change; the golden tests state the source for every expectation and the previously-incorrect legacy test was corrected WITH its reasoning documented in the test body.

**Does the test validate the underlying requirement?**
- The flat-market tests assert the REQUIREMENT (equity ≈ capital on an unmoved market, both directions symmetric) rather than the implementation's specific numbers.
- The permission tests attempt actual unauthorized ACCESS paths (unknown purpose, unknown source, expired authorization, narrowed lists, unofficial-source pricing, third-party export) — each demonstrates rejection, not UI hiding.

**Could a retry or crash corrupt financial state?**
- Fills are one transaction (order + position + trade + audit + outbox); duplicate-fill idempotency is tested; the reconciliation service detects position/fill divergence and does NOT auto-repair (tested: tampered position stays tampered until an owner decision).
- SQLite WAL + busy-timeout verified at boot; graceful shutdown stops scheduler/poller and disconnects Prisma.

**Does a restart preserve correct state?**
- Ledger rows are durable; reconciliation after restart would report any divergence. (Full crash-restart fault-injection suite remains a carried-forward item.)

**Hidden assumptions about market data?**
- The portfolio simulator values symbols without a fresh bar at their last known close (never zero) — stated in the identity docstring.
- Purpose-filtered `getBars` rows carry `source` labels; callers that omit a purpose get unfiltered rows WITH labels — this is allowed only for internal flow-control (documented in the function contract).

**Did the changes introduce a regression?**
- Full battery after every cycle: Python 279, market-data 82, ledger 24, office 32, permissions 17, tsc clean, production build green, health endpoint 200. One legacy test (`test_orders.py::test_charges_options_sell_side`) encoded the audited stamp-duty defect; it was corrected against the sourced schedule with the reasoning in the test body — this is a correction, not a mask.

## 3. Verdict

- The four P0 blockers are **independently VERIFIED** fixed (probes above + regression suites).
- Release gates 0 and 1 pass; gate 2 is PARTIAL solely due to environment-absent Docker/security tooling (documented, not concealed).
- Gates 3–4 remain intentionally out of scope (`LIVE_TRADING_ENABLED=false`).
- The register (`AUTONOMOUS_FIX_REGISTER.md`) matches reality on re-inspection; carried-forward items are disclosed rather than downgraded.
