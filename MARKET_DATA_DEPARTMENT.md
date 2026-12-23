# MARKET DATA ENGINEERING DEPARTMENT
### Project Alpha OS — the 8-specialist department that collects, validates, normalises, stores and distributes Indian market data

**Implemented:** 2026-11-12 · **Status:** production-integrated, all tests green (82 unit + 29 E2E + 64 regression = 175 checks) · **Policy:** zero-budget / free sources / no mandatory broker account

---

## 1. What was built

A complete Market Data Engineering department inside the existing Project Alpha application — a manager (**Harish, DATA_ENG_MANAGER**) plus **eight specialist agents**, a central processing pipeline, ten provider adapters, eleven API endpoints, eight frontend screens, durable scheduled workflows, CEO integration and an owner-approval gate for paid providers.

Every working feature of the existing application is preserved (regression suite: 64/64 green). All additions are additive: 8 new database tables, 6 new roster agents, 11 new API routes, one new NAV group.

### Acceptance criteria → where to verify

| # | Criterion | Status | Verification |
|---|---|---|---|
| 1 | Department appears in the existing office | ✓ | Isometric office annex + Department HQ directory (8 "MDE" rooms) + `MARKET DATA ENG` NAV group |
| 2 | Manager + all 8 specialists represented | ✓ | Roster (`src/lib/office/roster.ts`), Agent Directory, Overview screen (9 agents) |
| 3 | Agents have real task/execution states | ✓ | States derive from `OfficeTask` rows created by real workflows (`/api/market-data/activity`) |
| 4 | ≥1 legitimate free historical source integrated + tested | ✓ | TejHQ — live-verified, 42 real EOD bars stored in production DB during verification |
| 5 | Public-data adapters work where endpoints are available | ✓ | NSE MCP-CM (15 tools, live quotes), NSE MCP-BH (21 tools), TejHQ, Yahoo — all live-verified 2026-11-12 |
| 6 | Every record preserves source + timestamps | ✓ | `MarketQuote`/`PriceBar` carry sourceId, exchangeTs, receivedTs, provenance digest |
| 7 | Delayed data never labelled live | ✓ | Freshness engine cannot emit LIVE for any free source (unit tests t26/t24; E2E check C2) |
| 8 | Invalid/stale records blocked or quarantined | ✓ | Critical validation failures → `MarketDataQuarantine`, never the trusted stream (tests t59/t34) |
| 9 | Departments consume via documented interfaces | ✓ | `/api/market-data/consume` with permission gates per provider × purpose |
| 10 | Frontend displays actual backend status | ✓ | All 8 screens wired to real endpoints; DOM-verified with live data |
| 11 | No broker account mandatory | ✓ | Free workflow uses zero credentials; KITE/ANGEL/UPSTOX rows untouched and inert |
| 12 | No paid provider activated without Owner approval | ✓ | `enable` on paid vendors creates an `OwnerApproval` (kind DATA_PROVIDER); E2E check B4 |
| 13 | Market depth unavailable without authorised feed | ✓ | MARKET_DEPTH adapter `DISABLED_PENDING_REVIEW`; UI states it; depth never manufactured |
| 14 | Automated tests pass, limitations documented | ✓ | 175/175 green; §10 lists limitations honestly |
| 15 | Existing functionality intact | ✓ | Regression suite 64/64 green after the change |

---

## 2. Department structure (CEO → Manager → 8 specialists)

