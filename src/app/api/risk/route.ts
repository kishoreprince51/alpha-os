import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
import { getRiskConfig, computeAccountState } from "@/lib/risklib";
import { capitalReport } from "@/lib/paper";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const [cfg, acct, capital, events] = await Promise.all([
      getRiskConfig(),
      computeAccountState(),
      capitalReport().catch(() => null),
      db.riskEvent.findMany({ orderBy: { ts: "desc" }, take: 30 }),
    ]);
    return ok({
      config: {
        capital: cfg.capital,
        maxRiskPerTradePct: cfg.maxRiskPerTradePct,
        dailyLossLimitPct: cfg.dailyLossLimitPct,
        weeklyDdLimitPct: cfg.weeklyDdLimitPct,
        maxSingleStockPct: cfg.maxSingleStockPct,
        maxSectorPct: cfg.maxSectorPct,
        maxOpenPositions: cfg.maxOpenPositions,
        maxDailyOrders: cfg.maxDailyOrders,
        consecutiveLossDaysHalt: cfg.consecutiveLossDaysHalt,
        minRiskReward: cfg.minRiskReward,
        eventBlockHoursBefore: cfg.eventBlockHoursBefore,
        tradingEnabled: cfg.tradingEnabled,
        leverageEnabled: cfg.leverageEnabled,
        killSwitch: cfg.killSwitch,
        killSwitchReason: cfg.killSwitchReason,
        killSwitchAt: cfg.killSwitchAt,
        updatedAt: cfg.updatedAt,
      },
      account: {
        equity: acct.equity, cash: acct.cash, marketValue: acct.marketValue,
        todayPnl: acct.todayPnl, weekPnl: acct.weekPnl,
        consecutiveLossDays: acct.consecutiveLossDays,
        dailyOrdersCount: acct.dailyOrdersCount,
        positions: acct.positions.length,
        priceUnavailable: acct.priceUnavailable,
      },
      capitalSurvival: capital,
      riskEvents: events.map((e) => ({
        id: e.id, ts: e.ts, type: e.type, severity: e.severity, message: e.message,
      })),
      note: "Config values are user-configurable; the engine enforces them deterministically. No agent can change them.",
    });
  } catch (e) {
    return handleError(e);
  }
}
