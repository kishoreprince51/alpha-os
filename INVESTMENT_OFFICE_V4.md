# INVESTMENT OFFICE v4
### Project Alpha OS — owner finance, employee assignments, day-end reporting and the CEO knowledge base

**Implemented:** 2026-11-13 · **Status:** production-integrated, all tests green (32 unit + 25 E2E + 64 regression = 121 checks) · **Approach:** additive wiring of the four committed core libraries into the running office — no existing feature removed or altered

---

## 1. What was built

The previous delivery committed four core libraries (`finance.ts`, `office/assignments.ts`, `office/reports.ts`, `office/knowledge.ts`) plus five database models. This delivery **wires them into the live system end-to-end**:

1. **Owner Financials** — the single source of truth for the owner's REAL capital and investment preferences. Every field stays null until the owner provides it; the CEO asks at most once per working day (never nags); every change is logged, audited, knowledge-indexed (owner-private) and synced into the budget gate; `allocatedCapital` recomputes from the paper book after every fill so `availableCapital` can never drift.
2. **Employee Assignment Board** — every working day the CEO plans each employee's work from the owner's watchlist (13 assignments/day across research, quant, strategy, risk and data desks). An assignment reaches **COMPLETED only when a real execution record matches its symbol and day** (committee session, scan run, Kronos forecast, data-quality report, portfolio snapshot or news item) — findings are copied from that record's actual output with its data sources. Everything else stays honestly PENDING.
3. **Day-End Reporting chain** — every working day: employee reports (only for employees with recorded activity) → department reports (only where at least one employee reported) → one CEO consolidated owner report (LLM narrative with deterministic fallback) that explicitly names departments that did **not** submit. Reports are indexed into the CEO memory.
4. **CEO Knowledge Base (retrieval layer)** — a genuine zero-budget RAG over SQLite: documents (owner↔CEO conversations, noticeboard, meeting transcripts, recommendations, manager mail, day-end reports, finance records) are chunked with stable identities and indexed into an **FTS5 virtual table** (BM25, porter+unicode61). Retrieval is hybrid (BM25 + recency + per-type weight), permission-aware (owner-private chunks never leak to office-wide consumers), idempotent (content-hash skip) and explainable. The CEO chat now answers **grounded in the company's own memory** — "what did we decide about X" works across weeks.
5. **Two durable scheduler workflows** — `MORNING_ASSIGNMENTS` (pre-market after the briefing, or boot catch-up; includes the capital check-in) and `DAY_END_REPORTS` (17:00 IST weekdays). Both idempotent per IST day; a restart can never duplicate a cycle.

### Honesty guarantees (enforced in code, verified by tests)

| Guarantee | Enforcement |
|---|---|
| A financial value is never assumed | `OwnerFinancialProfile` fields nullable until the owner provides them; `updateFinanceProfile` validates bounds and rejects bad values (t3/t4) |
| The owner is never nagged | `lastAskedDayKey` guard — one capital question per IST day, and a same-day confirmation counts (t6/t7) |
| Available capital is truthful | `syncAllocatedCapital()` recomputes from the paper book inside every snapshot path (t8/t32) |
| Activity is never fabricated | assignments complete only from matching execution records (t12/t14–t16); employee reports exist only for employees with real activity (t17) |
| Missing reports are named, not invented | departments without activity appear as "Not submitted" in the CEO report (t18) |
| Owner-private memory stays private | FTS retrieval filters visibility; OWNER-only chunks (conversations, finance) never return to OFFICE consumers (t27, E2E D3) |
| Paper ≠ real money | allocated capital labelled SIMULATED; paper balances reported separately everywhere |

## 2. Pipeline

```
OWNER (web / Telegram "capital <amount>" / "confirmed")
   │  totalCapital, horizon, risk tolerance, style, limits
   ▼
OwnerFinancialProfile ──sync──▶ BudgetConfig (all budget gates plan the real number)
   │  change log + audit + OWNER-private knowledge chunk
   ▼
MORNING_ASSIGNMENTS workflow (pre-market / boot catch-up)
   │  watchlist → EmployeeAssignment rows (13/day; idempotent)
   ▼
REAL EXECUTION RECORDS ──match by symbol+day──▶ COMPLETED (findings + sources copied)
   committee sessions (orchestrator hook) · scans · Kronos forecasts · news
   market-data quality reports · portfolio snapshots (syncMarketWideExecutions)
   ▼
DAY_END_REPORTS workflow (17:00 IST weekdays)
   employee reports → department reports → CEO consolidated (LLM|DETERMINISTIC label)
   → knowledge index → Telegram summary → Reports screen
   ▲
CEO MEMORY (KnowledgeChunk + knowledge_fts FTS5/BM25)
   indexed on write: chats · noticeboard · meetings · recommendations ·
   manager mail · reports · finance; retrieved into every CEO answer
```

