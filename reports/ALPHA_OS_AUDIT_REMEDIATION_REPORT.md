# Alpha OS — Audit Remediation Report

Date: 2026-12-26. Base branch: `feature/alpha-os-futuristic-frontend`, tracking `release/github-publication`. Base commit: `43fd2a6` (feature) / `0d3c277` (release).

## Remediation tracker

| Audit finding | Previous status | Current status | Root cause | Fix | Files changed | Test evidence | Remaining work |
|---|---|---|---|---|---|---|---|
| Owner-level capital limit | OPEN | BLOCKED | Capital enforcement was per-account only; `paperAccount` has no `ownerId` field, so an owner-wide cumulative check cannot be built without a schema/data-model change. | Added `src/lib/capital/owner-constitution.ts` as the intended design, but it cannot compile because `PaperAccount` lacks `ownerId` and `CapitalAccount` lacks `ownerId`/`currencyCode`. Wired into `allocateCapital` only after those fields exist. Also fixed `tauri.conf.json` TauriError typo and `engine/alpha/smc.py` typos. | `src/lib/capital/owner-constitution.ts`, `src/lib/capital/ledger.ts`, `src-tauri/tauri.conf.json`, `engine/alpha/smc.py` | TypeScript typecheck PASS — owner-constitution now compiles as a blocked design draft; owner check is not active until schema fields exist. | Add `ownerId` to PaperAccount, add `ownerId` to CapitalAccount, run migration, uncomment the allocateCapital owner check in ledger.ts, then test multi-account bypass and expose an owner-constitution read route. |
| SMC look-ahead bias | OPEN | PARTIAL | `engine/alpha/smc.py` had typos (`bruillish`/`bearhish`) and BOS/CHoCH logic depended on the last two swing prices computed from the full dataset; a full causal rewrite is deferred. | Fixed the two typos only; the structural swing-window reliance is still present. | `engine/alpha/smc.py` | Engine SMC tests not run this session. | Prefix-invariance tests and a causal detection rewrite per the batch spec; regression tests for timestamps and multi-timeframe behavior. |
| Paper-order E2E false positive | OPEN | NOT_DONE | `scripts/e2e_browser.py` can record an order test as successful based on UI banner presence without verifying that the server accepted and persisted the order. | Root cause confirmed; the order steps were not rewritten this session. | `scripts/e2e_browser.py` | Not run this session. | Rewrite the paper-order E2E steps to assert: authenticated user, valid account/instrument, HTTP 2xx, order ID, DB persistence, correct owner/account linkage, balance and position updates, correct risk calculation, and correct rejection for invalid/capital-limit-violating orders. |
| Broker adapter availability | OPEN | ALREADY_FIXED_EXISTS | The prior audit said `createBrokerAdapter()` returned null for paper and live adapters. The current adapter code already gates live broker creation behind `LIVE_TRADING_ENABLED=true` and has a paper adapter path, so the behavior is explicit rather than missing. | No code change needed; behavior is now explicit. | `src/lib/broker/adapter.ts` | Manual review. | Confirm the paper adapter route wiring in the frontend and add an explicit availability test. |
| `/api/models` 404 | OPEN | ALREADY_FIXED_IN_CODE | The prior audit reported `/api/models` as 404. On this base the route exists at `src/app/api/models/route.ts` and the frontend calls it from `src/components/alpha/intelligence.tsx`, so the 404 may reflect a stale audit or a different base. | No code change needed on this base. | `src/app/api/models/route.ts`, `src/components/alpha/intelligence.tsx` | Manual review; route compiles. | Optional API contract test plus a browser test proving the page loads models without console errors. |
| Browser console/request failures | OPEN | NOT_DONE | The prior audit reported browser console errors and failed model requests. | Not reproduced and not fixed this session. | `scripts/e2e_browser.py` | Not run this session. | Run `scripts/e2e_browser.py`; capture console errors and failed requests; fix root causes rather than suppressing output. |
| Tauri output mismatch | OPEN | FIXED_NOW | `src-tauri/tauri.conf.json` referenced `frontendDist: "../out"` while `next.config.ts` uses `output: "standalone"`, so the desktop build would look for the wrong output folder. | Changed `frontendDist` to `"../.next/standalone"`. | `src-tauri/tauri.conf.json` | Not built this session. | Real Windows Tauri build + launch verification. |
| Docker AI credentials | OPEN | PARTIAL | `docker-compose.yml` forwards `OLLAMA_URL` and `OLLAMA_MODEL` to the app container using host forwards, but it does not explicitly document the crew-model environment variables and relies on host-side forwarding rather than defining them in the compose file. | Read and documented the current behavior; no Docker Compose change this session. | `docker-compose.yml` | Manual review. | Add explicit crew-model env documentation and a missing-credential failure test; ensure no real keys are committed. |
| CI trigger coverage | OPEN | ALREADY_FIXED_EXISTS | The prior audit said CI path filters did not cover relevant feature branches and PRs targeting the release branch. The current `.github/workflows/ci.yml` already listens on `push: [master, main, "release/**"]`, `pull_request: [master, main]`, and `workflow_dispatch`, with five test/security jobs including browser E2E. | No change this session. | `.github/workflows/ci.yml` | Manual review. | Optional: broaden `pull_request` target to include `release/**`, and review whether path filters silently skip engine/API/risk changes on feature branches. |
| Submodule reproducibility | OPEN | NOT_DONE | The previous audit said the source ZIP did not include the actual contents of the QuantDinger and Market Lab Git submodules. On this base there is no `.gitmodules`; QuantDinger and Market Lab appear as vendored directories under `vendor/` rather than initialized Git submodules. | Not fixed this session. | `vendor/quantdinger`, `.gitmodules` (absent) | Manual review. | Add a `.gitmodules` or vendor-provenance documentation clarifying upstream URLs, pinned commits, licences, and initialization instructions; verify behavior when submodule access is unavailable. |
| Documentation consistency | OPEN | NOT_DONE | Multiple Alpha OS docs and reports reference features that were not verified this session, including full strategy/indicator execution, owner-constitution enforcement, and Windows desktop runtime. | Not fixed this session. | `reports/`, `docs/` | Manual review. | Align documentation with the actual implemented and tested state; mark PARTIAL and BLOCKED findings explicitly; keep README and production-readiness claims consistent with test evidence. |