| Agent | Role | Real responsibilities (as implemented) |
|---|---|---|
| **Harish** — Market Data Engineering Manager | `DATA_ENG_MANAGER` | Owns the pipeline; reports to the CEO after every EOD sync, source sweep and on failures; recommends (never activates) paid providers |
| **Vikas** — Data Source Discovery Specialist | `DATA_SOURCE_DISCOVERY_AGENT` | Runs the verification sweep across all 10 adapters; maintains the research register (licence, maintenance, coverage, rate limits, security, integration complexity); recommends new sources |
| **Anita** — Live Market Data Engineer | `LIVE_MARKET_DATA_AGENT` | 5-minute quote collection cycles while the market is open (MCP-CM primary, Yahoo fallback); latency + provider availability tracking |
| **Gopal** — Historical Data Engineer | `HISTORICAL_DATA_AGENT` | Daily TejHQ EOD OHLCV sync (after ~18:45 IST publication); append-only storage; missing-session detection |
| **Zoya** — F&O Data Engineer | `FNO_DATA_AGENT` | Option-contract validation, Black-Scholes Greeks (DERIVED-labelled); states the F&O coverage gap honestly |
| **Arun** — Data Validation Engineer | `DATA_VALIDATION_AGENT` | The critical gate: OHLC/volume/timestamp/range/jump rules; quarantines failures; generates data-quality reports |
| **Ritu** — Data Normalisation Engineer | `DATA_NORMALISATION_AGENT` | Canonical schema mapping, symbol standardisation, UTC-internal/IST-display timestamps, provenance digests |
| **Deepa** — API Integration Engineer | `API_INTEGRATION_AGENT` | Adapter configuration review, connection tests, rate-limit policy enforcement |
| **Mohan** — Data Storage & Retention Engineer | `DATA_STORAGE_AGENT` | Post-sync storage verification (duplicates, coverage), append-only guards, instrument registration |

All states shown in the UI derive from **real `OfficeTask` rows** — idle means no task has run.

---

## 3. Central pipeline

```
SOURCE DISCOVERY          DATA COLLECTION         RAW INGESTION      VALIDATION
(Vikas: sweeps, register)  (Anita/Gopal/Deepa:     (canonical        (Arun: OHLC, volume,
                            adapters via the        contract with     timestamps, ranges,
                            polite HTTP layer)      provenance)       jumps, duplicates)
                                                                         │
     DEPARTMENT CONSUMPTION  ←  EVENT DISTRIBUTION  ←  STORAGE  ←  NORMALISATION
     (/api/market-data/        (office bus SSE:        (MarketQuote,   (Ritu: symbols,
      consume, CEO context)     market-data events)     PriceBar,       UTC/IST, fields,
                                                        quarantine,     provenance)
                                                        ingest ledger)
```

**Guarantees enforced in code** (`src/lib/market-data/engine.ts`):
- critical validation failure → quarantine; unverified data never enters the trusted stream;
- cross-source conflicts (>0.75% configurable spread) → both observations preserved and marked `CONFLICTED`;
- source selection ranks freshness × quality rank × health score — a fallback never displaces a fresher, better source;
- provider health scores roll forward from real feed events;
- every batch leaves an ingest-ledger row, bus events and an audit-log entry.

### Freshness vocabulary (exactly seven, honest by construction)

`LIVE` (reserved for authorised feeds — **none exist in the free set, so nothing is ever LIVE**) · `DELAYED` (MCP-CM crawl snapshots) · `INDICATIVE` (Yahoo, unofficial) · `HISTORICAL` (TejHQ/MCP-BH EOD) · `STALE` (beyond the per-type threshold, session-aware) · `UNAVAILABLE` (no valid source) · `CONFLICTED` (sources disagree)

A missing update outside an active trading session is **not** staleness (session engine consults the `MarketHoliday` calendar; tests t28/t31/t53–t56).

---

## 4. Provider comparison (live-verified 2026-11-11/12)

