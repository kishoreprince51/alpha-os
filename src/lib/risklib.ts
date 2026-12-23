/** Risk glue: loads config, computes the live account state deterministically,
 *  and runs the Python risk engine on proposals. */
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { getLastLabeledPrice } from "@/lib/prices";
import { getActiveAccount, getDefaultAccount, scopeWhere, type AccountScope } from "@/lib/paper-accounts";

export async function getRiskConfig() {
  let cfg = await db.riskConfig.findUnique({ where: { id: "default" } });
  if (!cfg) cfg = await db.riskConfig.create({ data: { id: "default" } });
  return cfg;
}

export type AccountState = {
  capital: number;
  cash: number;
  equity: number;
  accountId: string | null;
  accountName: string;
  positions: Array<{
    symbol: string; sector: string; qty: number; avg: number; last: number;
    priceSource: string; stop?: number | null;
  }>;
  marketValue: number;
  unrealizedPnl: number;
  realizedToDate: number;
  todayPnl: number;
  weekPnl: number;
  consecutiveLossDays: number;
  consecutiveLossTrades: number;
  dailyOrdersCount: number;
  priceUnavailable: string[];
};

function dayLabelIST(d = new Date()): string {
  // IST trading-day label (UTC+5:30)
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

function startOfWeekIST(d = new Date()): Date {
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const dow = ist.getUTCDay(); // 0 Sun
  const mondayUtcMs = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - ((dow + 6) % 7));
  return new Date(mondayUtcMs - 5.5 * 3600 * 1000);
}

export async function computeAccountState(scope?: AccountScope): Promise<AccountState> {
  const cfg = await getRiskConfig();
  const acc: AccountScope = scope ?? await (async () => {
    const a = await getActiveAccount();
    return { accountId: a.id, isDefault: a.isDefault };
  })();
  const legacy = await getDefaultAccount();
  const isDefaultAccount = acc.accountId === legacy.id;
  // capital: the account's configured initial capital (default account mirrors
  // RiskConfig.capital unless it was explicitly configured)
  const accountRow = await db.paperAccount.findUnique({ where: { id: acc.accountId } });
  const capitalBase = accountRow?.initialCapital ?? cfg.capital;
  const posRows = await db.paperPosition.findMany({
    where: scopeWhere(acc),
    include: { instrument: true },
  });
  const positions: AccountState["positions"] = [];
  const priceUnavailable: string[] = [];
  let marketValue = 0;
  let unrealized = 0;
  for (const p of posRows) {
    const lp = await getLastLabeledPrice(p.instrumentId);
    if (!lp) {
      priceUnavailable.push(p.instrument.symbol);
      continue;
    }
    const mv = p.netQty * lp.price;
    marketValue += mv;
    unrealized += (lp.price - p.avgPrice) * p.netQty;
    positions.push({
      symbol: p.instrument.symbol,
      sector: p.instrument.sector,
      qty: p.netQty,
      avg: p.avgPrice,
      last: lp.price,
      priceSource: lp.source,
      stop: null,
    });
  }
  const realizedAgg = await db.paperTrade.aggregate({ _sum: { pnl: true }, where: scopeWhere(acc) });
  const realizedToDate = realizedAgg._sum.pnl ?? 0;
  const cash = capitalBase + realizedToDate - marketValue;
  const equity = cash + marketValue;

  // today's realized P&L
  const todayStart = new Date(Date.now() - 36 * 3600 * 1000); // conservative IST day window
  const todayRealized = await db.paperTrade.aggregate({
    _sum: { pnl: true },
    where: { exitAt: { gte: todayStart }, ...scopeWhere(acc) },
  });
  // today's unrealized move: (last − previous daily close) × qty
  let todayMark = 0;
  for (const p of positions) {
    const inst = await db.instrument.findUnique({ where: { symbol: p.symbol } });
    if (!inst) continue;
    const bars = await db.priceBar.findMany({
      where: { instrumentId: inst.id, timeframe: "1d", source: { in: ["MOCK", "KITE", "ANGEL", "UPSTOX", "TEJHQ"] } },
      orderBy: { ts: "desc" }, take: 2,
    });
    if (bars.length === 2) todayMark += (p.last - bars[1].close) * p.qty;
  }
  const todayPnl = (todayRealized._sum.pnl ?? 0) + todayMark;

  // week P&L: realized this week + mark vs week-start close
  const weekStart = startOfWeekIST();
  const weekRealized = await db.paperTrade.aggregate({
    _sum: { pnl: true },
    where: { exitAt: { gte: weekStart }, ...scopeWhere(acc) },
  });
  let weekMark = 0;
  for (const p of positions) {
    const inst = await db.instrument.findUnique({ where: { symbol: p.symbol } });
    if (!inst) continue;
    const bars = await db.priceBar.findMany({
      where: { instrumentId: inst.id, timeframe: "1d", ts: { lte: weekStart }, source: { in: ["MOCK", "KITE", "ANGEL", "UPSTOX", "TEJHQ"] } },
      orderBy: { ts: "desc" }, take: 1,
    });
    if (bars.length === 1) weekMark += (p.last - bars[0].close) * p.qty;
  }
  const weekPnl = (weekRealized._sum.pnl ?? 0) + weekMark;

  // consecutive losing days by realized pnl per day (most recent trading days)
  const trades = await db.paperTrade.findMany({
    where: scopeWhere(acc),
    orderBy: { exitAt: "desc" }, take: 200,
    select: { pnl: true, exitAt: true },
  });
  const byDay = new Map<string, number>();
  for (const t of trades) {
    const label = dayLabelIST(t.exitAt);
    byDay.set(label, (byDay.get(label) ?? 0) + t.pnl);
  }
  let consecutiveLossDays = 0;
  const labels = [...byDay.keys()].sort().reverse();
  for (const label of labels) {
    const pnl = byDay.get(label) ?? 0;
    if (pnl < 0) consecutiveLossDays += 1;
    else break;
  }

  // consecutive losing TRADES (per-trade streak for the entry circuit breaker)
  let consecutiveLossTrades = 0;
  for (const t of trades) {
    if (t.pnl < 0) consecutiveLossTrades += 1;
    else break;
  }

  const dayStart = new Date();
  const istDayLabel = dayLabelIST();
  const ordersToday = await db.paperOrder.count({
    where: { placedAt: { gte: new Date(dayStart.getTime() - 36 * 3600 * 1000) }, ...scopeWhere(acc) },
  });

  return {
    capital: capitalBase,
    cash,
    equity: Math.round(equity * 100) / 100,
    accountId: acc.accountId,
    accountName: accountRow?.name ?? "Primary Paper Account",
    positions,
    marketValue: Math.round(marketValue * 100) / 100,
    unrealizedPnl: Math.round(unrealized * 100) / 100,
    realizedToDate: Math.round(realizedToDate * 100) / 100,
    todayPnl: Math.round(todayPnl * 100) / 100,
    weekPnl: Math.round(weekPnl * 100) / 100,
    consecutiveLossDays,
    consecutiveLossTrades,
    dailyOrdersCount: ordersToday,
    priceUnavailable,
  };
}

