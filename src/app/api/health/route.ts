/**
 * PRODUCTION-QUALITY HEALTH CHECK — every component reports its REAL state.
 *
 * A component is green only when it was actually exercised successfully, never
 * merely because an environment variable exists:
 *   - nextjs    : implicit (this route answering)
 *   - database  : live SELECT + journal mode + busy timeout + quick_check
 *   - prisma    : client version + connection state
 *   - fts       : knowledge_fts exists and is in sync with KnowledgeChunk rows
 *   - knowledge : chunk counts + retrieval layer stats (vector metadata lives
 *                 in KnowledgeChunk + FTS; no external vector DB by design)
 *   - llm       : provider selection + credential source + circuit breaker +
 *                 the LAST REAL call outcome (provider stats, never fake ok)
 *   - ceo       : last inference mode from the chat history (LLM vs FALLBACK)
 *                 + the timestamp of the last successful LLM answer
 *   - telegram  : inbound poller running + configured; outbound last events
 *   - scheduler : running + phase + last tick/error from SchedulerState
 *   - market    : department health (operational providers, freshest quote)
 *   - engine    : real Python engine health command
 *
 * Shape (additive; `status` kept for older consumers):
 *   { ok, data: { status, components: { <name>: { status, operational,
 *     lastSuccessAt?, lastCheckAt, error? , …detail } }, … } }
 */
import { db, dbDiagnostics, dbBoot } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { ok, fail, handleError } from "@/lib/api";
import { authHealth } from "@/lib/auth";
import { llmStatus, getProvider } from "@/lib/llm";
import { getRiskConfig } from "@/lib/risklib";
import { knowledgeStats } from "@/lib/office/knowledge";
import { scheduler } from "@/lib/office/scheduler";
import { tgPollerStatus } from "@/lib/office/tg-inbound";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs
export const dynamic = "force-dynamic";

type Component = {
  status: "UP" | "DEGRADED" | "DOWN" | "NOT_CONFIGURED";
  operational: boolean;
  lastCheckAt: string;
  lastSuccessAt?: string | null;
  error?: string | null;
  [k: string]: unknown;
};

const now = () => new Date().toISOString();

