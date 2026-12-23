/**
 * NSE PUBLIC DATA ADAPTER — official NSE MCP services (JSON-RPC Streamable HTTP).
 *
 * Two capabilities behind one adapter file:
 *   NSE_MCP_CM  — cmmkt server: near-real-time DELAYED quotes (1–5 min crawl).
 *   NSE_MCP_BH  — bhavcopy/cm server: EOD data (LTP by date, index snapshots,
 *                 breadth, market mood, corporate actions).
 *
 * HONESTY CONTRACT: both services are INFORMATIONAL-ONLY per NSE's MCP terms.
 * Records from here may feed briefings, market status and factual Q&A — never
 * recommendation evidence, order pricing or training. This is enforced by the
 * permission gate in config.ts/registry, not by convention.
 */
import type { AdapterCapability, CanonicalBar, CanonicalQuote } from "../types";
import { resolveEnabled, type MdConfig } from "../config";
import { mcpCall, mcpInitialize, MCP_ENDPOINTS } from "../mcp-client";
import { normaliseMcpIndexQuote, parseMcpToolText, standardiseSymbol, digest } from "../normalise";
import { parseIstTimestamp } from "../session";

export const NSE_MCP_CM_CAPABILITY: AdapterCapability = {
  id: "NSE_MCP_CM",
  name: "NSE Public Data — CM Market (official MCP)",
  category: "FREE_PUBLIC",
  adapterFile: "src/lib/market-data/adapters/nse-mcp.ts",
  transport: ["JSON_RPC_HTTP"],
  exchanges: ["NSE"],
  dataTypes: ["QUOTE"],
  latencyClass: "NEAR_REAL_TIME_DELAYED",
  historicalDepth: "current snapshot only",
  authRequired: false,
  isFree: true,
  requiresOwnerApproval: false,
  permissionCategory: "INFORMATIONAL_ONLY",
  rateLimitNote: "≤1 request/second; crawl cadence 1–5 min server-side",
  docsUrl: "https://www.nseindia.com/nse-mcp",
  licenceNote: "NSE MCP terms — informational use only; no redistribution; local caching of answers for informational use",
  integrationStatus: "VERIFIED_RESTRICTED",
  notes: "Verified live 2026-11-12 (initialize + tools/list + cm_get_index_quote → HTTP 200, real values). Quotes are delayed crawl snapshots and are labelled DELAYED — never live.",
};

export const NSE_MCP_BH_CAPABILITY: AdapterCapability = {
  id: "NSE_MCP_BH",
  name: "NSE Public Data — Bhavcopy EOD (official MCP)",
  category: "FREE_PUBLIC",
  adapterFile: "src/lib/market-data/adapters/nse-mcp.ts",
  transport: ["JSON_RPC_HTTP"],
  exchanges: ["NSE"],
  dataTypes: ["QUOTE", "CORPORATE_ACTION", "CALENDAR"],
  latencyClass: "EOD",
  historicalDepth: "5 years (3 months per request)",
  authRequired: false,
  isFree: true,
  requiresOwnerApproval: false,
  permissionCategory: "INFORMATIONAL_ONLY",
  rateLimitNote: "≤1 request/second",
  docsUrl: "https://www.nseindia.com/nse-mcp",
  licenceNote: "NSE MCP terms — informational use only; no redistribution",
  integrationStatus: "VERIFIED_RESTRICTED",
  notes: "Verified live 2026-11-12 (get_ltp_by_date TCS → 2475.4). EOD data served from in-memory cache of official bhavcopies.",
};

export async function nseMcpCmQuote(symbol: string): Promise<CanonicalQuote | null> {
  const canonical = standardiseSymbol(symbol, "NSE_MCP");
  const isIndex = canonical.includes("NIFTY") || canonical.includes("VIX") || canonical === "SENSEX";
  const raw = await mcpCall<any>("NSE_MCP_CM", isIndex ? "cm_get_index_quote" : "cm_get_stock_quote", isIndex ? { indexName: canonical } : { symbol: canonical });
  const parsed = typeof raw === "string" ? safeParse(raw) : raw;

  if (isIndex) {
    const q = normaliseMcpIndexQuote(parsed, { tool: "cm_get_index_quote", endpoint: MCP_ENDPOINTS.NSE_MCP_CM });
    return q;
  }
  // Stock quote — payload nests under `stock` (verified live 2026-11-12):
  // { updatedAt, stock: { symbol, series, openPrice, highPrice, lowPrice,
  //   preClosePrice, lastTradedPrice, change, perChange, volume, latestTimestamp } }
  const s = parsed?.stock ?? parsed ?? {};
  const exchangeTs = parseIstTimestamp(s?.latestTimestamp ?? parsed?.nseTimestamp ?? null);
  const ltp = num(s?.lastTradedPrice ?? s?.lastPrice ?? s?.ltp);
  const prevClose = num(s?.preClosePrice ?? s?.previousClose);
  return {
    exchange: "NSE",
    symbol: canonical,
    instrumentType: "EQUITY",
    dataType: "QUOTE",
    name: (s?.companyName ?? canonical) as string,
    ltp,
    open: num(s?.openPrice),
    high: num(s?.highPrice ?? s?.dayHigh),
    low: num(s?.lowPrice ?? s?.dayLow),
    prevClose,
    volume: num(s?.volume ?? s?.totalTradedVolume),
    changePct: num(s?.perChange ?? s?.pctChange),
    exchangeTs,
    receivedTs: new Date(),
    source: "NSE_MCP_CM",
    freshness: "DELAYED",
    isDelayed: true,
    delaySeconds: null,
    isStale: false,
    validationStatus: "PENDING",
    provenance: { tool: "cm_get_stock_quote", endpoint: MCP_ENDPOINTS.NSE_MCP_CM, rawDigest: digest(parsed), providerUpdatedAt: parsed?.updatedAt ?? null },
  };
}

