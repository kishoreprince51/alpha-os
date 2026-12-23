# Independent Audit — Requirement Traceability

Date: 2026-12-21.

| Requirement ID | Requirement | Expected behaviour | Implementation location | Test evidence | Result |
|---|---|---|---|---|---|
| R-01 | One authoritative capital ledger | One central capital ledger | `src/lib/capital/ledger.ts` | Internal tests only | PARTIAL |
| R-02 | One authoritative position ledger | One central position ledger | `src/lib/paper-orders.ts`, `src/lib/paper.ts` | Internal tests only | PARTIAL |
| R-03 | One authoritative OMS | Central paper OMS | `src/lib/paper-orders.ts` | Internal tests only | PARTIAL |
| R-04 | One authoritative Risk Manager | Central risk engine | `src/lib/risklib.ts`, Python risk engine | Internal tests only | PARTIAL |
| R-05 | No agent may authorise a broker order | Backend-only authorisation | `src/app/api/governance/authorize-live/route.ts` | Runtime reproduction: forged booleans returned `authorized: true` | FAIL |
| R-06 | No strategy bypasses qualification | Strategy registry gate | `src/lib/governance/deployment-gate.ts` | Main DB has 0 strategy rows | NOT_TESTED |
| R-07 | No broker adapter bypasses risk checks | No broker adapter exists | Phase 4 not implemented | Not applicable | NOT_IMPLEMENTED |
| R-08 | No frontend bypasses backend authorisation | Proxy + ownerGuard | `src/proxy.ts`, `src/lib/auth.ts` | Auth E2E: 28 passed | PASS |
| R-09 | No simulation mutates live state | Simulation is separate | `src/lib/simulation/*` | Source inspection | PASS |
| R-10 | Capital never exceeds owner allocation | Owner-assigned capital enforced | `src/lib/capital/ledger.ts` | Internal tests only | PARTIAL |
| R-11 | Strategy validation is reproducible | Deterministic validation | `engine/alpha/strategy_validation/*` | Engine tests: 546 passed | PASS |
| R-12 | Market data is labelled honestly | MOCK/UNOFFICIAL labels | `src/lib/market-data/config.ts` | Source inspection | PASS |
| R-13 | No secrets in code | Env-only secrets | `.env`, `.env.example` | Secret scan: no hardcoded secrets | PASS |
| R-14 | Build and typecheck pass | `tsc` and build succeed | `bunx tsc --noEmit`, `bun run build` | tsc exit 0; build not completed | PARTIAL |
| R-15 | Live trading disabled by default | Live account disabled | `src/lib/capital/ledger.ts` | Main DB has no live capital account | PASS |

## Contradiction noted

The governance authorization endpoint exists and can report a live-order authorization. This conflicts with the Phase 6 rule that no agent may independently authorise a broker order. The endpoint trusts request flags instead of server-side state.
