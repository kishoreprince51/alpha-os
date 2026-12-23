# Runtime Verification Report (Lifecycle Audit) — Alpha OS

**Date:** 2026-12-23 · READ-ONLY AUDIT
**Note:** An existing `reports/RUNTIME_VERIFICATION_REPORT.md` is kept intact; this file is the lifecycle-audit version.

## 1. What was checked this session

| Check | Command | Result | Classification |
|---|---|---|---|
| Backend reachable :3000 | `curl -m3 http://127.0.0.1:3000/api/health` | `000` (no listener) | NOT STARTED |
| Backend reachable :3100 | `curl -m3 http://127.0.0.1:3100/api/health` | `000` (no listener) | NOT STARTED |
| DB files present | `ls db/*.db` | `custom.db` (9.9 MB), `remediation.db` (9.5 MB), test DBs | PRESENT |
| Engine mode | `.env` | `cli` | CONFIGURED |

**Do not treat process launch as a health check.** No process was running, so no health claim is made for this session.

## 2. Prior verified runtime (carried evidence, not re-run)
From earlier sessions in this project:
- Dev server health: **7/12 operational** — database, prisma, auth, fts, knowledge, scheduler, engine UP; marketData DEGRADED (external); llm/ceo/telegram NOT_CONFIGURED (optional, no keys).
- Auth flow: unauthenticated `GET /api/paper/orders` → 401; login → 200; authenticated → 200.
- Paper order lifecycle: ADANIENT BUY 1 → FILLED ₹2381.81, charges ₹0.99, 18 risk checks; TCS BUY 2 → RISK_BLOCKED (concentration cap).
- Health URL used: `http://127.0.0.1:3100/api/health` on the remediation DB.

These are historical results. They are evidence of past behaviour, not proof of current state.

## 3. How to verify now (operator steps)
```bash
# 1. typecheck + build
node node_modules/typescript/bin/tsc --noEmit
bun run build

# 2. migrate on a temp DB and start
DATABASE_URL="file:../db/remediation.db" ENGINE_PYTHON=".venv/Scripts/python.exe" \
ENGINE_MODE="cli" LLM_PROVIDER="none" \
node node_modules/next/dist/bin/next dev --webpack -p 3100

# 3. probe
curl -s http://127.0.0.1:3100/api/health
```
Stop the dev server before `bun run build` to avoid EBUSY on `db/`.

## 4. Expected component states
- Operational: database, prisma, auth, fts, knowledge, scheduler, engine.
- Degraded: marketData (external network).
- Not configured (optional): llm, ceo(chat), telegram.
- OmniQuant research endpoint: `GET/POST /api/omniquant/research` — protected by the global auth gate; returns demo-tagged synthetic output.

## 5. Shutdown / restart
- Not tested this session.
- Risk: in-flight paper orders and workflow leases must be reconciled at boot. The schema has `Workflow.leaseExpiresAt` and a boot reconciler (`workflows` model + `src/lib/workflow/engine.ts`). This behaviour is not re-verified here.

## 6. Result
**Runtime: NOT TESTED this session (no server running).** Prior evidence says healthy for paper trading with known external degradations. Re-run section 3 to confirm.