| Provider | Class | Status | Latency | Auth | Cost | Permission category | Notes |
|---|---|---|---|---|---|---|---|
| **NSE MCP — CM Market** | free public | VERIFIED_RESTRICTED (15 tools, live) | 1–5 min crawl | none | free | INFORMATIONAL_ONLY | Delayed quotes, indices, movers; enforced: never feeds recommendations |
| **NSE MCP — Bhavcopy EOD** | free public | VERIFIED_RESTRICTED (21 tools, live) | EOD | none | free | INFORMATIONAL_ONLY | LTP-by-date, breadth, mood, index valuation |
| **TejHQ (tej-bazaar)** | free dataset | OPERATIONAL (live) | EOD (~18:30 IST publish) | none | free | RESEARCH_EOD | NSE EOD 2010+, BSE 2024-07+, actions, delivery; primary historical source |
| **Yahoo v8 chart** | free public | OPERATIONAL (live; rate-limits datacentre IPs) | delayed | none | free | UNOFFICIAL_DISPLAY | Fallback + cross-validation only; never for orders |
| **jugaad-data** | open-source lib | INTERFACE_ONLY | — | none | free | RESTRICTED | Adapter implemented; underlying NSE endpoints blocked/unreviewed for automation |
| **NSEPython** | open-source lib | INTERFACE_ONLY | — | none | free | RESTRICTED | Class-D access pattern — not adopted for automated use |
| **BSE public downloads** | restricted archive | BLOCKED_NETWORK (403) | EOD | none | free | RESTRICTED | BSE EOD served instead via TejHQ + Yahoo .BO |
| **TrueData** | paid vendor | CREDENTIALS_REQUIRED | real-time (licensed) | user+token | paid | RESTRICTED | WebSocket client implemented, dormant; Owner approval required |
| **GFDL** | paid vendor | CREDENTIALS_REQUIRED | real-time (licensed) | API key | paid | RESTRICTED | Option-chain capable — would close the F&O gap; Owner approval required |
| **Authorised market depth** | placeholder | DISABLED_PENDING_REVIEW | — | — | — | RESTRICTED | No authorised feed configured; depth never manufactured |

Full research register (licence, maintenance, free-tier limits, reliability, security, complexity per candidate): `/api/market-data/discovery` and `download/alpha-data-engine/` (Phase-0 research, 2026-11-11).

### Permission matrix (enforced in `config.ts`)

| Purpose | INFORMATIONAL_ONLY | RESEARCH_EOD | UNOFFICIAL_DISPLAY | AUTHORISED_LIVE |
|---|---|---|---|---|
| BRIEFING / MARKET_STATUS / FACTUAL_QA | ✓ | ✓ | MARKET_STATUS, FACTUAL_QA only | ✓ |
| RESEARCH_EVIDENCE (recommendations, backtests) | ✗ | ✓ | ✗ | ✓ |
| ORDER_PRICING | ✗ | ✗ | ✗ | ✓ |
| TRAINING / REDISTRIBUTION | ✗ (no source grants these rights) | ✗ | ✗ | ✗ |

---

## 5. API documentation

