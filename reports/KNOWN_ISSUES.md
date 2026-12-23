# Known Issues

**Date:** 2026-12-22

1. **Market data DEGRADED** — free providers unreachable. App reports honestly; no fabricated data. External.
2. **LLM NOT_CONFIGURED** — no API keys; degraded mode. Optional.
3. **Telegram NOT_CONFIGURED** — no bot token. Optional.
4. **Shared in-memory rate limiter** — single instance only. Accepted risk.
5. **Build traces db/ files** — fs.existsSync in validation/runner.ts; EBUSY if dev server holds db lock. Workaround: stop dev server before build.
6. **Lint errors** — 56 errors, mostly react-hooks style (set-state-in-effect, exhaustive-deps). Build passes.
7. **Playwright not installed** — no browser E2E suite. Requires lockfile change.
8. **setuptools vulnerabilities** — build tool only; upgrade available.
9. **Transitive npm vulns** — prisma/sharp/eslint-config-next; upgrade pending.
10. **No broker sandbox credentials** — live brokers disabled by design.