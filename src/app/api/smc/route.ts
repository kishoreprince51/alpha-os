import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { runEngine } from "@/lib/engine";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * SMC detection endpoint.
 *
 * POST { bars, instrument, exchange, timeframe, source, params? }
 *   -> runs the deterministic SMC engine (smc.detect) and returns events.
 *
 * Bars: array of { ts, open, high, low, close, volume }.
 * Each event carries: kind, direction, startTs, endTs, priceLow, priceHigh,
 * confidence, instrument, exchange, timeframe, source, detectionRules,
 * invalidation, status (confirmed/developing).
 */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const bars = Array.isArray(body.bars) ? body.bars : [];
    if (!bars.length) return fail("BAD_REQUEST", "bars array is required");
    const instrument = String(body.instrument || "").trim();
    const exchange = String(body.exchange || "").trim();
    const timeframe = String(body.timeframe || "").trim();
    const source = String(body.source || "USER").trim();

    const data = await runEngine<any>("smc.detect", {
      bars,
      instrument,
      exchange,
      timeframe,
      source,
      params: body.params ?? {},
    }, 60_000);

    const events = Array.isArray(data?.events) ? data.events : [];
    // Persist a compact summary for audit/reproducibility.
    try {
      await audit("USER", "SMC_DETECTED", "SMC", `${instrument}:${timeframe}`, `Detected ${events.length} SMC events`, {
        instrument, exchange, timeframe, source, count: events.length,
      });
    } catch { /* audit best-effort */ }

    return ok({ events, count: events.length, instrument, exchange, timeframe, source });
  } catch (e) {
    return handleError(e);
  }
}

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  // Return recent SMC-related audit entries as a lightweight listing.
  try {
    const rows = await db.auditLog.findMany({
      where: { action: "SMC_DETECTED" },
      orderBy: { ts: "desc" },
      take: 20,
    });
    return ok({ recent: rows });
  } catch (e) {
    return handleError(e);
  }
}
