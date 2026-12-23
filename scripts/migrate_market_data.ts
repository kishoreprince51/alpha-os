/**
 * Market Data Engineering migration — idempotent seed for the department.
 * Run after `bun run scripts/db_migrate.ts`:  bun run scripts/migrate_market_data.ts
 *
 * Seeds:
 *  - MarketDataSource registry rows from the adapter capabilities (10 providers)
 *  - AgentProfile rows for the manager + 8 specialists
 *  - MarketHoliday rows (only probe-verified dates; owner extends via API)
 *  - SchedulerState singleton fields
 */
import { db, dbBoot, withSqliteRetry } from "@/lib/db";
import { ALL_CAPABILITIES } from "../src/lib/market-data/registry";
import { resolveEnabled, loadMdConfig } from "../src/lib/market-data/config";

const AGENT_PROFILES: Array<[string, string, string]> = [
  ["DATA_ENG_MANAGER", "Market Data Engineering Manager", "Runs the 8-specialist data department: owns the central pipeline (collection → validation → normalisation → storage → distribution), reports honestly to the CEO, recommends (never activates) paid providers, and escalates data problems instead of hiding them."],
  ["DATA_SOURCE_DISCOVERY_AGENT", "Data Source Discovery Specialist", "Discovers and evaluates free Indian market-data providers: repositories, open-source libraries, NSE/BSE public endpoints and legitimate vendors. Records licence, maintenance, auth needs, free-tier limits, coverage, latency, rate limits, reliability, security concerns and integration complexity for every candidate. Never auto-executes untrusted code."],
  ["LIVE_MARKET_DATA_AGENT", "Live Market Data Engineer", "Collects available NSE/BSE quotes over REST (WebSocket when an authorised provider exists): LTP, OHLC, volume with timestamps. Tracks latency, detects missing updates, monitors provider availability, retries temporary failures with bounded backoff and handles rate limits. Never fabricates prices or order-book depth; delayed data is clearly identified."],
  ["HISTORICAL_DATA_AGENT", "Historical Data Engineer", "Maintains historical NSE/BSE datasets: TejHQ EOD OHLCV syncs, bhavcopy availability, minute-level data where available, corporate actions, duplicate detection and missing-session handling. Builds backtesting datasets without inventing candles or silently filling gaps."],
  ["FNO_DATA_AGENT", "F&O Data Engineer", "Processes futures and options data where a compliant source exists: chains, strikes, CE/PE contracts, expiries, open interest, OI change, volume and provider IV. Computes Black-Scholes Greeks clearly labelled DERIVED with model assumptions recorded. States UNSUPPORTED honestly where no free compliant source exists (live chains today)."],
  ["DATA_VALIDATION_AGENT", "Data Validation Engineer", "The department's critical gate: verifies incoming records (stale prices, missing fields, duplicates, abnormal moves, OHLC relationships, timestamp validity, symbol sanity), generates data-quality reports and quarantines records that fail critical rules. Unverified data never enters the trusted stream."],
  ["DATA_NORMALISATION_AGENT", "Data Normalisation Engineer", "Converts provider payloads into the one canonical schema: standardised symbols, UTC-internal timestamps (IST display), normalised price/volume fields, canonical instrument mapping, provider field resolution, source provenance and no accidental mixing of instruments or contracts."],
  ["API_INTEGRATION_AGENT", "Market Data API Integration Engineer", "Builds and maintains the independent provider adapters (REST/WebSocket clients, credential handling via environment only, retry/timeout policies, rate-limit handling, provider switching) and publishes standardised data to the central engine."],
  ["DATA_STORAGE_AGENT", "Data Storage & Retention Engineer", "Stores validated market data (quotes, candles, chain data, provider health, quality reports, provenance), maintains indexes, enforces retention and duplicate guards, and serves historical queries and backtests on the existing Prisma/SQLite storage layer."],
];

/** Only probe-verified calendar entries (Phase-0 research, 2026-11-11/12).
 * The Owner can add further holidays via the calendar API. */
const HOLIDAYS: Array<{ exchange: string; date: string; name: string; sessionType: string; open?: string; close?: string; source: string }> = [
  { exchange: "NSE", date: "2026-11-08", name: "Muhurat Trading (special session)", sessionType: "SPECIAL", open: "18:15", close: "19:45", source: "VERIFIED_PROBE" },
  { exchange: "NSE", date: "2026-11-10", name: "Diwali Balipratipada", sessionType: "CLOSED", source: "VERIFIED_PROBE" },
  { exchange: "NSE", date: "2026-11-24", name: "Guru Nanak Jayanti", sessionType: "CLOSED", source: "VERIFIED_PROBE" },
];

