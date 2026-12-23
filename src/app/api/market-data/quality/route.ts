/**
 * MARKET DATA ENGINEERING — Data Quality Centre (screen E).
 * GET  — quarantine records, quality reports, rule failure counts, rates.
 * POST — run a fresh validation sweep now (real report on real stored data).
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, requireOwner, parseStrictJson } from "@/lib/api";
// strict zod parsing replaces readJson
import { z } from "zod";
import { startTask, endTask } from "@/lib/office/store";
import { runQualityReport } from "@/lib/market-data/engine";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const since24h = new Date(Date.now() - 24 * 3600_000);
    const [quarantine, reports, quotes, feedEvents] = await Promise.all([
      db.marketDataQuarantine.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
      db.marketDataQualityReport.findMany({ orderBy: { runTs: "desc" }, take: 20 }),
      db.marketQuote.findMany({}),
      db.marketDataFeedEvent.findMany({ where: { createdAt: { gte: since24h } } }),
    ]);

    const ruleCounts: Record<string, number> = {};
    for (const q of quarantine.slice(0, 100)) ruleCounts[q.reason] = (ruleCounts[q.reason] ?? 0) + 1;

    const bySource: Record<string, { total: number; valid: number; stale: number; conflicted: number; quarantined: number }> = {};
    for (const q of quotes) {
      const s = (bySource[q.sourceId] ??= { total: 0, valid: 0, stale: 0, conflicted: 0, quarantined: 0 });
      s.total++;
      if (q.validationStatus === "VALID") s.valid++;
      if (q.freshness === "STALE") s.stale++;
      if (q.freshness === "CONFLICTED") s.conflicted++;
    }
    const quarantinedBySource: Record<string, number> = {};
    for (const q of quarantine) quarantinedBySource[q.sourceId] = (quarantinedBySource[q.sourceId] ?? 0) + 1;
    for (const [k, v] of Object.entries(quarantinedBySource)) {
      (bySource[k] ??= { total: 0, valid: 0, stale: 0, conflicted: 0, quarantined: 0 }).quarantined = v;
    }

    const lastReport = reports[0] ?? null;
    return ok({
      quarantine: quarantine.map((q) => ({
        id: q.id, sourceId: q.sourceId, exchange: q.exchange, symbol: q.symbol,
        dataType: q.dataType, reason: q.reason, detail: q.detail,
        data: safeParse(q.dataJson), at: q.createdAt.toISOString(),
        resolvedAt: q.resolvedAt?.toISOString() ?? null, resolution: q.resolution,
      })),
      reports: reports.map((r) => ({
        id: r.id, runTs: r.runTs.toISOString(), windowHours: r.windowHours,
        checked: r.checked, passed: r.passed, quarantined: r.quarantined,
        conflicts: r.conflicts, staleRecords: r.staleRecords,
        successRate: r.successRate, failures: safeParse(r.failuresJson), notes: r.notes,
      })),
      bySource,
      ruleCounts,
      validationEvents24h: {
        rejectionEvents: feedEvents.filter((e) => e.kind === "VALIDATION_REJECT").length,
        conflicts: feedEvents.filter((e) => e.detail?.startsWith("conflict on")).length,
      },
      summary: lastReport
        ? { successRate: lastReport.successRate, quarantined: lastReport.quarantined, checked: lastReport.checked }
        : null,
    });
  } catch (e) {
    return handleError(e);
  }
}

const qualityPostSchema = z.object({
  action: z.literal("run_report"),
  windowHours: z.number().int().min(1).max(720).optional(),
}).strict();

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const parsed = await parseStrictJson(req, qualityPostSchema);
    if (!parsed.ok) return parsed.response;
    const t = await startTask("DATA_VALIDATION_AGENT", "VALIDATION_RUN", "Manual data-quality report");
    const report = await runQualityReport(Number(parsed.data.windowHours) || 24);
    await endTask(t.id, "COMPLETED", { successRate: report.successRate });
    return ok({ report: { id: report.id, successRate: report.successRate, quarantined: report.quarantined, checked: report.checked } });
  } catch (e) {
    return handleError(e);
  }
}

function safeParse(s: string): any {
  try { return JSON.parse(s); } catch { return {}; }
}
