# Frontend Build Report

**Date:** 2026-12-22

## Status

- **Package manager:** Bun (supported; `bun.lock` committed; `node_modules` present).
- **Lint:** 61 problems (56 errors, 5 warnings) — mostly style (`react-hooks/set-state-in-effect`, `react-hooks/exhaustive-deps`). Build does not require lint to pass.
- **TypeScript:** `bunx tsc --noEmit` → exit 0.
- **Production build:** `bun run build` → exit 0 (5.4 min compile + asset copy).
- **Asset copy:** scripts/copy-standalone-assets.mjs ran with fs.cpSync (exit 0) when dev server not running. EBUSY when dev server holds db lock.
- **Issue:** `fs.existsSync` in src/lib/validation/runner.ts causes Turbopack to trace `db/` into standalone output (EBUSY workaround). Fix: stop dev server before build.

## Commands

- `bun install` → dependencies installed.
- `bunx tsc --noEmit` → exit 0.
- `bun run build` → exit 0.