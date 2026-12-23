# OmniQuant Integration Audit — Alpha OS

**Date:** 2026-12-23 · READ-ONLY AUDIT

## 1. Source repository and license
- Upstream: `https://github.com/RohithParimi/OmniQuantAI` (master, 2 commits, created 2026-09-07).
- Stack: Python 3.12+, FastAPI, LangGraph, SQLAlchemy, Pandas/NumPy/SciPy, yfinance, React/Vite frontend.
- Scope: Indian equity pre-market research platform; research-only, never places orders.
- **License: NO LICENSE FILE visible in the top-level listing** (backend/, frontend/, .env.example, .gitignore, README.md, SETUP.md, docker-compose.yml). Under default copyright, code may **not** be copied without permission.

## 2. How Alpha OS integrated it
- Strategy chosen: **concept re-implementation, not code copy.** This avoids the missing-license problem.
- Files:
  - `src/lib/omniquant-research.ts` (30,085 bytes) — news dedup, event detection, sector analysis, technical indicators, event studies, research scoring, workflow.
  - `src/app/api/omniquant/research/route.ts` — read-only API, behind the global auth gate.
- Isolation: the module imports no risk, execution or broker code. It cannot place orders.

## 3. What is genuinely reused vs adapted vs rejected

| Capability | Decision | Note |
|---|---|---|
| News deduplication | Adapted (re-implemented) | simple normalised-headline clustering, not embeddings |
| Event detection | Adapted | regex classifier for earnings/corporate/regulatory/sector/macro/price-volume |
| Sector analysis | Adapted | group means + relative performance |
| Technical indicators | Adapted (placeholder) | **synthetic in demo** — see §4 |
| Historical event studies | Adapted | lookback/forward returns around a dated bar |
| Research scoring | Adapted | deterministic weighted dimensions, explicit missing-data weight |
| LangGraph workflow | Rejected | Alpha OS already has its own orchestrator/workflow engine |
| FastAPI/SQLAlchemy stack | Rejected | duplicate of Next.js API + Prisma |
| Vite/React frontend | Rejected | duplicate of existing dashboard |
| yfinance/newsapi providers | Rejected | Alpha OS has its own labelled provider layer |

Duplicate engines avoided: no second workflow engine, no second DB, no second frontend. This is the correct integration shape.

## 4. Critical defect: synthetic, non-deterministic research values
- `src/lib/omniquant-research.ts` contains **16 `Math.random()` calls** in `computeTechnicalIndicators` (both demo and the "production" fallback branch).
- Consequence:
  - RSI, MACD, EMA, ATR, Bollinger, Stochastic and OBV are **fabricated**, not computed from bars.
  - The research score therefore changes on every call for identical input. It is **not reproducible**.
  - This violates the platform rule "deterministic code computes numbers; never present synthetic as real."
- It is labelled `provider: demo` and `data_source: demo-indicators`, so it is not silently presented as live. But a demo-tagged wrong number is still a wrong number and must not feed a decision.

## 5. Data-honesty and provenance
- Outputs carry `provider`, `workflow_timestamp`, `workflow_notes`, `limitations`. Good provenance scaffolding.
- Provenance is honest about being demo, but the values themselves are random. Provenance without correct computation is not evidence.

## 6. Failure isolation and rollback
- Fully isolated module; deleting the two files reverts the feature with no side effects.
- No DB migration, no schema change. Rollback is trivial.
- API is protected by `src/proxy.ts` auth gate (prefix `/api/`).

## 7. Reproducibility
- **FAIL.** Same input yields different scores because of unseeded RNG.

## 8. Independent subsystem health
- Compiles (`tsc` includes it; build succeeded in prior run).
- Runtime behaviour of the endpoint: NOT TESTED this session (server not running).

## 9. Verdict
**INTEGRATED BUT NOT PRODUCTION-VALID: PARTIAL.**
- Correct architecture (isolated research subsystem, no duplicate engines). PASS.
- License handled correctly by re-implementation. PASS.
- Research computation: **FAIL** (synthetic, non-reproducible).

Required to reach PASS: replace `computeTechnicalIndicators` with a call to the deterministic Python indicator engine (`engine/alpha/indicators.py` via `runEngine("indicators.snapshot", ...)`), remove all `Math.random`, and add a seeded, reproducible test. Only then may the research score be shown as evidence.
