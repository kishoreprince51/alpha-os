# Browser E2E Evidence — Vector RAG

Date: 2026-12-26. Environment: Linux (Ubuntu 24.04 container), production build (`bun run build`, `bun run start`), fresh database `db/test-e2e-rag.db` (435 migration statements), owner bootstrapped through `/api/auth/setup`, Chromium 161.0.8219.4 (Playwright `chromium-1260`).

Artifacts (committed): `reports/e2e_rag/results.json`, `reports/e2e_rag/results_restart.json`, screenshots `01_health.png`, `02_upload.png`, `03_search.png`, `04_source_preview.png`, `05_ceo_chat.png`, `06_restart_search.png`.

## Result

| Run | Script | Passed | Failed |
|---|---|---|---|
| Main journeys | `scripts/e2e_vector_rag.py` | **26** | **0** |
| Restart persistence | `scripts/e2e_vector_rag_restart.py` | **4** | **0** |

Page errors: 0. Console errors: 2 (see "Known console noise").

## Main journeys (26 assertions)

1. **Login** — owner signs in through `/login` (`#identifier`, `#password`) and reaches the shell.
2. **Knowledge Center** — opens via AI Office workspace tab → `aside nav button[data-view="knowledge"]`; title "Knowledge Center · Vector RAG", health dashboard renders.
3. **Vector health UI** — Vector Health tab shows backend `SQLITE`, overall `ONLINE`, embedding `local / local-hash-v1` (poll until loaded).
4. **Health API** — `/api/knowledge/health` → 200, `ok: true`, `backend: "sqlite"`, `state: "ONLINE"`.
5. **Upload via UI** — Markdown policy file `drawdown-guard-policy.md` uploaded with collection `RISK_PORTFOLIO`, department `RISK_MGMT`, access scope `OFFICE`.
6. **Extraction** — result shows `format markdown · pages 1`.
7. **Indexing result** — result shows `chunks 1 · vectors 1 · keywords 1`.
8. **Persisted document** — `/api/knowledge/documents` returns `indexStatus=INDEXED`, `keywordIndexed=True`, `embeddingModel=local-hash-v1`, `embeddingDim=384`.
9. **Provenance** — chunk `pageNo=1`, 64-char content hash; `sourceFile=drawdown-guard-policy.md`, `department=RISK_MGMT`, `accessScope=OFFICE`.
10. **Different-wording search** — UI query `"How should the desk act after big losses?"` (source says "When daily losses exceed one percent of capital…") returns the document in hybrid mode.
11. **Hybrid meta** — UI shows `semantic: true · keyword: true`.
12. **Citation** — card shows `Drawdown Guard Policy (RISK_PORTFOLIO) v1.0.0 p.1 chunk#0 [UNVERIFIED] — drawdown-guard-policy.md`.
13. **Open source** — clicking "Open source" switches to Documents and opens `Source preview: Drawdown Guard Policy`.
14. **Preview provenance** — preview shows `chunk#0 · page 1 · hash <12 hex>` and full chunk text.
15. **CEO Agent** — `POST /api/ceo/chat` returns HTTP 200 (`mode=FALLBACK`, `LLM_PROVIDER=none`); answer includes `Relevant indexed document: Drawdown Guard Policy (RISK_PORTFOLIO) v1.0.0 p.1 chunk#0`.
16. **CEO audit** — `/api/knowledge/retrieval-activity` contains a CEO log row for the question with citations recorded (logs=2 in run).
17. **Collection ACL** — `POST /api/knowledge/agent` as `INDICATOR_AGENT` returns 0 results for the policy query.
18. **Owner-only document** — `POST /api/knowledge/ingest` creates `owner-secret-e2e-note` in `STRATEGY_RESEARCH` with `accessScope=OWNER` → `status=STORED`.
19. **Owner scope isolation** — `TRADING_AGENT` retrieval returns only the OFFICE-scope policy; the OWNER-scope note is denied (`deniedByPermission=1`), and no title leak occurs.
20. **Owner read** — owner keyword search returns the OWNER-scope note.
21. **Unauthenticated access** — request to `/api/knowledge/health` without a session cookie returns 401.

(Several assertions are grouped per step, giving 26 recorded checks in `results.json`.)

## Restart persistence (4 assertions)

Between runs, the server process was killed (port 3000 verified closed: HTTP `000`) and restarted with the same database.

1. `GET /api/knowledge/health` → `state=ONLINE`, `backend=sqlite`, `vectors=2`.
2. Fresh browser session login → hybrid search returns `Drawdown Guard Policy`.
3. Citation and provenance intact: `p.1 chunk#0`, `sourceFile=drawdown-guard-policy.md`, page 1.
4. UI flow (Knowledge Center → Search → same query) renders the persisted document.

## Bugs found by the browser run and fixed

| Bug | Fix |
|---|---|
| `viewDocument()` read `res.data.document`, but the shared `api()` helper already unwraps `data`; clicking "Open source" set the detail to null | `res?.document ?? res?.data?.document`; also switches to Documents tab |
| Same unwrapping bug in backup list, backup/restore messages, books, communication, trading and upload job loaders, permissions list, retry message | Read unwrapped fields (`res?.backups`, `res?.rows`, etc.) |
| `POST /api/knowledge/ingest` ignored `department`, `accessScope`, `ownerKey`, `sourceFile`, `mimeType`, so owner-only documents were stored as OFFICE | Route forwards these fields to `ingestDocument` / `ingestBatch` |
| E2E selector `button:has-text("Search")` matched the header command-palette button instead of the Knowledge Center tab | Use exact role name `Search` |

## Known console noise

Two browser console 500 entries come from the pre-existing background book-catalog seeding (`prisma.knowledgeBook.create()` unique constraint on `title, author`) logged at app startup. They are not requests from the Knowledge Center flow. No page errors occurred.

## Reproduction

CI (`.github/workflows/ci.yml`, job `browser-e2e`): installs Chromium with `--with-deps`, runs `scripts/e2e_browser.py`, `scripts/e2e_vector_rag.py`, restarts `bun run start`, then runs `scripts/e2e_vector_rag_restart.py`.

Local sandbox without root (this run): Chromium shared libraries were extracted from Ubuntu 24.04 `.deb` packages into `/tmp/chlibs` and Fontconfig into `/tmp/fonts-local.conf`; no system packages were installed. The scripts accept:

```bash
E2E_CHROMIUM_EXECUTABLE=<path>/chrome
LD_LIBRARY_PATH=/tmp/chlibs/usr/lib/x86_64-linux-gnu:/tmp/chlibs/lib/x86_64-linux-gnu
FONTCONFIG_FILE=/tmp/fonts-local.conf
XDG_CACHE_HOME=/tmp/fccache
PLAYWRIGHT_BROWSERS_PATH=<playwright browsers dir>
python3 scripts/e2e_vector_rag.py
```

Without `E2E_CHROMIUM_EXECUTABLE`, the scripts use Playwright's default Chromium (as in CI).
