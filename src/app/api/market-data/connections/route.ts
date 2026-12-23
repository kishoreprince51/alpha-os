import { ownerGuard } from "@/lib/auth";
/**
 * MARKET DATA ENGINEERING — API & Connection Monitor (screen G).
 * REST/WebSocket status, request counts, error rates, rate-limit warnings,
 * provider response times, reconnect events — all from MarketDataFeedEvent
 * (real telemetry recorded by the polite HTTP layer on every request).
 */
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
import { providerInterval } from "@/lib/market-data/http";
import { mcpSessionInfo } from "@/lib/market-data/mcp-client";
import { capabilityById } from "@/lib/market-data/registry";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const since = new Date(Date.now() - 24 * 3600_000);
    const [events, sources] = await Promise.all([
      db.marketDataFeedEvent.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 500 }),
      db.marketDataSource.findMany(),
    ]);

    const bySource: Record<string, {
      requests: number; ok: number; errors: number; rateLimited: number; timeouts: number;
      reconnections: number; validationRejects: number;
      avgLatencyMs: number | null; p95LatencyMs: number | null; lastEventAt: string | null;
    }> = {};
    for (const e of events) {
      const s = (bySource[e.sourceId] ??= {
        requests: 0, ok: 0, errors: 0, rateLimited: 0, timeouts: 0,
        reconnections: 0, validationRejects: 0, avgLatencyMs: null, p95LatencyMs: null, lastEventAt: null,
      });
      s.requests++;
      if (e.kind === "REQUEST_OK") s.ok++;
      if (e.kind === "REQUEST_ERROR") s.errors++;
      if (e.kind === "RATE_LIMITED") s.rateLimited++;
      if (e.kind === "TIMEOUT") s.timeouts++;
      if (e.kind === "RECONNECT") s.reconnections++;
      if (e.kind === "VALIDATION_REJECT") s.validationRejects++;
      if (s.lastEventAt == null || e.createdAt.toISOString() > s.lastEventAt) s.lastEventAt = e.createdAt.toISOString();
    }
    for (const [id, s] of Object.entries(bySource)) {
      const latencies = events.filter((e) => e.sourceId === id && e.latencyMs != null).map((e) => e.latencyMs!);
      if (latencies.length) {
        s.avgLatencyMs = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
        const sorted = [...latencies].sort((a, b) => a - b);
        s.p95LatencyMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
      }
    }

    const providerStatus = sources.map((src) => {
      const cap = capabilityById(src.id);
      return {
        id: src.id, name: src.name,
        transport: cap?.transport ?? [],
        enabled: src.enabled,
        integrationStatus: src.integrationStatus,
        minIntervalMs: providerInterval(src.id),
        healthScore: src.healthScore,
        rateLimitNote: src.rateLimitNote,
        stats: bySource[src.id] ?? null,
        wsConnected: null as boolean | null, // no WebSocket provider is active in the free tier — reported honestly
      };
    });

    return ok({
      windowHours: 24,
      providers: providerStatus,
      recentEvents: events.slice(0, 100).map((e) => ({
        id: e.id, sourceId: e.sourceId, kind: e.kind, endpoint: e.endpoint,
        status: e.status, latencyMs: e.latencyMs, detail: e.detail, at: e.createdAt.toISOString(),
      })),
      mcpSessions: mcpSessionInfo(),
      note: "WebSocket providers (TrueData/GFDL/market depth) are disabled in the zero-budget configuration — their connection state is reported as not-applicable rather than simulated. All REST/JSON-RPC telemetry comes from real outbound requests.",
    });
  } catch (e) {
    return handleError(e);
  }
}
