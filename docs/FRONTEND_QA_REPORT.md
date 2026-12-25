# Alpha OS Frontend QA Report

Run date: 2026-12-24 (IST; development-server/browser check at 15:50 IST)  
Scope: Workstation sidebar collapse, command palette, instrument-to-Market-Lab
handoff, and global primary accent tokens.

## Development server/browser check

- Started the existing `bun run dev` script. Next.js reported ready at
  `http://localhost:3000`; the server remains running.
- `GET /login` returned HTTP 200 with the anonymous auth marker.
- Opened `/login` in the browser and visually checked the rendered owner
  sign-in layout at the default desktop viewport. The layout and controls
  rendered; mobile sizing and interactions were not tested.
- Protected application pages could not be exercised because the current local
  SQLite database does not contain `Owner.recoveryEmail`, which the current
  generated Prisma client/schema expects. The sign-in API therefore returns
  HTTP 500 before authentication can be completed. No database migration was
  run and no password was submitted as part of this check.
- Startup logs also report that the optional Z.ai provider is unconfigured;
  this does not prevent the public login page from rendering.

## Passed

- Repository status and diff whitespace check (`git diff --check`) completed;
  no whitespace errors were reported.
- `bunx tsc --noEmit` passed on rerun against the then-current working tree.
- Targeted ESLint on `src/components/alpha/alpha-app.tsx` and
  `src/components/market-lab/market-lab.tsx` passed with zero errors and two
  existing warnings in Market Lab (internal `window.location.href` navigation
  and component-local external font loading).
- Static source inspection confirmed the instrument palette uses the existing
  `/api/instruments?q=...` route and opens the existing Market Lab symbol
  component, which reads `/api/market-lab/symbol`.
- Existing API mappings, order/risk code, authentication handlers, and package
  manifests were not changed by this task.

## Transient initial check

The first `bunx tsc --noEmit` invocation found two `ReserveResult.reason`
errors in the shared, uncommitted `src/lib/auth/recovery-service.ts`. A later
full rerun passed after the shared working tree changed; no recovery-service
file was edited by this task.

## Blocked / pending

- `bun run build` failed on two consecutive attempts while Next.js was
  "Creating an optimized production build". Both attempts exited with code 1
  without a compiler diagnostic; the only emitted runtime message was Node
  v26.14.0's `[DEP0205] module.register()` deprecation warning. The build
  result is therefore **failed / undiagnosed**, not a verified frontend error.
- A webpack build retry was attempted but interrupted before a result was
  returned.
- No authenticated browser session was used; visual layout, focus trapping,
  command palette interaction, instrument search rendering, and responsive
  breakpoints were not verified in an authenticated browser.

## Untested

- Navigation through all 52 Workstation views and seven Office tabs.
- Mobile drawer, collapsed sidebar persistence across reloads, reduced motion,
  empty/error/loading states, and market-data source/freshness labels.
- Auth setup/sign-in, password change, email/Telegram OTP recovery, session
  expiry/revocation, and authorization integration.
- Dashboard/trading/risk/paper/backtest/agent/workflow regression flows.
- UI and API integration tests against an authenticated runtime.

No visual or runtime success is claimed beyond the checks listed above.