All endpoints: `runtime=nodejs`, JSON `{ ok, data }` envelope. Department screens consume these; **other departments must use `/consume`**, never adapters directly.

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/market-data/overview` | GET | Department overview: 9 agents with real states/assignments, pipeline health, latest manager report |
| `/api/market-data/sources` | GET | Provider registry: metadata, enablement, health, last verification |
| `/api/market-data/sources` | POST | `{action:"test"\|"sweep"\|"enable"\|"disable", provider}` — honest connection tests; paid enablement → OwnerApproval |
| `/api/market-data/quotes` | GET | Live monitor rows: best-source selection with alternatives, full provenance. `?q=` search |
| `/api/market-data/quotes` | POST | `{action:"refresh"}` — run a real collection cycle now (durable workflow) |
| `/api/market-data/fno` | GET | F&O state: honest UNSUPPORTED chain coverage, stored contracts, DERIVED Greeks example, vendor paths |
| `/api/market-data/quality` | GET | Quarantine records, quality reports, per-source stats |
| `/api/market-data/quality` | POST | `{action:"run_report", windowHours}` — validation sweep now |
| `/api/market-data/history` | GET | Coverage per instrument (per-source labels), dataset inventory, TejHQ pipeline status |
| `/api/market-data/history` | POST | `{action:"sync_eod", symbols?}` — TejHQ EOD sync workflow |
| `/api/market-data/history?export=csv&symbol=X` | GET | CSV export with provenance header (research use, no redistribution) |
| `/api/market-data/connections` | GET | API/connection monitor: request counts, error rates, rate-limit warnings, latencies, MCP sessions |
| `/api/market-data/activity` | GET | 9 agents' task history + manager ↔ CEO communications |
| `/api/market-data/discovery` | GET | Source-discovery research register + last sweep |
| `/api/market-data/discovery` | POST | `{action:"sweep"}` — verification sweep workflow |
| `/api/market-data/calendar` | GET/POST | Trading calendar (probe-verified entries; owner can add) |
| `/api/market-data/consume` | GET | **Documented department interface**: `?dept=&purpose=&kind=quotes\|bars\|health&symbol=` with permission gates |

**Example — Technical Research requests research evidence:**
```
GET /api/market-data/consume?dept=TECH_RESEARCH&symbol=RELIANCE&purpose=RESEARCH_EVIDENCE
→ { ltp, changePct, source, exchangeTs, receivedTs, freshness, permissionCategory, purposeAllowed, alternatives[] }
```

---

## 6. Frontend — Market Data Engineering Office (8 screens)

NAV group **MARKET DATA ENG** in the data room + 8 department rooms in the office directory:

| Screen | View key | Shows |
|---|---|---|
| A. Department Overview | `mdat-overview` | Manager + 8 specialists with real states/assignments, department health, latest manager report |
| B. Data Provider Centre | `mdat-providers` | 10 providers; test/enable/disable per provider; sweep; honest blocked/disabled states |
| C. Live Market Monitor | `mdat-live` | Searchable validated quotes: LTP, change, volume, source, exchange/received timestamps, delay |
| D. F&O Monitor | `mdat-fno` | Honest UNSUPPORTED chain state; underlyings; DERIVED Greeks demo; vendor paths |
| E. Data Quality Centre | `mdat-quality` | Quarantine, reports, per-source stats, conflict counts; run-report button |
| F. Historical Data Centre | `mdat-history` | Coverage with per-source labels; inventory; sync; CSV export |
| G. API & Connection Monitor | `mdat-connections` | Real telemetry, rate-limit warnings, latencies, reconnects; WS providers reported N/A (not simulated) |
| H. Agent Activity | `mdat-activity` | Task timelines per agent; manager ↔ CEO communications |

Screenshots: `download/market-data-screens/01…08.png` (DOM-verified with live data).

---

## 7. Scheduled workflows (durable, idempotent)

| Workflow | Cadence | Steps (agent attribution) |
|---|---|---|
| `MARKET_DATA_QUOTES` | every 5 min while OPEN (09:15–15:30 IST) + manual | COLLECT (Anita: MCP-CM primary → Yahoo fallback) → REPORT (Harish: problem reports to CEO) |
| `MARKET_DATA_EOD_SYNC` | daily ≥18:45 IST + manual | SYNC (Gopal: TejHQ) → storage verification (Mohan) → quality report (Arun) → manager report (Harish) |
| `MARKET_DATA_SOURCE_SWEEP` | daily ≥19:30 IST + manual | SWEEP (Vikas: verify all 10) → adapter review (Deepa) → manager report with recommendations (Harish) |

All cycles are checkpointed workflows with idempotency keys (one per slot/day) — a restart can never duplicate a cycle.

## 8. Security & compliance

- **No credentials in code or commits.** Paid-vendor credentials live in env vars only (`TRUEDATA_USER/TOKEN`, `GFDL_API_KEY`, …); the API never returns them.
- **Rate limits respected, never evaded**: per-provider minimum intervals (MCP ≤1 req/s, Yahoo ≥1.5 s), bounded retries with exponential backoff on 429/5xx, honest `RATE_LIMITED` telemetry.
- **No scraping workarounds**: blocked endpoints are reported (BSE 403), class-D patterns (NSE website cookies) are not used; no private session tokens are ever reused.
- **Prohibited by policy and enforced**: bypassing broker auth, cookie reuse, rate-limit evasion, exchange-licence circumvention, unauthorised private endpoints, redistribution.
- **Audit trail**: every enable/disable, test, export, consumption request and approval decision is written to `AuditLog` (actor `DEPT:<key>` / `USER` / `OWNER`).
- **Owner-approval gate**: paid vendors and market depth can only be enabled via an expiring, replay-proof `OwnerApproval` (web or Telegram buttons).
- Untrusted GitHub code is never auto-executed; the discovery agent records research only.

## 9. Zero-budget operating policy (`.env.example`)

```env
MARKET_DATA_MODE=FREE
ENABLE_NSE_PUBLIC=true   ENABLE_BSE_PUBLIC=true   ENABLE_JUGAAD_DATA=true
ENABLE_NSEPYTHON=true    ENABLE_TEJHQ=true        ENABLE_YAHOO_FALLBACK=true
ENABLE_TRUEDATA=false    ENABLE_GFDL=false        ENABLE_MARKET_DEPTH=false
ENABLE_BROKER_INTEGRATION=false   ENABLE_LIVE_ORDER_EXECUTION=false
```

The manager can recommend a paid provider in CEO reports but cannot purchase, subscribe or activate — only the Owner can (approval + credentials).

## 10. Testing & QA (all green, logs in `download/market-data-department/`)

| Suite | Command | Result |
|---|---|---|
| Unit/integration (isolated test DB, mocked transport) | `DATABASE_URL=file:../db/test-md.db bun run scripts/test_market_data.mjs` | **82/82** |
| E2E against the running server | `bun run scripts/test_market_data_e2e.mjs` | **29/29** |
| Full-application regression | `bun run scripts/api_test.mjs` | **64/64** |

Coverage includes: every adapter's enablement/credentials gate; OHLC/volume/timestamp validation rules; quarantine behaviour; duplicate and missing-session detection; freshness classification (session- and holiday-aware); conflict detection and source selection; Greeks (delta≈0.5 ATM, IV recovery, expiry nulls); 429/401/500/timeout handling with bounded retries; min-interval spacing; market holidays (incl. the 2026-11-08 Muhurat special session and the 2026-11-10 holiday); append-only EOD storage; permission gates; manager→CEO messaging; honest blocked/disabled provider states; CSV provenance; CEO market-data Q&A.

### Known limitations (honest)
1. **Live option chains: UNSUPPORTED** — no compliant free source (NSE website API is class-D; bhavcopy archives blocked; TejHQ F&O is paid). The F&O screen says so; a licensed vendor (GFDL) would close the gap after Owner approval.
2. **Nothing is LIVE** — MCP-CM quotes are 1–5-minute crawl snapshots (DELAYED); Yahoo is unofficial (INDICATIVE). Only an authorised paid feed could earn LIVE, and that path is disabled.
3. **Yahoo rate-limits datacentre IPs** — observed 429s from this sandbox; the adapter backs off honestly and the system reports UNAVAILABLE rather than guessing. From a residential IP it typically works.
4. **NSE/BSE archive downloads blocked** from datacentre networks (403) — adapters stay interface-only; manual Owner downloads remain possible.
5. **TATAMOTORS symbol** returns no TejHQ rows (post-demerger symbol change) — recorded as an honest error, not silently dropped.
6. **Market depth: unavailable** until an authorised feed is configured — never simulated.
7. **EOD indices** are not served by TejHQ's keyless equity endpoint — index EOD comes from MCP-BH snapshots (informational) or Yahoo (unofficial); recorded honestly in sync results.

## 11. Installation & deployment

```bash
# 1. schema (additive — safe on an existing installation)
bunx prisma db push --accept-data-loss
# 2. seed the department (providers, agent profiles, verified calendar)
bun run scripts/migrate_market_data.ts
# 3. (fresh installs only) full app seed + alpha3 profiles
bun run scripts/seed.ts && bun run scripts/migrate_alpha3.ts
# 4. run
bun run dev        # or the production build (bun run build && bun start)
```

Windows: unchanged procedure (see WINDOWS_SETUP.md). The department needs no new services, no Redis/PostgreSQL — it reuses the existing Prisma/SQLite storage layer and the office scheduler.

## 12. File map

```
src/lib/market-data/           core library
  types.ts session.ts freshness.ts validation.ts normalise.ts greeks.ts
  config.ts http.ts mcp-client.ts registry.ts engine.ts workflows.ts
  approval-routing.ts adapters/{nse-mcp,tejhq,yahoo,restricted,paid,mock}.ts
src/app/api/market-data/       11 endpoints (overview sources quotes fno quality
                               history connections activity discovery calendar consume)
src/components/alpha/market-data-office.tsx   the 8 screens
prisma/schema.prisma           +8 models (MarketDataSource MarketQuote MarketDataIngest
                               MarketDataQualityReport MarketDataQuarantine
                               MarketDataFeedEvent FnoContract MarketHoliday)
scripts/migrate_market_data.ts test_market_data.mjs test_market_data_e2e.mjs
```
