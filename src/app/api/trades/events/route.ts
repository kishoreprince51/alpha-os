import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** TRADE EVENT TIMELINE — TRADE_CREATED → RISK_APPROVED → ENTRY → STOP_UPDATE
 * → PARTIAL_EXIT → TRAILING → FINAL_EXIT → REVIEW, with actor, old value,
 * new value and reason for every change. Filterable by symbol / order / plan. */
export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { db } = await import("@/lib/db");
    const url = new URL(req.url);
    const symbol = url.searchParams.get("symbol")?.toUpperCase();
    const orderId = url.searchParams.get("orderId");
    const planId = url.searchParams.get("planId");
    const take = Math.min(Number(url.searchParams.get("take") || 100), 300);
    if (url.searchParams.get("symbol") && !symbol) return fail("BAD_REQUEST", "bad symbol");
    const rows = await db.tradeEvent.findMany({
      where: {
        ...(symbol ? { symbol } : {}),
        ...(orderId ? { orderId } : {}),
        ...(planId ? { planId } : {}),
      },
      orderBy: { ts: "desc" },
      take,
    });
    const parse = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return s; } };
    return ok(rows.map((e) => ({
      id: e.id, symbol: e.symbol, event: e.event, actor: e.actor,
      oldValue: parse(e.oldValue), newValue: parse(e.newValue),
      reason: e.reason, metadata: parse(e.metadataJson),
      planId: e.planId, orderId: e.orderId, positionRef: e.positionRef,
      ts: e.ts,
    })));
  } catch (e) {
    return handleError(e);
  }
}
