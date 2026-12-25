# Alpha OS Frontend Regression Report

Run date: 2026-12-24 (IST)

## Change boundary

This pass modifies the Workstation shell, the existing Market Lab component,
and shared CSS tokens. It does not modify backend routes, Prisma schema,
authentication/session implementation, trading/risk calculations, paper-order
processing, or workflow execution.

The following existing shared-worktree changes were preserved and not edited:
auth recovery files, `src/proxy.ts`, package/lock changes, Prisma schema, and
modified audit documents. Re-check `git status` before continuing work.

## Regression results

| Area | Result | Evidence |
|---|---|---|
| Authentication and authorization | Not changed; unverified in runtime | No auth route or session code changed; project-wide TypeScript check currently fails in pre-existing shared recovery code |
| Office shell and SSE/polling | Not changed; unverified in browser | `OfficeApp` source was audited; no state-stream code edited |
| Existing workstation view dispatch | Preserved; unverified in browser | Existing dispatch table remains and navigation callbacks continue to set the existing view key |
| Market Lab market data | Extended via existing symbol selection path; unverified in browser | Instrument chosen from `/api/instruments`; existing `openSymbol()` fetch uses `/api/market-lab/symbol` |
| Paper trading and risk | Not changed; unverified in runtime | No paper, trade, risk, or order component/backend code edited |
| Capital, committee, workflows and reports | Not changed; unverified in runtime | No associated component/backend logic edited |
| Theme and visual tokens | Primary accent changed; requires visual review | Existing token variables are reused; semantic gain/loss/warning styles remain separate |
| TypeScript and targeted lint | Passed with warnings | `bunx tsc --noEmit` passed on rerun; targeted ESLint has zero errors and two existing Market Lab warnings |
| Production build | Failed / undiagnosed | Two `bun run build` attempts exited 1 during optimized build without a compiler diagnostic; Node v26.14.0 printed a `module.register()` deprecation warning. A webpack retry was interrupted |

## Follow-up gate

Before calling the complete redesign regression-safe, resolve or separately
verify the existing auth-recovery type errors, run targeted lint and production
build, then use an authenticated browser to exercise the shell and workflows
at desktop/tablet/mobile sizes. Continue the page coverage table with
pass/fail evidence for every implemented module.