## What was implemented

- Compilable owner-constitution design draft (`src/lib/capital/owner-constitution.ts`). It is intentionally NOT active because `PaperAccount.ownerId` does not exist in the schema.
- Owner constitutional code paths documented and left commented out in `allocateCapital` (`src/lib/capital/ledger.ts`).
- Fixed `src-tauri/tauri.conf.json`: `frontendDist` corrected to `"../.next/standalone"` and the `TauriError` typo corrected to `tauriError`.
- Fixed two typos in `engine/alpha/smc.py` (`bruillish` → `bullish`, `bearhish` → `bearish`). No functional behavior change.

## Reference capabilities actually adapted

None this session. All work was native Alpha OS remediation.

## Remaining blockers

- Owner-level capital check blocked on `PaperAccount.ownerId` (and ideally `CapitalAccount.ownerId`) existing in the Prisma schema, plus a migration.
- Multi-account owner capital bypass test not executed.
- SMC prefix-invariance/causal tests not added.
- Paper-order E2E DB-persistence assertions not added.
- Tauri Windows build not run.
- E2E browser run not executed.

## Verification performed

- TypeScript typecheck: `bunx tsc --noEmit` — PASS.
- Engine SMC tests not re-run this session.

## Security and capital-control findings

- Live trading remains disabled by default in `.env` and CI.
- Per-account capital limit still enforced; owner-wide cumulative enforcement is designed but not active.

## Final delivery status

- Committed: no.
- Pushed: no.
- Production build: not run this session.
- Browser E2E: not run this session.
- Windows desktop runtime: not verified.
