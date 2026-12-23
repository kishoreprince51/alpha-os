/**
 * Office v2 migration — adds the Kronos Forecasting Specialist to the agent
 * roster (idempotent). Run once: bun run scripts/migrate_office.ts
 */
import { db, dbBoot, withSqliteRetry } from "@/lib/db";

async function main() {
  // Single controlled init: PRAGMAs + WAL + FTS before any migration write.
  await dbBoot().catch((e) => { console.error("[migrate] dbBoot failed:", e?.message ?? e); process.exit(1); });
  await db.agentProfile.upsert({
    where: { role: "KRONOS_SPECIALIST" },
    create: {
      role: "KRONOS_SPECIALIST",
      name: "Kronos Forecasting Specialist",
      description:
        "Runs the specialised Kronos foundation model (shiyu-coder/Kronos-mini) on real OHLCV sequences to produce scenario forecasts with uncertainty bands and walk-forward validation. Reports model version, backend (KRONOS_MINI vs STATISTICAL fallback) and input timestamp range. Never presents forecasts as guaranteed prices.",
      weight: 1,
    },
    update: {},
  });
  const count = await db.agentProfile.count();
  console.log(`Agent profiles: ${count} (Kronos specialist ensured)`);
  await db.schedulerState.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", bootAt: new Date(), phase: "BOOT" },
    update: {},
  });
  await db.telegramConfig.upsert({
    where: { id: "singleton" },
    create: { id: "singleton" },
    update: {},
  });
  console.log("Scheduler + telegram singletons ensured.");
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
