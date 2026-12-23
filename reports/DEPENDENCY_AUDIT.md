# Dependency Audit — Alpha OS

**Date:** 2026-12-23 · READ-ONLY AUDIT (no package upgraded)

## 1. Toolchain
- Bun 1.4.4, Node v26.14.0 (session), Next.js 16.5.0, React 19, Prisma 6.11, TypeScript 5.
- Python 3.11.9 in `.venv/Scripts/python.exe`.

## 2. Direct dependencies (`package.json`)
Runtime: `@prisma/client`, Radix UI (dialog/label/scroll-area/slot/switch/tabs/toast), `class-variance-authority`, `clsx`, `docx`, `framer-motion`, `lightweight-charts@5.0.8`, `lucide-react`, `motion`, `next@16.5.0`, `prisma`, `react@19`, `react-dom@19`, `server-only`, `sharp`, `tailwind-merge`, `tailwindcss-animate`, `z-ai-web-dev-sdk`, `zod@4`.
Dev: `@tailwindcss/postcss`, `@types/react*`, `bun-types`, `eslint@9`, `eslint-config-next`, `tailwindcss@4`, `tw-animate-css`, `typescript@5`.

Python (`engine/requirements.txt`): `numpy>=1.26`, `pandas>=2.1`, `scikit-learn>=1.4`, `xgboost>=2.0`, `scipy>=1.12`, `pytest>=8.0`, `fastapi>=0.110`, `uvicorn>=0.29`.

## 3. Vulnerability scan (`bun audit`, run this session)

```
5 vulnerabilities (3 high, 2 moderate)
effect@3.18.4  (via prisma > @prisma/config)
  high: AsyncLocalStorage context loss under concurrency (<3.20.0)
  high: ReDoS in Schema.TemplateLiteral (<=3.22.0)
semver@7.8.6, 6.3.1, 7.7.3 (via sharp, eslint-config-next)
  moderate: ReDoS in range parsing
```

All are **transitive**. None is reachable from the app's own request path in a way that is proven exploitable here. `effect` sits under Prisma's config loader (build/config time), `semver` under `sharp` build and ESLint tooling.

Prior `pip-audit`: 9 vulns in `setuptools` — build tool only, not runtime.

## 4. Lockfile and reproducibility
- `bun.lock` committed (211,986 bytes).
- `Dockerfile` uses `bun install --frozen-lockfile`; build fails if lockfile drifts.
- Python deps are range-pinned (`>=`), not hash-pinned. **Reproducibility gap:** Python builds can drift. Recommend constraints file or hashes for production.

## 5. License
- Project code: proprietary/private (`"private": true`).
- Third-party licenses not re-scanned this session; prior audit `reports/EXTERNAL_DEPENDENCY_LICENSE_AUDIT.md` exists. No GPL-style copyleft flag raised there.

## 6. Version conflicts / unnecessary packages
- No duplicate-major conflicts detected.
- `docx` and `motion` are heavy; confirm both are used before pruning (not verified here).
- `z-ai-web-dev-sdk` is server-only LLM SDK; acceptable given LLM is optional.

## 7. Recommendations (do not auto-apply)
| Priority | Action | Risk |
|---|---|---|
| P2 | Bump `prisma` (pulls `effect` >=3.20) | low; test migration |
| P3 | Bump `sharp`/`eslint-config-next` for `semver` | low; build-only |
| P3 | Pin Python deps with constraints | reproducibility gain |
| P3 | Run `pip-audit --fix` on setuptools in build image | build tool only |

## 8. Verdict
Dependency health: **PASS WITH LIMITATIONS**. No critical direct vulnerability. Fix transitive `effect` (high) in the next maintenance window. Python ranges should be pinned for reproducible releases.
