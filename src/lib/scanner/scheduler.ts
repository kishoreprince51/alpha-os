/**
 * Rule-scanner background scheduler (Module A — scheduled scans).
 *
 * Process-global singleton, 60 s tick. Only definitions with
 * `scheduleEnabled = true` are considered, and each runs at most once per
 * `scheduleEveryMin`. Execution goes through the same runScan() service as
 * on-demand scans. Safe no-op when there are no scheduled definitions.
 */
import "server-only";
import { db } from "@/lib/db";
import { runScan } from "./runner";

const G = globalThis as any;

export function startScanScheduler() {
  if (G.__alphaScanScheduler) return;
  let busy = false;
  G.__alphaScanScheduler = setInterval(async () => {
    if (busy) return;
    if (process.env.ALPHA_AUTONOMY === "off") return;
    busy = true;
    try {
      const defs = await db.scanDefinition.findMany({
        where: { scheduleEnabled: true },
        orderBy: { updatedAt: "asc" },
        take: 10,
      });
      const now = Date.now();
      for (const d of defs) {
        const everyMs = Math.max(5, d.scheduleEveryMin || 60) * 60_000;
        const due = !d.lastRunAt || now - d.lastRunAt.getTime() >= everyMs;
        if (!due) continue;
        try {
          await runScan({ definitionId: d.id, trigger: "SCHEDULER" });
          console.log(`[scanner] scheduled scan ran: ${d.name} v${d.version}`);
        } catch (e) {
          const msg = String((e as Error)?.message ?? e).slice(0, 200);
          console.error(`[scanner] scheduled scan failed (${d.name}): ${msg}`);
          await db.scanDefinition.update({
            where: { id: d.id },
            data: { lastRunAt: new Date(), lastStatus: `FAILED: ${msg}` },
          }).catch(() => {});
        }
      }
    } catch (e) {
      console.error("[scanner] scheduler tick failed:", String((e as Error)?.message ?? e).slice(0, 200));
    } finally {
      busy = false;
    }
  }, 60_000);
  G.__alphaScanScheduler.unref?.();
  console.log("[scanner] rule-scan scheduler started (60s tick; only scheduled definitions run)");
}
