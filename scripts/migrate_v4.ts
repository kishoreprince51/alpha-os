/**
 * Investment Office v4 migration — idempotent setup + knowledge backfill.
 * Run after `bun run scripts/db_migrate.ts`:  bun run scripts/migrate_v4.ts
 *
 * Steps:
 *  1. OwnerFinancialProfile singleton (created empty on demand — never assumes
 *     a value; the owner provides the capital figure).
 *  2. AgentProfile descriptions for any new v4 responsibilities (none — the
 *     v4 features reuse the existing roster).
 *  3. CEO knowledge backfill: existing owner↔CEO conversations, noticeboard
 *     posts, committee transcripts, recommendations and manager mail are
 *     chunked and indexed into KnowledgeChunk + knowledge_fts (FTS5/BM25).
 *     Idempotent: unchanged documents are skipped by content hash.
 */
import { db, dbBoot, withSqliteRetry } from "@/lib/db";
import { backfillKnowledge, knowledgeStats } from "../src/lib/office/knowledge";

async function main() {
  // Single controlled init: PRAGMAs + WAL + FTS before any migration write.
  await dbBoot().catch((e) => { console.error("[migrate] dbBoot failed:", e?.message ?? e); process.exit(1); });
  console.log("[migrate:v4] ensuring OwnerFinancialProfile singleton…");
  const profile = await db.ownerFinancialProfile.upsert({
    where: { id: "singleton" },
    create: { id: "singleton" },
    update: {},
  });
  console.log(`[migrate:v4] profile ready (totalCapital=${profile.totalCapital ?? "unset"}, allocated=${profile.allocatedCapital}, confirmedAt=${profile.confirmedAt?.toISOString() ?? "never"})`);

  console.log("[migrate:v4] backfilling the CEO knowledge base from existing records…");
  const indexed = await backfillKnowledge();
  const entries = Object.entries(indexed).filter(([, n]) => n > 0);
  console.log(`[migrate:v4] indexed ${entries.reduce((s, [, n]) => s + n, 0)} document(s): ${entries.map(([t, n]) => `${t}:${n}`).join(", ") || "nothing new (all unchanged)"}`);

  const stats = await knowledgeStats();
  console.log(`[migrate:v4] knowledge base: ${stats.chunks} chunks, FTS rows ${stats.ftsRows} (${stats.inSync ? "in sync" : "DRIFT — re-run backfill"})`);
  console.log("[migrate:v4] by type:", JSON.stringify(stats.byType));

  console.log("[migrate:v4] done. The scheduler will create the morning assignment plan and the 17:00 IST day-end reporting chain automatically.");
  console.log("[migrate:v4] manual equivalents: POST /api/office/assignments {action:'run'} · POST /api/office/reports {action:'generate'}");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("[migrate:v4] failed:", e?.message ?? e);
    process.exit(1);
  });
