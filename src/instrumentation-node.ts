/**
 * Node.js-only server startup — loaded by src/instrumentation.ts ONLY when
 * process.env.NEXT_RUNTIME === "nodejs". Never import this module from
 * client code, Edge middleware (src/proxy.ts) or any file that is part of an
 * Edge/client compilation: it transitively uses Node built-ins (Prisma,
 * child_process) which do not exist in those runtimes.
 *
 * Startup order (single controlled initialization sequence):
 *   1. dbBoot()        — busy_timeout → WAL (verified) → FTS bootstrap →
 *                        core singletons. Nothing else writes until this
 *                        completes, which is what eliminated the concurrent
 *                        "database is locked" failures during startup.
 *   2. scheduler       — autonomous office delegation engine.
 *   3. Telegram poller — inbound owner↔CEO channel.
 *
 * register() deliberately does NOT await steps 1-3: Next.js awaits the
 * instrumentation hook before serving the first request, and awaiting the
 * DB boot + scheduler start delayed the first page render. The boot chain
 * still runs in strict order (each step awaits the previous one), it just
 * does so in the background while the HTTP listener comes up.
 *
 * Duplicate prevention:
 *   - __alphaInstrumented global guards dev-mode hot reload re-registration.
 *   - The scheduler is a process-global singleton; its durable workflows use
 *     idempotency keys, so even multiple dev render workers can never create
 *     two briefings for the same day.
 *   - The Telegram poller is a process-global loop and additionally claims
 *     updates exactly-once via a UNIQUE TelegramInbound row.
 *
 * Graceful shutdown: SIGINT/SIGTERM stop the scheduler and the poller and
 * disconnect Prisma, so no half-written cycle is left behind (durable
 * workflows resume on the next boot via the reconciler).
 *
 * ALPHA_AUTONOMY=off disables the scheduler (manual/diagnostic mode).
 */
const G = globalThis as unknown as {
  __alphaInstrumented?: boolean;
  __alphaShutdown?: boolean;
};

