# Alpha OS Frontend QA Report

Run date: 2026-12-26 (IST). Scope: Phase 1 unified shell + Trading Terminal.

## Static checks
- `bunx tsc --noEmit`: PASS (TSC_EXIT=0).
- `bun run lint`: PASS (0 errors, 6 pre-existing warnings).
- `bun run build`: PASS (BUILD_ID `Z1MeSCRmREDEDDg12SQfX`).

## Browser E2E
- Tool: Playwright Chromium headless, 1440x900 desktop + 390x844 mobile.
- Server: production build, isolated DB `db/e2e-design.db` (migrated 424 statements, seeded 43 instruments, 21500 daily bars, 6300 5m bars), owner bootstrapped.
- Result: 57 pass / 0 fail. Console errors: 3 (expected 422/423 risk + kill-switch responses). Page errors: 0. Failed requests: 8 (office SSE aborts on navigation, expected). Bad responses: 4 (422/423 expected risk rejections).
- Evidence: `reports/e2e_design/results.json` and screenshots `04b_terminal_relinace_loaded.png`, `04c_terminal_order_result.png`, `04e_terminal_intraday_preset.png`, `24b_mobile_terminal.png`, `24c_mobile_drawer.png`.

## CI (GitHub Actions)
- Run: 51924754259 on `release/github-publication` → success.
- Jobs: Browser E2E, Python engine tests, Auth/API/security, TS+build, ESLint, Dependency audit — all success.
- Remote SHA: 2a0dfc47bb6c6879f74916a542e53bc7ec48fd58 (matches local).

## Mobile
- 390px viewport: no horizontal overflow. Terminal reachable from workspace tab bar. Navigation drawer lists sub-views. PASS.

## Deep links
- `#/terminal/terminal` restores Trading Terminal after reload. PASS.
- Terminal workspace preference (symbol RELIANCE, Intraday preset) survives reload. PASS.

## Remaining (non-blocking)
- `/api/risk` and `/api/paper/orders` (engine spawn) take ~9s; E2E waits extended to accommodate.
- Reports `db/e2e-design.db*` and `reports/e2e_design/` are gitignored local artifacts.

## Not tested
- Authenticated flows beyond owner login (no multi-user).
- Live trading (disabled in code; never enabled).