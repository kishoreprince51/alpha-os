/**
 * NSE MCP CLIENT — JSON-RPC 2.0 over Streamable HTTP for the official NSE
 * MCP services (https://www.nseindia.com/nse-mcp):
 *   bhavcopy/cm → mcp.nseindia.in/bhavcopy/cm/mcp  (EOD, informational only)
 *   cmmkt       → mcp.nseindia.in/cmmkt/mcp        (near-real-time delayed, informational only)
 *
 * Sessions are initialised once and reused (Mcp-Session-Id); responses may be
 * plain JSON or SSE-framed — both are parsed. Requests are spaced ≥1.1 s by
 * the polite rate limiter. Every call records telemetry. Informational-only
 * enforcement happens in the adapters/engine, never bypassed here.
 */
import { politeFetch, recordFeedEvent } from "./http";

const PROTOCOL_VERSION = "2025-03-26";
const CLIENT_INFO = { name: "project-alpha-market-data-dept", version: "1.0.0" };

export const MCP_ENDPOINTS = {
  NSE_MCP_BH: process.env.NSE_MCP_BH_URL || "https://mcp.nseindia.in/bhavcopy/cm/mcp",
  NSE_MCP_CM: process.env.NSE_MCP_CM_URL || "https://mcp.nseindia.in/cmmkt/mcp",
} as const;

export type McpServerId = keyof typeof MCP_ENDPOINTS;

interface McpSession {
  serverId: string;
  sessionId: string | null;
  serverInfo: any;
  tools: string[];
  initialisedAt: number;
  lastUsedAt: number;
}

const G = globalThis as unknown as { __mdMcpSessions?: Map<string, McpSession> };
const sessions: Map<string, McpSession> = (G.__mdMcpSessions ??= new Map());

function parseSseOrJson(text: string): any[] {
  const events: any[] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("data:")) {
      const chunk = line.slice(5).trim();
      if (!chunk) continue;
      try { events.push(JSON.parse(chunk)); } catch { /* skip */ }
    }
  }
  if (events.length) return events;
  try { return [JSON.parse(text)]; } catch { return []; }
}

async function rpc(
  serverId: McpServerId,
  payload: Record<string, unknown>,
  useSession: boolean,
): Promise<{ messages: any[]; sessionId: string | null; latencyMs: number }> {
  const url = MCP_ENDPOINTS[serverId];
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
  };
  const sess = sessions.get(serverId);
  if (useSession && sess?.sessionId) headers["Mcp-Session-Id"] = sess.sessionId;
  const res = await politeFetch(serverId, url, { method: "POST", headers, body: JSON.stringify(payload), timeoutMs: 25_000, retries: 1 });
  const messages = parseSseOrJson(res.text);
  return { messages, sessionId: sess?.sessionId ?? null, latencyMs: res.latencyMs };
}

/** Initialise (or reuse) an MCP session for a server. */
export async function mcpInitialize(serverId: McpServerId): Promise<McpSession> {
  const existing = sessions.get(serverId);
  if (existing && Date.now() - existing.initialisedAt < 30 * 60_000) return existing;

  const url = MCP_ENDPOINTS[serverId];
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
  };
  const t0 = Date.now();
  const res = await fetch(url, {
    method: "POST",
    headers: { "User-Agent": "ProjectAlpha-MarketDataDept/1.0 (polite research client)", ...headers },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
    }),
    signal: AbortSignal.timeout(25_000),
  });
  // enforce spacing for this provider
  const text = await res.text();
  if (!res.ok) {
    await recordFeedEvent(serverId, "REQUEST_ERROR", { endpoint: url, status: res.status, latencyMs: Date.now() - t0, detail: "initialize failed" });
    throw new Error(`MCP_INIT_FAILED: HTTP ${res.status}`);
  }
  const sessionId = res.headers.get("Mcp-Session-Id") || res.headers.get("mcp-session-id") || null;
  const messages = parseSseOrJson(text);
  const initMsg = messages.find((m) => m?.id === 1 && m?.result);
  await recordFeedEvent(serverId, "REQUEST_OK", { endpoint: url, status: res.status, latencyMs: Date.now() - t0, detail: "initialize" });

  const sess: McpSession = {
    serverId,
    sessionId,
    serverInfo: initMsg?.result?.serverInfo ?? null,
    tools: [],
    initialisedAt: Date.now(),
    lastUsedAt: Date.now(),
  };
  sessions.set(serverId, sess);

  // notifications/initialized (fire-and-forget, still spaced)
  await rpc(serverId, { jsonrpc: "2.0", method: "notifications/initialized" }, true).catch(() => {});

  // tools/list
  try {
    const tl = await rpc(serverId, { jsonrpc: "2.0", id: 2, method: "tools/list" }, true);
    for (const m of tl.messages) {
      if (m?.id === 2 && m?.result?.tools) sess.tools = m.result.tools.map((t: any) => t.name);
    }
  } catch {
    /* tool listing is best-effort; calls will still work */
  }
  return sess;
}

/** Call an MCP tool. Returns the parsed content (JSON-in-text handled). */
export async function mcpCall<T = any>(serverId: McpServerId, tool: string, args: Record<string, unknown>): Promise<T> {
  const sess = await mcpInitialize(serverId);
  const { messages, latencyMs } = await rpc(serverId, {
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: { name: tool, arguments: args },
  }, true);
  sess.lastUsedAt = Date.now();
  for (const m of messages) {
    if (m?.id === 3) {
      if (m.error) throw new Error(`MCP_TOOL_ERROR: ${JSON.stringify(m.error).slice(0, 200)}`);
      const result = m.result ?? {};
      if (result.isError) {
        const text = Array.isArray(result.content) ? result.content.map((c: any) => c?.text ?? "").join(" ") : String(result.content ?? "");
        throw new Error(`MCP_TOOL_IS_ERROR: ${text.slice(0, 200)}`);
      }
      let parsed: any = result.content;
      if (Array.isArray(result.content)) {
        const joined = result.content.map((c: any) => c?.text ?? "").join("");
        try { parsed = JSON.parse(joined); } catch { parsed = joined; }
      } else if (typeof result.content === "string") {
        try { parsed = JSON.parse(result.content); } catch { /* keep string */ }
      }
      return parsed as T;
    }
  }
  throw new Error(`MCP_NO_RESULT for ${tool} (${latencyMs}ms)`);
}

export function mcpSessionInfo() {
  return [...sessions.values()].map((s) => ({
    serverId: s.serverId, sessionId: s.sessionId ? `${s.sessionId.slice(0, 8)}…` : null,
    tools: s.tools.length, initialisedAt: new Date(s.initialisedAt).toISOString(),
  }));
}
