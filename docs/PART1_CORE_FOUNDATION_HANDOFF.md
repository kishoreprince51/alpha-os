# Alpha OS — Part 1: Core Foundation Handoff

Date: 2026-12-26 (IST). Branch: `feature/alpha-os-futuristic-frontend` / `release/github-publication`.

## 1. Capital constitution — ₹1,000 hard max per user

Status: DONE (code + tests).

Changes:
- `src/lib/capital/ledger.ts`: added `MAX_VIRTUAL_CAPITAL_INR = 1000`; `allocateCapital` rejects raw > 1000 and next > 1000 with `CAPITAL_LIMIT_EXCEEDED`; `computeState` caps assigned at 1000; `ensurePaperCapitalAccount` caps initial capital at 1000.
- `src/lib/paper-accounts.ts`: default capital 1000 (was 1,000,000); `createAccount` and `setInitialCapital` reject > 1000.
- `prisma/schema.prisma`: `RiskConfig.capital` default 1000 (was 1,000,000).
- `.env.example`: documented.

Verification: `scripts/test_capital_limit.mjs` — 7/7 PASS (isolated DB, migrated 424 statements). `bunx tsc --noEmit` PASS, lint 0 errors.

## 2. Vector database and research knowledge

Status: PARTIAL.

- Existing infra present and comprehensive: `src/lib/knowledge/{vectorstore,embeddings,retrieval,ingestion,permissions,collections}.ts`.
- Qdrant: preferred, HTTP client implemented with ensure-collection/upsert/search/delete; not installed on this host (no docker/qdrant binary). Status honestly reports UNAVAILABLE/DISABLED when not configured.
- Ollama: installed and running. Embedding model `qwen3-embedding:0.6b` (dim 1024) verified live: deterministic embeddings, cosine self=1.0, cross-topic discrimination 0.47. `.env.example` updated.
- Fallback: in-process cosine over SQLite-stored embeddings works; no fake embeddings injected.
- Health: `kisStatus()` + `/api/knowledge/status` + `/api/health` report real state.
- Blocker: Qdrant server not installed; needs owner action (docker or binary) for persistent vector storage. Until then, vector search uses SQLite fallback.

## 3. Market-data architecture

Status: PARTIAL (existing mature architecture).

- Canonical contract types, freshness classification, normalisation, provider registry, session-aware staleness, quarantine all present.
- Honest freshness labels: no adapter earns LIVE on free sources; NSE MCP = DELAYED.
- Provider health via `/api/health` marketData component and department health.
- Not independently re-verified NSE MCP connections this session (no network credentials). Existing adapters untouched.

## 4. Quantitative engine

Status: PARTIAL.

- Python engine: 616/616 tests PASS (`.venv`).
- Indicators, backtest, strategy validation, trade decision, portfolio all covered.
- QuantDinger/QLib/PyneCore/LEAN/Nautilus/Kronos: discovered in repo; integration status per existing docs. Not re-audited this session.

## 5. OmniQuant / AI research

Status: PARTIAL.

- `src/lib/omniquant-research.ts`: demo mode default (DEMO_MODE = OMNIQUANT_DEMO_MODE !== "false"); outputs tagged provider + calculation version; no Math.random; missing data reported, not defaulted.
- Demo mode never silently becomes production.
- Connection to vector DB: research uses deterministic local analysis; knowledge retrieval available via `searchKnowledge`.

## 6. Performance, security, reliability

Status: PARTIAL.

- Capital mutex + DB transactions + idempotency (duplicate reservation check) present.
- Rate limiting / structured logging / correlation IDs: existing infra, not newly verified this session.
- TypeScript + lint + build green.

## Remaining blockers / external dependencies

1. Qdrant server installation (owner action) for persistent vector storage.
2. Broker/live-data credentials (not available; live trading stays disabled).
3. NSE MCP live connection verification (network).
4. QuantDinger self-hosting requires Flask/TA-Lib (not installed).
5. Real email/Telegram delivery unverified.

## Handoff to Part 2

Part 2 may proceed for frontend/UX and remaining features. Capital hard cap, embedding verification, and engine tests are green. Do not claim Qdrant or live market data as operational until installed and verified.