/** EOD LTP by date from the bhavcopy server (cross-validation input). */
export async function nseMcpBhLtp(symbol: string, date: string): Promise<{ ltp: number | null; raw: string }> {
  const raw = await mcpCall<string>("NSE_MCP_BH", "get_ltp_by_date", { symbol, date });
  const text = typeof raw === "string" ? raw : JSON.stringify(raw);
  const n = Number(text.replace(/[^0-9.]/g, ""));
  return { ltp: Number.isFinite(n) && n > 0 ? n : null, raw: text.slice(0, 100) };
}

export async function nseMcpBhIndexSnapshot(date: string, filter: string): Promise<CanonicalQuote | null> {
  const raw = await mcpCall<any>("NSE_MCP_BH", "get_index_snapshot", { date, filter });
  const parsed = typeof raw === "string" ? safeParse(raw) : raw;
  if (!parsed) return null;
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const row = rows[0];
  if (!row) return null;
  const name = row.index ?? row.indexName ?? row.name ?? filter;
  const canonical = standardiseSymbol(String(name), "NSE_MCP");
  return {
    exchange: "NSE",
    symbol: canonical,
    instrumentType: "INDEX",
    dataType: "QUOTE",
    name: String(name),
    ltp: num(row.close ?? row.last ?? row.closingValue ?? row.lastPrice),
    open: num(row.open ?? row.openingValue),
    high: num(row.high ?? row.dayHigh),
    low: num(row.low ?? row.dayLow),
    prevClose: num(row.previousClose ?? row.prevClose),
    volume: num(row.volume ?? row.totalTradedVolume),
    changePct: num(row.pctChange ?? row.percentChange),
    exchangeTs: parseIstTimestamp(`${date}T15:30:00+05:30`),
    receivedTs: new Date(),
    source: "NSE_MCP_BH",
    freshness: "HISTORICAL",
    isDelayed: true,
    delaySeconds: null,
    isStale: false,
    validationStatus: "PENDING",
    provenance: { tool: "get_index_snapshot", endpoint: MCP_ENDPOINTS.NSE_MCP_BH, date, rawDigest: digest(row) },
  };
}

export async function nseMcpTest(serverId: "NSE_MCP_CM" | "NSE_MCP_BH"): Promise<{ ok: boolean; detail: string; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const sess = await mcpInitialize(serverId);
    const probe = serverId === "NSE_MCP_CM"
      ? await mcpCall<any>("NSE_MCP_CM", "cm_get_index_quote", { indexName: "NIFTY 50" })
      : await nseMcpBhLtp("TCS", new Date().toISOString().slice(0, 10)).catch(() => ({ ltp: null, raw: "" }));
    const info = sess.serverInfo ? `${sess.serverInfo.name ?? "server"} v${sess.serverInfo.version ?? "?"}` : "server";
    return {
      ok: true,
      detail: `Session initialised (${info}, ${sess.tools.length} tools). Probe response received: ${JSON.stringify(probe).slice(0, 120)}`,
      latencyMs: Date.now() - t0,
    };
  } catch (e: any) {
    return { ok: false, detail: String(e?.message ?? e).slice(0, 200), latencyMs: Date.now() - t0 };
  }
}

export function nseMcpEnabled(cfg: MdConfig) {
  return resolveEnabled("NSE_MCP_CM", cfg).enabled || resolveEnabled("NSE_MCP_BH", cfg).enabled;
}

function num(v: any): number | null {
  if (v == null) return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function safeParse(s: string): any {
  try { return JSON.parse(s); } catch { return null; }
}
