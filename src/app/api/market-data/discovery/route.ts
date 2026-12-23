import { ownerGuard } from "@/lib/auth";
/**
 * MARKET DATA ENGINEERING — Source Discovery (Agent 1 surface).
 * GET  — the research register: every candidate evaluated by the Data Source
 *        Discovery Agent with licence, maintenance, coverage, latency, rate
 *        limits, security concerns and integration complexity (from the
 *        verified Phase-0 research; updated by live sweeps).
 * POST — trigger a verification sweep now (real probes, honest results).
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runSourceSweepNow } from "@/lib/market-data/workflows";
import { ALL_CAPABILITIES } from "@/lib/market-data/registry";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Research register — evaluated candidates beyond the integrated adapters.
 * Every entry cites the Phase-0 research (2026-11-11 probes + repository
 * review). Nothing here was accepted from a README claim alone. */
const RESEARCH_REGISTER = [
  {
    name: "TejHQ / tej-bazaar",
    url: "https://github.com/tejhq/tej-bazaar",
    status: "INTEGRATED",
    licence: "Pipeline MIT; data free for personal/research use, no redistribution",
    maintenance: "active — GitHub Actions publish daily ~18:30 IST (verified 2026-11-11)",
    auth: "none (keyless REST + public HF dataset)",
    freeTier: "full NSE/BSE EOD; F&O trees are paid (excluded)",
    coverage: "NSE EOD 2010+, BSE EOD 2024-07+, actions, delivery, adjusted prices",
    latency: "EOD (same-day ~18:30 IST)",
    rateLimits: "keyless edge ~100 req/10s",
    reliability: "high — 7-day self-healing sweep, Yahoo reconciliation 96.88% within ±1%",
    security: "no credentials; Parquet via HTTPS; no code execution",
    integrationComplexity: "low (REST + Parquet)",
    verdict: "PRIMARY EOD SOURCE (research-permitted)",
  },
  {
    name: "NSE official MCP (bhavcopy/cm + cmmkt)",
    url: "https://www.nseindia.com/nse-mcp",
    status: "INTEGRATED",
    licence: "NSE MCP terms — informational use only; no redistribution",
    maintenance: "official NSE service",
    auth: "none",
    freeTier: "full tool surface",
    coverage: "EOD bhavcopy analytics (5y), near-real-time delayed CM quotes, indices, breadth, mood",
    latency: "EOD + 1–5 min crawl",
    rateLimits: "≤1 req/s guidance",
    reliability: "high from datacentre (verified twice: 2026-11-11, 2026-11-12)",
    security: "no credentials; documented JSON-RPC interface",
    integrationComplexity: "medium (MCP Streamable HTTP + SSE parsing)",
    verdict: "INFORMATIONAL-ONLY ENFORCED (never feeds recommendations)",
  },
  {
    name: "jugaad-data",
    url: "https://github.com/BennyThadikaran/jugaad-data",
    status: "INTERFACE_ONLY",
    licence: "MIT code; data subject to exchange rights",
    maintenance: "actively maintained",
    auth: "none (uses public NSE endpoints)",
    freeTier: "n/a from this network",
    coverage: "NSE/BSE bhavcopy, indices, F&O EOD — endpoints 403 from datacentre",
    latency: "EOD",
    rateLimits: "endpoint-dependent",
    reliability: "blocked from datacentre (probe 2026-11-11: nsearchives 403)",
    security: "no credential reuse; honest client blocked",
    integrationComplexity: "low (library) — network is the blocker",
    verdict: "ADAPTER IMPLEMENTED, HONESTLY NOT OPERATIONAL FROM THIS NETWORK",
  },
  {
    name: "NSEPython",
    url: "https://github.com/aeron7/nsepython",
    status: "INTERFACE_ONLY",
    licence: "MIT code; wraps NSE website APIs (class-D access pattern)",
    maintenance: "maintained",
    auth: "none (website cookies internally)",
    freeTier: "n/a",
    coverage: "NSE quotes, chains, F&O — website API blocked/unauthorised for datacentre automation",
    latency: "near-real-time (when reachable)",
    rateLimits: "unpublished",
    reliability: "blocked/unauthorised pattern from datacentre",
    security: "session-cookie based — department policy prohibits cookie reuse/spoofing",
    integrationComplexity: "low — compliance is the blocker",
    verdict: "NOT ADOPTED FOR AUTOMATED USE (policy: no class-D access)",
  },
  {
    name: "Yahoo Finance (yfinance / v8 chart)",
    url: "https://query1.finance.yahoo.com/v8/finance/chart/",
    status: "INTEGRATED",
    licence: "unofficial, unlicensed — informational display only",
    maintenance: "n/a (public endpoint)",
    auth: "none",
    freeTier: "n/a",
    coverage: "NSE/BSE equities + index proxies; daily + intraday",
    latency: "delayed (unspecified)",
    rateLimits: "unpublished — kept ≥1.5s spacing",
    reliability: "high availability; data quality caveats (index volume 0 same-day, thin MID_SELECT)",
    security: "no crumb/cookie handshake used (that pattern is unauthorised)",
    integrationComplexity: "low",
    verdict: "FALLBACK + CROSS-VALIDATION ONLY (never orders, never 'live')",
  },
  {
    name: "TrueData",
    url: "https://truedata.in",
    status: "CREDENTIALS_REQUIRED",
    licence: "commercial subscription",
    maintenance: "commercial vendor",
    auth: "user + token",
    freeTier: "trial available (requires account)",
    coverage: "real-time NSE/BSE quotes, depth (licensed)",
    latency: "real-time (LIVE-class once authorised)",
    rateLimits: "per agreement",
    reliability: "commercial SLA",
    security: "credentials via env only; never committed",
    integrationComplexity: "medium (WebSocket client implemented, dormant)",
    verdict: "RECOMMENDATION ONLY — Owner approval + credentials required",
  },
  {
    name: "Global Financial Datafeeds (GFDL)",
    url: "https://globaldatafeeds.in",
    status: "CREDENTIALS_REQUIRED",
    licence: "commercial subscription",
    maintenance: "commercial vendor",
    auth: "API key",
    freeTier: "trial available",
    coverage: "real-time + historical, option chains",
    latency: "real-time (licensed)",
    rateLimits: "per agreement",
    reliability: "commercial SLA",
    security: "credentials via env only",
    integrationComplexity: "medium (REST + WS implemented, dormant)",
    verdict: "RECOMMENDATION ONLY — would close the F&O chain gap",
  },
  {
    name: "Official NSE/BSE archive downloads",
    url: "https://nsearchives.nseindia.com · https://www.bseindia.com/download/",
    status: "BLOCKED_NETWORK",
    licence: "official download facility; automated use unverified",
    maintenance: "n/a",
    auth: "none",
    freeTier: "public files",
    coverage: "UDiFF bhavcopies, delivery, masters",
    latency: "EOD",
    rateLimits: "manual/browser use is the norm",
    reliability: "403 to honest datacentre clients (9 URLs probed 2026-11-11)",
    security: "no workaround attempted (no spoofing)",
    integrationComplexity: "low when reachable",
    verdict: "DISABLED_PENDING_REVIEW — manual downloads by the Owner remain fine",
  },
  {
    name: "Indian-Stock-Market-API (GitHub)",
    url: "https://github.com/topics/indian-stock-market-api",
    status: "REJECTED",
    licence: "varies; most wrap class-D endpoints",
    maintenance: "varies",
    auth: "varies",
    freeTier: "varies",
    coverage: "quotes via NSE website scraping",
    latency: "varies",
    rateLimits: "unpublished",
    reliability: "unverified",
    security: "cookie-reuse/spoofing patterns common — prohibited",
    integrationComplexity: "n/a",
    verdict: "REJECTED — no compliant automated path (research 2026-11-11)",
  },
];

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const sources = await db.marketDataSource.findMany({ orderBy: { sortOrder: "asc" } });
    const lastSweep = await db.officeTask.findFirst({
      where: { agentRole: "DATA_SOURCE_DISCOVERY_AGENT", kind: "SOURCE_SWEEP" },
      orderBy: { startedAt: "desc" },
    });
    return ok({
      register: RESEARCH_REGISTER,
      integrated: sources.map((s) => ({
        id: s.id, name: s.name, integrationStatus: s.integrationStatus,
        lastVerifiedAt: s.lastVerifiedAt?.toISOString() ?? null,
        lastVerifyResult: s.lastVerifyResult,
      })),
      lastSweep: lastSweep
        ? { title: lastSweep.title, status: lastSweep.status, at: lastSweep.startedAt.toISOString(), detail: safeParse(lastSweep.detailJson) }
        : null,
      policy: "Untrusted GitHub code is never auto-executed. Every capability claim above cites a live probe or a source-level review (2026-11-11/12). New providers are recommended to the manager, not integrated silently.",
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    if (body.action !== "sweep") return fail("BAD_REQUEST", "supported: { action: 'sweep' }", 422);
    const res = await runSourceSweepNow("MANUAL_WEB");
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}

function safeParse(s: string): any {
  try { return JSON.parse(s); } catch { return {}; }
}
