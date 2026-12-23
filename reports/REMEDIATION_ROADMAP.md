# Remediation Roadmap — Alpha OS

**Date:** 2026-12-23 · Derived from the lifecycle audit. No fix applied yet (read-only audit).

Each item: problem, root cause, components, evidence, fix, dependencies, regression risk, acceptance, verification.

---

## P0 — Critical safety / integrity

### P0-1 Make OmniQuant research deterministic and real
- **Problem:** `computeTechnicalIndicators` returns `Math.random()` values; scores are non-reproducible.
- **Root cause:** demo shortcut used as the production fallback.
- **Components:** `src/lib/omniquant-research.ts`.
- **Evidence:** 16 `Math.random()` sites (grep this session).
- **Fix:** call the deterministic engine (`runEngine("indicators.snapshot", { bars })`) from `src/lib/engine.ts`; remove all RNG; if bars are missing, return `null` and add to `limitations` (never fabricate).
- **Dependencies:** none.
- **Regression risk:** low; isolated module.
- **Acceptance:** same input twice → identical score; no `Math.random` remains; test asserts byte-identical output.
- **Verify:** new unit test + manual double call.

---

## P1 — Core functionality / integration

### P1-1 Rewrite `scripts/api_test.mjs` for the secured model
- **Problem:** harness expects the removed open-access auth model.
- **Root cause:** auth hardened after the harness was written.
- **Fix:** authenticate (login → cookie) before protected calls; assert 401 without cookie, 200 with.
- **Acceptance:** harness passes on a secured build.
- **Verify:** `bun run test:api`.

### P1-2 Stop the build from tracing `db/`
- **Problem:** Turbopack statically includes `db/` because of `fs.existsSync` in `src/lib/validation/runner.ts`; causes EBUSY if dev server holds the DB.
- **Fix:** add `/*turbopackIgnore: true*/` to the call or scope the path to a subfolder.
- **Acceptance:** build no longer warns about `db/`; build succeeds with dev server stopped.
- **Verify:** `bun run build` and inspect log.

### P1-3 Add browser E2E (Playwright)
- **Problem:** dashboard rendering and login flow not automatically tested.
- **Dependencies:** **needs user approval** to add Playwright to devDependencies (lockfile change).
- **Fix:** add Playwright, one smoke spec (login → dashboard → run research → 401 check).
- **Acceptance:** spec passes headless.
- **Verify:** `npx playwright test`.

---

## P2 — Reliability / security / performance

### P2-1 Upgrade `prisma` to pull `effect >= 3.20`
- **Evidence:** `bun audit` high findings via `effect`.
- **Fix:** bump Prisma in a maintenance window; re-run migrations on temp DB.
- **Regression risk:** medium (schema client regeneration).
- **Acceptance:** `bun audit` high count = 0 for effect; build + migrate pass.

### P2-2 Move rate limiting to a shared store
- **Evidence:** in-memory `buckets` Map in `src/proxy.ts`.
- **Fix:** optional Redis adapter, or keep single-instance and document.
- **Acceptance:** documented decision or shared limiter working.
- Note: earlier decision was to **not** add Redis; keep as accepted risk unless multi-instance is needed.

### P2-3 Pin Python dependencies
- **Evidence:** `>=` ranges in `engine/requirements.txt`.
- **Fix:** generate a constraints/lock file for production images.
- **Acceptance:** reproducible `pip install` produces identical versions.

### P2-4 Runtime confidence run (restart recovery)
- **Fix:** script that starts the server, places a paper order, kills the server mid-flight, restarts, asserts workflow lease reconciliation.
- **Acceptance:** no lost or duplicated order.

---

## P3 — Maintainability

### P3-1 Fix lint errors (56)
- Mostly `react-hooks/set-state-in-effect` and `exhaustive-deps`.
- **Acceptance:** `eslint .` exits 0 or documented waivers.

### P3-2 Upgrade `sharp` / `eslint-config-next` for `semver`
- Build-only path; low risk.

### P3-3 Document OmniQuant provenance
- Add a note to `OMNIQUANT_INTEGRATION_AUDIT.md` and `LICENSE_AUDIT.md` stating concept re-implementation and missing upstream license.

---

## P4 — Optional
- Embedding-based news dedup (replace headline clustering).
- Sector breadth metrics from index constituents.
- Backtesting lab and strategy tournament scaffolds → real implementations.

## Sequencing
1. P0-1 (data honesty).
2. P1-1 (API gate) and P1-2 (build) in parallel.
3. P1-3 after user approval.
4. P2 items in a maintenance window.
5. P3 cleanup last.
