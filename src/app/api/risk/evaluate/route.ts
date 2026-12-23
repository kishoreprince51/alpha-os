import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { evaluateProposal } from "@/lib/risklib";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** Dry-run risk evaluation — never places anything. Used by the Risk UI's
 *  "what-if" panel and by QA tests. */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const symbol = String(body.symbol || "").toUpperCase();
    const side = String(body.side || "BUY").toUpperCase();
    const entry = Number(body.entry);
    const stop = Number(body.stop);
    const target1 = Number(body.target1 || 0);
    if (!symbol || !["BUY", "SELL"].includes(side) || !entry || !stop) {
      return fail("BAD_REQUEST", "need { symbol, side, entry, stop, target1? }");
    }
    const { db } = await import("@/lib/db");
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst) return fail("INSTRUMENT_NOT_FOUND", symbol, 404);
    const res = await evaluateProposal({
      symbol, sector: inst.sector, side, entry, stop, target1,
      lot: inst.lotSize, event_within_hours: body.event_within_hours ?? null,
    });
    await audit("USER", "RISK_DRY_RUN", "Instrument", inst.id,
      `Dry-run ${side} ${symbol} @ ₹${entry}/SL ₹${stop} → ${res.verdict}`, {});
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