async function main() {
  // Single controlled init: PRAGMAs + WAL + FTS before any migration write.
  await dbBoot().catch((e) => { console.error("[migrate] dbBoot failed:", e?.message ?? e); process.exit(1); });
  console.log("[migrate:market-data] seeding provider registry…");
  const cfg = loadMdConfig();
  for (const cap of ALL_CAPABILITIES) {
    const en = resolveEnabled(cap.id, cfg);
    await db.marketDataSource.upsert({
      where: { id: cap.id },
      create: {
        id: cap.id,
        name: cap.name,
        category: cap.category,
        adapterFile: cap.adapterFile,
        enabled: en.enabled && !cap.requiresOwnerApproval, // paid vendors stay off even if env flag set without approval+creds
        authRequired: cap.authRequired,
        authStatus: en.authStatus,
        isFree: cap.isFree,
        requiresOwnerApproval: cap.requiresOwnerApproval,
        coverageJson: JSON.stringify({ exchanges: cap.exchanges, dataTypes: cap.dataTypes, historicalDepth: cap.historicalDepth, transport: cap.transport }),
        latencyClass: cap.latencyClass,
        rateLimitNote: cap.rateLimitNote,
        docsUrl: cap.docsUrl,
        integrationStatus: cap.integrationStatus,
        licenceNote: cap.licenceNote,
        permissionCategory: cap.permissionCategory,
        notes: cap.notes,
        sortOrder: ALL_CAPABILITIES.indexOf(cap),
      },
      update: {
        name: cap.name,
        category: cap.category,
        adapterFile: cap.adapterFile,
        authRequired: cap.authRequired,
        authStatus: en.authStatus,
        isFree: cap.isFree,
        requiresOwnerApproval: cap.requiresOwnerApproval,
        latencyClass: cap.latencyClass,
        rateLimitNote: cap.rateLimitNote,
        docsUrl: cap.docsUrl,
        integrationStatus: cap.integrationStatus,
        licenceNote: cap.licenceNote,
        permissionCategory: cap.permissionCategory,
        notes: cap.notes,
        sortOrder: ALL_CAPABILITIES.indexOf(cap),
      },
    });
  }
  console.log(`[migrate:market-data] ${ALL_CAPABILITIES.length} providers registered`);

  console.log("[migrate:market-data] seeding agent profiles…");
  for (const [role, name, description] of AGENT_PROFILES) {
    await db.agentProfile.upsert({
      where: { role },
      create: { role, name, description, weight: 1 },
      update: { name, description },
    });
  }
  console.log(`[migrate:market-data] ${AGENT_PROFILES.length} agent profiles ensured`);

  console.log("[migrate:market-data] seeding verified market calendar…");
  for (const h of HOLIDAYS) {
    await db.marketHoliday.upsert({
      where: { exchange_date: { exchange: h.exchange, date: h.date } },
      create: { id: `${h.exchange}:${h.date}`, ...h },
      update: { name: h.name, sessionType: h.sessionType, open: h.open ?? null, close: h.close ?? null },
    });
  }
  console.log(`[migrate:market-data] ${HOLIDAYS.length} verified calendar entries ensured`);

  // legacy provider status rows for the new sources (office health panel)
  for (const id of ["NSE_MCP_CM", "NSE_MCP_BH", "TEJHQ"]) {
    await db.dataProviderStatus.upsert({
      where: { provider: id },
      create: {
        provider: id,
        mode: id.startsWith("NSE_MCP") ? "INFORMATIONAL" : "RESEARCH_EOD",
        status: en0(id) ? "UP" : "DISABLED",
        notes: id === "NSE_MCP_CM" ? "Official NSE MCP cm-market service — delayed crawl snapshots, informational only." :
          id === "NSE_MCP_BH" ? "Official NSE MCP bhavcopy service — EOD, informational only." :
            "TejHQ free EOD dataset (api.tejhq.dev) — research-permitted.",
      },
      update: {},
    });
  }

  await db.schedulerState.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", bootAt: new Date(), phase: "BOOT" },
    update: {},
  });

  const audit = await db.auditLog.create({
    data: {
      actor: "SYSTEM", action: "MD_MIGRATION", entity: "DATABASE", entityId: null,
      summary: `Market Data Engineering department seeded: ${ALL_CAPABILITIES.length} providers, ${AGENT_PROFILES.length} agents, ${HOLIDAYS.length} verified calendar entries.`,
      detailsJson: "{}",
    },
  });
  void audit;
  console.log("[migrate:market-data] done");
}

function en0(id: string): boolean {
  return resolveEnabled(id, loadMdConfig()).enabled;
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
