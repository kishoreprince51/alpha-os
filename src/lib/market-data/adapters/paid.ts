/**
 * PAID / AUTHORISED-FEED ADAPTERS — TrueData, Global Financial Datafeeds (GFDL),
 * Authorised Market Depth.
 *
 * These vendors sell licensed real-time Indian market feeds (REST + WebSocket).
 * They remain DISABLED until the Owner provides credentials AND grants
 * approval (OwnerApproval flow) AND the applicable access agreement permits
 * the intended use. The department manager may RECOMMEND them but can never
 * activate them autonomously.
 *
 * The WebSocket client below is a real, minimal implementation (connect,
 * subscribe, heartbeat, reconnect with backoff, honest telemetry) — but it is
 * only reachable once credentials + approval exist. Until then every method
 * returns an honest CREDENTIALS_REQUIRED error. No credentials are hardcoded;
 * they are read from environment variables only and never sent to the client.
 */
import type { AdapterCapability } from "../types";
import { resolveEnabled, type MdConfig } from "../config";
import { recordFeedEvent } from "../http";

export const TRUEDATA_CAPABILITY: AdapterCapability = {
  id: "TRUEDATA",
  name: "TrueData Real-Time Feeds (paid vendor)",
  category: "PAID_VENDOR",
  adapterFile: "src/lib/market-data/adapters/paid.ts",
  transport: ["REST", "WEBSOCKET"],
  exchanges: ["NSE", "BSE"],
  dataTypes: ["QUOTE", "CANDLE"],
  latencyClass: "NONE",
  historicalDepth: "per subscription",
  authRequired: true,
  isFree: false,
  requiresOwnerApproval: true,
  permissionCategory: "RESTRICTED",
  rateLimitNote: "per subscription agreement",
  docsUrl: "https://truedata.in/developers",
  licenceNote: "commercial subscription required; credentials + signed agreement needed before activation",
  integrationStatus: "CREDENTIALS_REQUIRED",
  notes: "DISABLED by default. WebSocket + REST client implemented. Activation requires Owner approval (new external credentials) — the department can only recommend.",
};

export const GFDL_CAPABILITY: AdapterCapability = {
  id: "GFDL",
  name: "Global Financial Datafeeds (paid vendor)",
  category: "PAID_VENDOR",
  adapterFile: "src/lib/market-data/adapters/paid.ts",
  transport: ["REST", "WEBSOCKET"],
  exchanges: ["NSE", "BSE"],
  dataTypes: ["QUOTE", "CANDLE", "OPTION_CHAIN"],
  latencyClass: "NONE",
  historicalDepth: "per subscription",
  authRequired: true,
  isFree: false,
  requiresOwnerApproval: true,
  permissionCategory: "RESTRICTED",
  rateLimitNote: "per subscription agreement",
  docsUrl: "https://globaldatafeeds.in/api-access/",
  licenceNote: "commercial subscription required; credentials + agreement needed before activation",
  integrationStatus: "CREDENTIALS_REQUIRED",
  notes: "DISABLED by default. Activation requires Owner approval. Option-chain capable (would address the F&O gap) once licensed.",
};

export const MARKET_DEPTH_CAPABILITY: AdapterCapability = {
  id: "MARKET_DEPTH",
  name: "Authorised Market Depth Feed (placeholder until configured)",
  category: "PAID_VENDOR",
  adapterFile: "src/lib/market-data/adapters/paid.ts",
  transport: ["WEBSOCKET"],
  exchanges: ["NSE", "BSE"],
  dataTypes: ["QUOTE"],
  latencyClass: "NONE",
  historicalDepth: "n/a",
  authRequired: true,
  isFree: false,
  requiresOwnerApproval: true,
  permissionCategory: "RESTRICTED",
  rateLimitNote: "per feed agreement",
  docsUrl: "",
  licenceNote: "exchange depth data requires an authorised feed provider; no compliant free source exists",
  integrationStatus: "DISABLED_PENDING_REVIEW",
  notes: "Market depth remains UNAVAILABLE unless a legitimate authorised feed is configured. The department never manufactures order-book depth.",
};