export function configToEngine(cfg: Awaited<ReturnType<typeof getRiskConfig>>) {
  return {
    capital: cfg.capital,
    max_risk_per_trade_pct: cfg.maxRiskPerTradePct,
    daily_loss_limit_pct: cfg.dailyLossLimitPct,
    weekly_dd_limit_pct: cfg.weeklyDdLimitPct,
    max_single_stock_pct: cfg.maxSingleStockPct,
    max_sector_pct: cfg.maxSectorPct,
    max_open_positions: cfg.maxOpenPositions,
    max_daily_orders: cfg.maxDailyOrders,
    consecutive_loss_days_halt: cfg.consecutiveLossDaysHalt,
    consecutive_loss_trades_halt: cfg.consecutiveLossTradesHalt,
    max_adv_participation_pct: cfg.maxAdvParticipationPct,
    max_correlated_positions: cfg.maxCorrelatedPositions,
    max_atr_entry_pct: cfg.maxAtrEntryPct,
    gap_event_block: cfg.gapEventBlock,
    min_risk_reward: cfg.minRiskReward,
    event_block_hours_before: cfg.eventBlockHoursBefore,
    trading_enabled: cfg.tradingEnabled && !cfg.killSwitch,
    kill_switch: cfg.killSwitch,
    kill_switch_reason: cfg.killSwitchReason,
    leverage_enabled: cfg.leverageEnabled,
  };
}

export async function evaluateProposal(proposal: Record<string, unknown>) {
  const cfg = await getRiskConfig();
  const account = await computeAccountState();
  return runEngine<any>("risk.evaluate", {
    config: configToEngine(cfg),
    account: {
      equity: account.equity,
      cash: account.cash,
      positions: account.positions.map((p) => ({
        symbol: p.symbol, sector: p.sector, qty: p.qty, avg: p.avg, last: p.last,
      })),
      today_pnl: account.todayPnl,
      week_pnl: account.weekPnl,
      consecutive_loss_days: account.consecutiveLossDays,
      consecutive_loss_trades: account.consecutiveLossTrades,
      daily_orders_count: account.dailyOrdersCount,
    },
    proposal,
  }, 30_000);
}

export async function haltCheck() {
  const cfg = await getRiskConfig();
  const account = await computeAccountState();
  return runEngine<any>("risk.halt_check", {
    config: configToEngine(cfg),
    account: {
      equity: account.equity, today_pnl: account.todayPnl, week_pnl: account.weekPnl,
      consecutive_loss_days: account.consecutiveLossDays,
    },
  }, 30_000);
}
