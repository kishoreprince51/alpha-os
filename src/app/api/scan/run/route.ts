import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runScan, parseJson } from "@/lib/scanner/runner";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Rule-scanner execution (Module A3/A4).
 * POST { definitionId } or { ruleset, universeFilters, params, notify }.
 * Persists a ScanRun, deduplicated ScanSignals and returns condition-level
 * evidence + data source/freshness for each matched symbol. */

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const [signals, runs] = await Promise.all([
      db.scanSignal.findMany({ orderBy: { createdAt: "desc" }, take: 60 }),
      db.scanRun.findMany({ orderBy: { ts: "desc" }, take: 10 }),
    ]);
    return ok({
      signals: signals.map((s) => ({
        id: s.id, scanId: s.scanId, scanName: s.scanName, symbol: s.symbol,
        score: s.score, alerted: s.alerted, createdAt: s.createdAt,
        evidence: parseJson(s.evidenceJson, {}),
      })),
      runs: runs.map((r) => {
        const p = parseJson(r.paramsJson, {} as any);
        return {
          id: r.id, ts: r.ts, universeSize: r.universeSize, durationMs: r.durationMs,
          status: r.status, scanId: p.scanId ?? null, scanName: p.scanName ?? null,
          matched: p.matched ?? null,
        };
      }),
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    if (!body.definitionId && !body.ruleset) {
      return fail("BAD_REQUEST", "provide definitionId or an ad-hoc ruleset");
    }
    const out = await runScan({
      definitionId: body.definitionId ? String(body.definitionId) : null,
      ruleset: body.ruleset,
      name: body.name ? String(body.name).slice(0, 80) : undefined,
      universeFilters: body.universeFilters && typeof body.universeFilters === "object" ? body.universeFilters : {},
      params: body.params && typeof body.params === "object" ? body.params : {},
      notify: body.notify === true,
      trigger: "USER",
    });
    return ok(out);
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    if (msg.startsWith("SCAN_DEFINITION_NOT_FOUND")) return fail("SCAN_DEFINITION_NOT_FOUND", msg, 404);
    if (msg.startsWith("BAD_RULESET") || msg.startsWith("NO_UNIVERSE")) return fail(msg.split(":")[0], msg, 422);
    return handleError(e);
  }
}