## 3. API documentation (4 new endpoints, `{ ok, data }` envelope, `runtime=nodejs`)

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/office/finance` | GET | Profile (null-until-set), capital change history (30), policy note |
| `/api/office/finance` | POST | `{action:"update", ...fields, confirmCapital?}` · `{action:"confirm", amount?}` · `{action:"checkin_preview"}` · `{action:"ask_now"}` |
| `/api/office/assignments` | GET | `?day=` board: per-assignment status, findings, sources, freshest validated quote; summary counts; honesty note |
| `/api/office/assignments` | POST | `{action:"run", day?}` — create the morning plan now (idempotent) |
| `/api/office/reports` | GET | `?day=&kind=` submission status per department + report list; `?id=` one full report (404 when missing — never fabricated) |
| `/api/office/reports` | POST | `{action:"generate", day?}` — run the reporting chain now (idempotent upsert) |
| `/api/office/knowledge` | GET | Chunk stats by type, FTS row sync state, explanation |
| `/api/office/knowledge` | POST | `{action:"search", q, visibility?}` hybrid retrieval with citations · `{action:"backfill"}` idempotent historical indexing |

**Telegram commands (owner):** `capital <amount>` (set + confirm) · `set my capital to <amount>` · `confirmed` — each replies with the recorded figure, the SIMULATED allocation and the budget-gate sync note.

**CEO chat:** every question now retrieves the top-6 memory chunks (hybrid BM25 + recency, OWNER visibility) into the grounded context with citations, and each Q+A exchange is indexed back into memory.

## 4. Frontend — three screens (Department HQ directory → Executive Management group)

| Screen | View key | Shows |
|---|---|---|
| A. Owner Financials | `inv-finance` | Capital KPIs (total / allocated / available / confirmation age), profile form (save & confirm), capital change history |
| B. Assignment Board | `inv-assignments` | Day picker, run-plan button, per-department assignment cards with status badges and expandable findings + sources + quote |
| C. Day-End Reports | `inv-reports` | Submission status per department (submitted / not submitted), kind filters, generate-now, report reader modal, CEO memory stats |

Screenshots (DOM-verified with live data): `download/investment-office-v4/screens/01–04.png`.

## 5. Scheduled workflows (durable, idempotent)

| Workflow | Cadence | Steps |
|---|---|---|
| `MORNING_ASSIGNMENTS` | PRE_MARKET after the briefing (08:00–09:15 IST weekdays) + boot catch-up | ASSIGN (CEO plans the day from the watchlist; noticeboard announcement) → CHECKIN (capital question to noticeboard + Telegram when missing/stale, once per day) |
| `DAY_END_REPORTS` | ≥17:00 IST weekdays (POST_MARKET after the EOD review settles) + manual | GENERATE (market-wide execution sync → employee → department → CEO reports → knowledge index → Telegram summary) |

Both use `runSchedulerWorkflow` with idempotency keys (`assignments:<day>`, `day-end:<day>`); FAILED runs are requeued with bounded attempts and dead-letter honestly.

## 6. Bugs found and fixed during integration

1. **BM25 lexical score was constant** — `max(0, rank)` clamped every negative bm25 value to 0, so retrieval ranked purely by recency/type. Fixed to `t/(1+t)` with `t = max(0, -rank)` (lower-is-better → higher-is-better band). Regression-tested in t26.
2. **ReportRecord upsert never matched null key parts** — SQLite treats NULLs as distinct, so CEO_DAY_END/DEPARTMENT rows duplicated on every re-run. Fixed by storing empty strings in the nullable unique-key parts (the same pattern `EmployeeAssignment` already used for `symbol:"ALL"`). Regression-tested in t19/E2E C4.
3. **SQLite hardening aborted early** — `PRAGMA journal_mode/busy_timeout` return result rows, which `$executeRawUnsafe` rejects; the failure skipped the FTS bootstrap. Fixed with `$queryRawUnsafe`.
4. **Watchlist fallback queried a non-existent segment** (`NSE_CASH` vs the actual `EQ`), so a DB without the watchlist Setting would produce an empty plan. Fixed.
5. **Latent type errors in the committed libs** (OfficeTask/ManagerMessage field names, bus event shapes, a wrong import path) — all fixed; `tsc --noEmit` clean.
6. **`server-only` unresolvable in bun scripts** — installed the stub package so migration/test scripts can import the office libraries (`bun --conditions react-server`).

Also restored the working dataset after the earlier DB reset: full seed chain (43 instruments, 21.5k MOCK-labelled bars) + office/alpha3/market-data/v4 migrations.

## 7. Testing & QA (all green — full log: `download/investment-office-v4/QA_TEST_LOG.txt`)

| Suite | Command | Result |
|---|---|---|
| Unit/integration (isolated test DB, LLM=none, deterministic paths) | `bun run test:office-v4` | **32/32** |
| E2E against the running server | `bun run test:office-v4:e2e` | **25/25** |
| Full-application regression | `bun run scripts/api_test.mjs` | **64/64** |

Coverage: never-assumed finance fields and bounds; change log + budget-gate sync; anti-nagging check-in; allocation clamp + paper-book recomputation; OWNER-private knowledge chunks; assignment plan structure and idempotency; symbol-matched completion; market-wide completion from each real record type; honest PENDING; day-end chain structure, idempotent upsert, missing-department naming; report body contents; chunking, hash-skip idempotency, replace-on-change, BM25 ranking, permission filtering, deletion, backfill idempotency, FTS sync; HTTP surface incl. 400/404 honesty paths; CEO chat grounding regression. (Two transient infra flakes during QA — a webpack recompile mid-request and one ECONNRESET — both re-run green; noted in the log.)

**Live verification (2026-11-13):** a real CEO-triggered committee session on RELIANCE completed Arjun's STOCK_ANALYSIS assignment with the session's actual decision and sources; Priya's NEWS_MONITORING completed from the day's real news items; the CEO consolidated day-end report was generated with a live LLM narrative; the CEO chat answered a capital question from the memory layer.

### Known limitations (honest)

1. The morning plan uses a fixed role→task-kind structure with round-robin watchlist symbols; priorities are all NORMAL for now.
2. Market-wide assignments complete from execution records **recorded the same IST day** — a quality report landing after the 17:00 chain completes the assignment but does not auto-regenerate the CEO report (manual "Generate now" reflects it).
3. The knowledge base is lexical (BM25) — no embeddings, by zero-budget policy; retrieval quality is good for keyword-ish questions and weaker for pure paraphrase.
4. Day-end reports run on IST weekdays regardless of trading holidays (a holiday produces an honest near-empty report naming every department as not submitted).
5. `DEPARTMENT_VIEWS` gained the three rooms under Executive Management; the isometric office scene itself was not redrawn.

## 8. Installation

```bash
bunx prisma db push --accept-data-loss     # additive schema (5 models + 4 scheduler columns)
bun run scripts/seed.ts                     # fresh installs only
bun run scripts/migrate_office.ts && bun run scripts/migrate_alpha3.ts && bun run scripts/migrate_market_data.ts
bun run migrate:v4                          # singletons + CEO knowledge backfill (idempotent)
bun run dev
```

Windows: unchanged procedure (WINDOWS_SETUP.md). No new services; reuses Prisma/SQLite + the office scheduler.

## 9. File map

```
src/lib/finance.ts                    owner capital profile, check-in, allocation sync
src/lib/office/knowledge.ts           chunking, FTS5 index, hybrid retrieval, backfill
src/lib/office/assignments.ts         morning plan, execution sync (symbol + market-wide), board
src/lib/office/reports.ts             day-end chain (employee → dept → CEO), status/list/get
src/lib/workflow/kinds.ts             MORNING_ASSIGNMENTS + DAY_END_REPORTS workflow kinds
src/lib/office/scheduler.ts           pre-market assignments + 17:00 IST day-end cycles
src/lib/office/ceo.ts                 CEO chat: memory retrieval + exchange indexing
src/lib/office/tg-inbound.ts          capital <amount> / confirmed Telegram commands
src/lib/paper.ts                      allocation sync inside the snapshot path
src/lib/orchestrator.ts               committee → assignment completion + transcript/rec indexing
src/lib/office/store.ts               noticeboard → knowledge indexing
src/lib/approvals.ts                  manager mail → knowledge indexing
src/app/api/office/{finance,assignments,reports,knowledge}/route.ts
src/components/alpha/investment-office.tsx      the 3 screens
src/components/office/departments.tsx           room wiring (inv-* views)
src/lib/office/roster.ts              DEPARTMENT_VIEWS registry (+3 rooms)
prisma/schema.prisma                  OwnerFinancialProfile CapitalChangeLog EmployeeAssignment
                                      ReportRecord KnowledgeChunk (+SchedulerState columns)
scripts/migrate_v4.ts test_office_v4.mjs test_office_v4_e2e.mjs
```
