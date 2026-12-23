import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { computeAccountState } from "@/lib/risklib";
import { db } from "@/lib/db";
import { createSnapshot, checkExitTriggers } from "@/lib/paper";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const acct = await computeAccountState();
    const snapshots = await db.portfolioSnapshot.findMany({ orderBy: { ts: "desc" }, take: 30 });
    const posRows = await db.paperPosition.findMany({ include: { instrument: { select: { symbol: true } } } });
    const bySymbol = new Map(posRows.map((p) => [p.instrument.symbol, p]));
    const positions = acct.positions.map((p) => {
      const row = bySymbol.get(p.symbol);
      return {
        symbol: p.symbol, sector: p.sector, qty: p.qty, avgPrice: p.avg, last: p.last,
        marketValue: Math.round(p.qty * p.last * 100) / 100,
        unrealizedPnl: Math.round((p.last - p.avg) * p.qty * 100) / 100,
        priceSource: p.priceSource,
        stopLoss: row?.stopLoss ?? null,
        stopLossKind: row?.stopLossKind ?? null,
        trail: row?.trailConfigJson ? JSON.parse(row.trailConfigJson) : null,
      };
    });
    return ok({
      account: {
        accountId: acct.accountId,
        accountName: acct.accountName,
        capital: acct.capital,
        cash: Math.round(acct.cash * 100) / 100,
        marketValue: acct.marketValue,
        equity: acct.equity,
        realizedToDate: acct.realizedToDate,
        unrealizedPnl: acct.unrealizedPnl,
        todayPnl: acct.todayPnl,
        weekPnl: acct.weekPnl,
        consecutiveLossDays: acct.consecutiveLossDays,
        consecutiveLossTrades: acct.consecutiveLossTrades,
        priceUnavailable: acct.priceUnavailable,
      },
      positions,
      equityCurve: snapshots.reverse().map((s) => ({
        ts: s.ts.toISOString(), totalValue: s.totalValue, dayPnl: s.dayPnl,
      })),
      label: "SIMULATED — paper account, never real money",
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    // also evaluates SL/TP triggers on labeled prices before snapshotting
    const ev = await checkExitTriggers();
    await createSnapshot();
    return ok({ triggersEvaluated: ev.triggers });
  } catch (e) {
    return handleError(e);
  }
}