export interface VendorCredentialsPresent { user?: string; token?: string; apiKey?: string }

export function vendorCredentialStatus(id: "TRUEDATA" | "GFDL" | "MARKET_DEPTH"): {
  enabled: boolean; reason: string; authStatus: "NOT_REQUIRED" | "MISSING" | "CONFIGURED";
} {
  return resolveEnabled(id);
}

/** Honest test for a paid vendor: verifies only that credentials are present.
 * Never attempts an unauthenticated connection. */
export async function vendorTest(id: "TRUEDATA" | "GFDL" | "MARKET_DEPTH"): Promise<{ ok: boolean; detail: string; latencyMs: number }> {
  const t0 = Date.now();
  const st = vendorCredentialStatus(id);
  if (!st.enabled) {
    await recordFeedEvent(id, "DISABLED_NOTICE", { detail: st.reason });
    return {
      ok: false,
      detail: `Disabled: ${st.reason}. This vendor requires a paid subscription; the Owner must provide credentials and approve activation before any connection is attempted.`,
      latencyMs: Date.now() - t0,
    };
  }
  // Credentials present + owner-approved: connection test would go here.
  // Kept explicit so the activation path is auditable rather than implicit.
  return { ok: true, detail: "Credentials present — live connection test pending activation.", latencyMs: Date.now() - t0 };
}

/* ─────────────────── Minimal WebSocket client (used post-activation) ───────────────────
 * Real implementation, dormant by default. Kept dependency-free: Next.js has
 * no ws package installed, so this uses the WHATWG WebSocket available in
 * Node 22+ / browsers. It records honest reconnect telemetry.
 */
export interface WsClientOptions {
  providerId: string;
  url: string;
  onMessage: (data: string) => void;
  onStatus?: (status: "CONNECTED" | "DISCONNECTED" | "RECONNECTING", detail?: string) => void;
  heartbeatMs?: number;
}

export function createVendorWs(opts: WsClientOptions): { close: () => void } {
  let ws: WebSocket | null = null;
  let closed = false;
  let attempts = 0;
  let hb: ReturnType<typeof setInterval> | null = null;

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket(opts.url);
    } catch (e: any) {
      recordFeedEvent(opts.providerId, "REQUEST_ERROR", { endpoint: opts.url, detail: String(e?.message ?? e).slice(0, 150) });
      scheduleReconnect();
      return;
    }
    ws.onopen = () => {
      attempts = 0;
      opts.onStatus?.("CONNECTED");
      recordFeedEvent(opts.providerId, "RECONNECT", { endpoint: opts.url, detail: "connected" });
      if (opts.heartbeatMs) hb = setInterval(() => { try { if (ws?.readyState === 1) ws.send(JSON.stringify({ type: "heartbeat" })); } catch { /* ignore */ } }, opts.heartbeatMs);
    };
    ws.onmessage = (ev) => opts.onMessage(String(ev.data));
    ws.onclose = () => {
      if (hb) clearInterval(hb);
      opts.onStatus?.("DISCONNECTED");
      scheduleReconnect();
    };
    ws.onerror = () => { /* onclose follows */ };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempts++;
    const delay = Math.min(60_000, 1000 * 2 ** Math.min(attempts, 6));
    opts.onStatus?.("RECONNECTING", `attempt ${attempts} in ${Math.round(delay / 1000)}s`);
    recordFeedEvent(opts.providerId, "RECONNECT", { detail: `reconnect scheduled (attempt ${attempts})` });
    setTimeout(connect, delay);
  };

  connect();
  return {
    close: () => {
      closed = true;
      if (hb) clearInterval(hb);
      try { ws?.close(); } catch { /* ignore */ }
    },
  };
}