export async function registerNodeJs(): Promise<void> {
  if (G.__alphaInstrumented) return; // dev hot-reload / re-register guard
  G.__alphaInstrumented = true;

  // Auth signing key: cheap, synchronous, must exist before the first request
  // so the edge proxy can verify session cookies. Generated and appended to
  // .env when missing (existing keys are never overwritten).
  try {
    const { ensureAuthSecret } = await import("@/lib/auth-boot");
    const secretState = ensureAuthSecret();
    if (secretState.generated) {
      // PRODUCTION SAFETY (audit §6 item 12/13): a generated secret is
      // process-local in a container (the .env file is not on a persistent
      // volume), which would silently invalidate every owner session on each
      // restart. Production must ship an explicit persistent secret.
      if (process.env.NODE_ENV === "production") {
        console.error(
          "[instrumentation] FATAL: AUTH_SESSION_SECRET is not configured. " +
          "Production requires an explicit persistent secret (>= 16 chars) via the " +
          "environment or .env — refusing to start with an ephemeral generated key. " +
          "Set AUTH_SESSION_SECRET and restart."
        );
        process.exit(1);
      }
      console.warn("[instrumentation] AUTH_SESSION_SECRET was missing — generated; restart the app so the edge auth gate is fully active.");
    }
  } catch (e) {
    console.error("[instrumentation] auth secret bootstrap failed:", (e as Error).message);
  }

  // Background boot chain — strict order, logged, never blocking the HTTP
  // listener. A failure is reported honestly and retried; it is never
  // swallowed as success.
  void (async () => {
    const t0 = Date.now();
    try {
      const { dbBoot, db } = await import("@/lib/db");
      const info = await dbBoot();
      console.log(`[instrumentation] database boot completed in ${Date.now() - t0}ms (journal=${info.journalMode}, busy_timeout=${info.busyTimeoutMs}ms, fts=${info.ftsReady ? "ready" : "missing"})`);

      // Session housekeeping: delete rows that expired more than a day ago.
      try {
        const { purgeExpiredSessions } = await import("@/lib/auth-sessions");
        const purged = await purgeExpiredSessions();
        if (purged > 0) console.log(`[auth] purged ${purged} expired session(s)`);
      } catch (e) {
        console.warn("[auth] expired-session purge skipped:", (e as Error).message);
      };

      if (process.env.ALPHA_AUTONOMY === "off") {
        console.log("[office] autonomous scheduler disabled (ALPHA_AUTONOMY=off)");
      } else {
        try {
          const { startOfficeScheduler } = await import("@/lib/office/scheduler");
          await startOfficeScheduler();
        } catch (e) {
          console.error("[office] scheduler failed to start:", e);
        }
      }

      // Self-learning intelligence scheduler: exact-once trade ingestion,
      // daily/weekly/monthly reviews, controlled model training. Asynchronous
      // and never on the order path; safe to start even with an empty DB.
      try {
        const { startLearningScheduler } = await import("@/lib/learning/scheduler");
        startLearningScheduler();
      } catch (e) {
        console.error("[learning] scheduler failed to start:", e);
      }

      // Rule-scanner scheduler (Module A): only definitions with scheduleEnabled
      // run, each at most once per scheduleEveryMin. No-op with no definitions.
      try {
        const { startScanScheduler } = await import("@/lib/scanner/scheduler");
        startScanScheduler();
      } catch (e) {
        console.error("[scanner] scheduler failed to start:", e);
      }

      // Alpha 3.0: two-way Telegram (inbound poller). No-op until the owner
      // configures the bot + their user id and enables polling.
      try {
        const { startTelegramPoller } = await import("@/lib/office/tg-inbound");
        startTelegramPoller();
      } catch (e) {
        console.error("[telegram] inbound poller failed to start:", e);
      }
      try {
        const { startCompanionPoller } = await import("@/lib/companions/telegram");
        startCompanionPoller();
      } catch (e) {
        console.error("[companions] poller failed to start:", e);
      }

      // Skills Development & Enablement Manager — continuous workforce
      // schedule (daily health / weekly discovery / monthly audit / quarterly
      // review). Dedupe keys make double runs structurally impossible.
      try {
        const { startWorkforceScheduler } = await import("@/lib/skills/manager");
        startWorkforceScheduler();
        console.log("[skills] workforce scheduler started (daily health, weekly discovery, monthly audit, quarterly review)");
      } catch (e) {
        console.error("[skills] workforce scheduler failed to start:", e);
      }

      registerShutdown(db);
    } catch (e) {
      console.error("[instrumentation] database boot FAILED — background services not started:", e);
      // Retry the whole boot chain once more after 60 s (the dbBoot memo
      // clears itself on failure); honest logging, no fake success.
      setTimeout(() => { registerNodeJsRetry(); }, 60_000).unref?.();
    }
  })();
}

async function registerNodeJsRetry(): Promise<void> {
  try {
    const { dbBoot } = await import("@/lib/db");
    await dbBoot();
    console.log("[instrumentation] database boot retry SUCCEEDED — starting background services");
    if (process.env.ALPHA_AUTONOMY !== "off") {
      const { startOfficeScheduler } = await import("@/lib/office/scheduler");
      await startOfficeScheduler();
    }
    const { startTelegramPoller } = await import("@/lib/office/tg-inbound");
    startTelegramPoller();
  } catch (e) {
    console.error("[instrumentation] database boot retry failed again — run .\\setup.ps1 to repair, or check the error:", (e as Error)?.message ?? e);
  }
}

/** Graceful shutdown: stop background writers, then disconnect Prisma. */
function registerShutdown(db: { $disconnect: () => Promise<void> }): void {
  if (G.__alphaShutdown) return;
  G.__alphaShutdown = true;
  const shutdown = async (signal: string) => {
    console.log(`\n[instrumentation] ${signal} received — shutting down gracefully`);
    try {
      const { scheduler } = await import("@/lib/office/scheduler");
      scheduler().stop();
      console.log("[instrumentation] scheduler stopped");
    } catch { /* scheduler may not have started */ }
    try {
      const { stopTelegramPoller } = await import("@/lib/office/tg-inbound");
      stopTelegramPoller();
      console.log("[instrumentation] telegram poller stopped");
    } catch { /* poller may not have started */ }
    try {
      await db.$disconnect();
      console.log("[instrumentation] prisma disconnected");
    } catch { /* already gone */ }
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

registerNodeJs().catch((e) => {
  console.error("[instrumentation] node startup failed:", e);
});
