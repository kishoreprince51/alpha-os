import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    // PaperTrade stores instrumentId without a Prisma relation — resolve symbols manually
    const trades = await db.paperTrade.findMany({
      orderBy: { exitAt: "desc" }, take: 100,
    });
    const instIds = [...new Set(trades.map((t) => t.instrumentId))];
    const insts = await db.instrument.findMany({
      where: { id: { in: instIds } }, select: { id: true, symbol: true, name: true },
    });
    const instById = new Map(insts.map((i) => [i.id, i]));
    const wins = trades.filter((t) => t.pnl > 0).length;
    const losses = trades.filter((t) => t.pnl <= 0).length;
    const grossWin = trades.filter((t) => t.pnl > 0).reduce((a, t) => a + t.pnl, 0);
    const grossLoss = Math.abs(trades.filter((t) => t.pnl < 0).reduce((a, t) => a + t.pnl, 0));
    return ok({
      journal: trades.map((t) => ({
        id: t.id, symbol: instById.get(t.instrumentId)?.symbol ?? t.instrumentId, side: t.side, qty: t.qty,
        entryPrice: t.entryPrice, exitPrice: t.exitPrice, pnl: t.pnl,
        charges: t.charges, exitReason: t.exitReason, entryAt: t.entryAt,
        exitAt: t.exitAt, forensics: t.forensicsJson ? JSON.parse(t.forensicsJson) : null,
      })),
      stats: {
        total: trades.length, wins, losses,
        winRate: trades.length ? Math.round((wins / trades.length) * 1000) / 10 : null,
        profitFactor: grossLoss > 0 ? Math.round((grossWin / grossLoss) * 100) / 100 : null,
        netPnl: Math.round(trades.reduce((a, t) => a + t.pnl, 0) * 100) / 100,
        totalCharges: Math.round(trades.reduce((a, t) => a + t.charges, 0) * 100) / 100,
      },
      notice: "SIMULATED trade journal — statistics describe the paper engine only and do NOT predict live results.",
    });
  } catch (e) {
    return handleError(e);
  }
}
