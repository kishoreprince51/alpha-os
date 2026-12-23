import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { closePosition } from "@/lib/paper";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const positions = await db.paperPosition.findMany({ include: { instrument: true } });
    return ok({
      positions: positions.map((p) => ({
        symbol: p.instrument.symbol, name: p.instrument.name,
        netQty: p.netQty, avgPrice: p.avgPrice, openedAt: p.openedAt,
      })),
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
    const symbol = String(body.symbol || "").toUpperCase();
    const reason = (body.reason || "MANUAL").toUpperCase();
    if (!symbol) return fail("BAD_REQUEST", "symbol required");
    const res = await closePosition(symbol, ["MANUAL", "TARGET", "STOP", "TIME"].includes(reason) ? reason as any : "MANUAL");
    if (!res.ok) return fail(res.error, (res as any).detail ?? "", res.error === "NO_POSITION" ? 404 : 400);
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