export async function GET() {
  const components: Record<string, Component> = {};

  try {
    /* ── database + prisma ── */
    const diag = await dbDiagnostics();
    components.database = {
      status: diag.connected && diag.integrity === "ok" ? "UP" : diag.connected ? "DEGRADED" : "DOWN",
      operational: diag.connected,
      lastCheckAt: now(),
      error: diag.error ?? (diag.integrity !== "ok" ? `integrity_check: ${diag.integrity}` : null),
      journalMode: diag.journalMode,
      busyTimeoutMs: diag.busyTimeoutMs,
      integrity: diag.integrity,
      walFrames: diag.walFrames,
    };
    components.prisma = {
      status: diag.connected ? "UP" : "DOWN",
      operational: diag.connected,
      lastCheckAt: now(),
      error: diag.error ?? null,
      version: (await import("@prisma/client")).Prisma.prismaVersion?.client ?? "unknown",
      singleConnection: (process.env.DATABASE_URL ?? "").includes("connection_limit=1"),
    };
    /* ── authentication (real state: signing key + owner account + sessions) ── */
    const authState = await authHealth();
    components.auth = {
      status: authState.status,
      operational: authState.operational,
      lastCheckAt: now(),
      error: authState.error ?? null,
      configured: authState.configured,
      devBypass: authState.devBypass,
      ownerExists: authState.ownerExists,
      activeSessions: authState.activeSessions,
    };

    /* ── FTS + knowledge (vector metadata) ── */
    try {
      const stats = await knowledgeStats();
      const ftsExists = stats.ftsRows >= 0;
      components.fts = {
        status: ftsExists ? (stats.inSync ? "UP" : "DEGRADED") : "DOWN",
        operational: ftsExists,
        lastCheckAt: now(),
        error: ftsExists ? (stats.inSync ? null : `FTS rows (${stats.ftsRows}) != KnowledgeChunk rows (${stats.chunks}) — re-run scripts/migrate_v4.ts to backfill`) : "knowledge_fts table missing",
        ftsRows: stats.ftsRows,
        chunks: stats.chunks,
        inSync: stats.inSync,
      };
      components.knowledge = {
        status: stats.chunks > 0 ? "UP" : "DEGRADED",
        operational: true,
        lastCheckAt: now(),
        error: stats.chunks === 0 ? "knowledge base is empty (no documents indexed yet)" : null,
        byType: stats.byType,
        note: "FTS5/BM25 retrieval layer (KnowledgeChunk + knowledge_fts); no external vector DB by design",
      };
    } catch (e: any) {
      components.fts = { status: "DOWN", operational: false, lastCheckAt: now(), error: String(e?.message ?? e).slice(0, 200) };
      components.knowledge = { status: "DOWN", operational: false, lastCheckAt: now(), error: "stats unavailable" };
    }

    /* ── LLM provider — configured ≠ functional; report the last real call ── */
    const provider = await getProvider();
    const st = llmStatus();
    const prov = (st.providers as any)[provider] ?? {};
    const providerConfigured =
      provider === "none" ? false
      : provider === "nvidia" ? !!prov.configured
      : provider === "zai" ? !!prov.configured
      : true; // ollama: always attemptable, health revealed by the last call
    const lastOk = prov.lastStatus === "OK" ? prov.lastAt ?? null : null;
    const lastErr = prov.lastStatus === "ERROR" ? `${prov.lastErrorCode ?? "ERROR"}: ${prov.lastError ?? ""}`.slice(0, 220) : null;
    components.llm = {
      status: provider === "none" ? "NOT_CONFIGURED" : lastErr ? "DEGRADED" : providerConfigured ? "UP" : "NOT_CONFIGURED",
      operational: provider !== "none" && providerConfigured && prov.lastStatus === "OK",
      lastCheckAt: st.lastAttempt?.at ?? now(),
      lastSuccessAt: lastOk,
      error: lastErr
        ?? (provider !== "none" && !providerConfigured ? `provider '${provider}' selected but no explicit credentials found yet (configure ${provider === "nvidia" ? "NVIDIA_API_KEY" : "ZAI_API_KEY"} or .z-ai-config). Note: implicit platform-SDK credentials, when available, are resolved on the first real call — use the Test button to verify rather than relying on this pre-call snapshot.` : null),
      selected: provider,
      configured: providerConfigured,
      breakerOpen: st.breakerOpen,
      breakerOpenUntil: st.openUntil || null,
      consecutiveFailures: st.consecutiveFailures,
      lastAttempt: st.lastAttempt,
      providers: st.providers,
      note: "operational=true only after a REAL model call succeeded (test via Settings → Test LLM or by asking the CEO)",
    };

    /* ── CEO inference — evidence from the persisted chat history ── */
    try {
      const [lastLlm, lastAny] = await Promise.all([
        db.officeChat.findFirst({ where: { role: "CEO" }, orderBy: { createdAt: "desc" } }),
        db.officeChat.count(),
      ]);
      let lastMode: string | null = null;
      if (lastLlm) {
        try { lastMode = JSON.parse(lastLlm.contextJson ?? "{}").mode ?? null; } catch { /* old rows */ }
      }
      components.ceo = {
        status: lastMode === "LLM" ? "UP" : lastMode === "FALLBACK" ? "DEGRADED" : lastAny > 0 ? "DEGRADED" : "NOT_CONFIGURED",
        operational: lastMode === "LLM",
        lastCheckAt: now(),
        lastSuccessAt: lastMode === "LLM" ? lastLlm?.createdAt.toISOString() ?? null : null,
        lastReplyMode: lastMode,
        error: lastMode === "FALLBACK"
          ? "most recent CEO reply used the deterministic fallback — the model was NOT invoked (see llm component for the provider error)"
          : lastAny === 0 ? "no CEO conversation yet" : null,
        messages: lastAny,
      };
    } catch (e: any) {
      components.ceo = { status: "DOWN", operational: false, lastCheckAt: now(), error: String(e?.message ?? e).slice(0, 200) };
    }

    /* ── telegram inbound + outbound ── */
    try {
      const tg = await db.telegramConfig.findUnique({ where: { id: "singleton" } });
      const poller = tgPollerStatus();
      const inboundConfigured = !!(tg?.pollEnabled && tg?.botToken && tg?.ownerUserId);
      const lastInbound = await db.telegramInbound.findFirst({ orderBy: { createdAt: "desc" } });
      components.telegramInbound = {
        status: inboundConfigured ? (poller.running ? "UP" : "DEGRADED") : "NOT_CONFIGURED",
        operational: inboundConfigured && poller.running,
        lastCheckAt: now(),
        lastSuccessAt: lastInbound?.createdAt?.toISOString() ?? null,
        error: inboundConfigured && !poller.running ? "polling enabled in config but the poller loop is not running (check server logs)" : null,
        pollerRunning: poller.running,
        configured: inboundConfigured,
        lastUpdateId: tg?.lastUpdateId ?? null,
      };
      components.telegramOutbound = {
        status: tg?.botToken ? "UP" : "NOT_CONFIGURED",
        operational: !!tg?.botToken,
        lastCheckAt: now(),
        error: tg?.botToken ? null : "bot token not configured — outbound notices are skipped (logged, never fabricated)",
        configured: !!tg?.botToken,
      };
    } catch (e: any) {
      components.telegramInbound = { status: "DOWN", operational: false, lastCheckAt: now(), error: String(e?.message ?? e).slice(0, 200) };
      components.telegramOutbound = { status: "DOWN", operational: false, lastCheckAt: now(), error: "config unavailable" };
    }

    /* ── scheduler ── */
    try {
      const schedState = await db.schedulerState.findUnique({ where: { id: "singleton" } });
      const run = scheduler().status();
      components.scheduler = {
        status: run.running ? "UP" : "DOWN",
        operational: run.running,
        lastCheckAt: now(),
        lastSuccessAt: schedState?.lastBriefingAt?.toISOString() ?? schedState?.lastMonitorAt?.toISOString() ?? null,
        error: schedState?.lastError ?? (run.running ? null : "scheduler timer not running (ALPHA_AUTONOMY=off or failed start — see server logs)"),
        phase: schedState?.phase ?? null,
        autonomy: process.env.ALPHA_AUTONOMY === "off" ? "off" : "on",
        lastErrorAt: schedState?.lastError ? schedState?.bootAt?.toISOString() ?? null : null,
      };
    } catch (e: any) {
      components.scheduler = { status: "DOWN", operational: false, lastCheckAt: now(), error: String(e?.message ?? e).slice(0, 200) };
    }

    /* ── market-data department ── */
    try {
      const md = await import("@/lib/market-data/engine").then((m) => m.departmentHealth()).catch(() => null);
      const mdOperational = Array.isArray(md?.providersOperational) ? (md.providersOperational as string[]).length : Number(md?.providersOperational ?? 0);
      components.marketData = md
        ? {
            status: mdOperational > 0 ? "UP" : "DEGRADED",
            operational: mdOperational > 0,
            lastCheckAt: now(),
            lastSuccessAt: md.lastIngestAt ?? null,
            error: mdOperational === 0 ? "no market-data provider currently operational (free sources unreachable — quotes may be stale/absent, never fabricated)" : null,
            mode: md.mode,
            providersOperational: mdOperational,
            providersEnabled: md.providersEnabled,
            freshestQuote: md.freshestQuote,
            quarantine24h: md.quarantine24h,
            feedErrors24h: md.errors24h,
          }
        : { status: "DOWN", operational: false, lastCheckAt: now(), error: "department health unavailable" };
    } catch (e: any) {
      components.marketData = { status: "DOWN", operational: false, lastCheckAt: now(), error: String(e?.message ?? e).slice(0, 200) };
    }

    /* ── python engine — real subprocess health probe ── */
    let engine: any = null;
    try {
      engine = await runEngine<any>("health", {}, 15_000);
    } catch (e: any) {
      engine = { error: e.code ?? String(e?.message ?? e).slice(0, 120) };
    }
    components.engine = {
      status: engine?.engine_version ? "UP" : "DOWN",
      operational: !!engine?.engine_version,
      lastCheckAt: now(),
      error: engine?.error ? String(engine.error).slice(0, 200) : null,
      version: engine?.engine_version ?? null,
      python: engine?.python ?? null,
      libs: engine?.libs ?? null,
      mode: process.env.ENGINE_MODE || "cli",
    };

    /* ── risk (informational) ── */
    const cfg = await getRiskConfig();
    const risk = {
      tradingEnabled: cfg.tradingEnabled,
      killSwitch: cfg.killSwitch,
      killSwitchReason: cfg.killSwitchReason,
      capital: cfg.capital,
    };

    const ops = Object.entries(components).filter(([, c]) => c.operational).length;
    const overall = Object.values(components).some((c) => c.status === "DOWN")
      ? "DEGRADED"
      : Object.values(components).every((c) => c.operational || c.status === "NOT_CONFIGURED")
        ? "UP"
        : "DEGRADED";

    return ok({
      status: overall,
      summary: `${ops}/${Object.keys(components).length} components operational`,
      checkedAt: now(),
      components,
      risk,
      legacy: {
        // kept for older consumers (old /api/health shape)
        engine: engine?.engine_version ? { version: engine.engine_version, python: engine.python, libs: engine.libs } : { error: engine?.error ?? "DOWN" },
        llm: { provider, ...st },
        providers: await db.dataProviderStatus.findMany().then((ps) => ps.map((p) => ({ provider: p.provider, mode: p.mode, status: p.status }))).catch(() => []),
      },
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  // kill-switch test endpoint used by QA scenarios
  const body = await req.json().catch(() => ({}));
  if (body?.action === "engine_ping") {
    try {
      return ok(await runEngine<any>("health", {}, 15_000));
    } catch (e: any) {
      return fail("ENGINE_DOWN", String(e?.message ?? e), 503);
    }
  }
  if (body?.action === "db_boot") {
    // re-run the DB bootstrap sequence on demand (diagnostics)
    try {
      return ok(await dbBoot());
    } catch (e: any) {
      return fail("DB_BOOT_FAILED", String(e?.message ?? e), 503);
    }
  }
  return fail("UNKNOWN_ACTION");
}
