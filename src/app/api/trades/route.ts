import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { modifyPositionStop, managePosition } from "@/lib/decision";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** TRADE MANAGEMENT MONITOR — every open position with its plan, current stop,
 * targets, R multiple, remaining risk and time in trade. All numbers come from
 * the office ledger + labeled prices (never static demo values). */
export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { db } = await import("@/lib/db");
    const { computeAccountState } = await import("@/lib/risklib");
    const { getLastLabeledPrice } = await import("@/lib/prices");
    const { activeScope, scopeWhere } = await import("@/lib/paper-accounts");
    const scope = await activeScope();
    const acct = await computeAccountState();
    const positions = await db.paperPosition.findMany({
      where: scopeWhere(scope), include: { instrument: true }, orderBy: { openedAt: "desc" },
    });
    const rows: Array<Record<string, unknown>> = [];
    for (const p of positions) {
      const lp = await getLastLabeledPrice(p.instrumentId);
      const trail = p.trailStateJson ? JSON.parse(p.trailStateJson) : {};
      const plan = p.riskPlanJson ? safeParse(p.riskPlanJson) : null;
      const targets = p.targetsJson ? safeParse(p.targetsJson) as any[] : [];
      const price = lp?.price ?? null;
      const long = p.netQty > 0;
      const stop = trail.current_stop ?? p.stopLoss ?? null;
      const initialStop = trail.initial_stop ?? p.stopLoss ?? null;
      const initialRisk = stop && initialStop ? Math.abs((p.avgPrice) - initialStop) * Math.abs(p.netQty) : null;
      const unrealized = price ? (price - p.avgPrice) * p.netQty : null;
      const rMultiple = initialRisk && unrealized != null ? Math.round(unrealized / initialRisk * 1000) / 1000 : null;
      const riskRemaining = stop && price ? Math.abs(price - stop) * Math.abs(p.netQty) : null;
      const nextTarget = targets.find((t) => !t.hitAt) ?? null;
      rows.push({
        positionId: p.id, symbol: p.instrument.symbol, sector: p.instrument.sector,
        direction: long ? "LONG" : "SHORT", qty: Math.abs(p.netQty),
        entryPrice: p.avgPrice, currentPrice: price,
        priceLabel: lp?.label ?? "UNAVAILABLE", priceStale: lp?.stale ?? true,
        initialStop, currentStop: stop, stopKind: p.stopLossKind,
        targets, nextTarget: nextTarget ? { no: nextTarget.no, price: nextTarget.price } : null,
        unrealizedPnl: unrealized != null ? Math.round(unrealized * 100) / 100 : null,
        initialRisk: initialRisk != null ? Math.round(initialRisk * 100) / 100 : null,
        rMultiple, riskRemaining: riskRemaining != null ? Math.round(riskRemaining * 100) / 100 : null,
        beArmed: trail.be_armed ?? false, trailing: p.trailConfigJson ? safeParse(p.trailConfigJson) : null,
        timeInTradeHours: Math.round((Date.now() - p.openedAt.getTime()) / 360000) / 10,
        strategy: plan?.trade_plan?.strategy ?? plan?.strategy ?? "Paper office trade",
        entryRationale: plan?.trade_plan?.entry_trigger ?? plan?.trade_plan?.entryTrigger ?? null,
        exitConditions: { stop, targets: targets.map((t) => ({ no: t.no, price: t.price, hit: !!t.hitAt })) },
        realizedPnl: Math.round(p.realizedPnl * 100) / 100,
        openedAt: p.openedAt,
        managementPolicy: plan?.management_policy ?? null,
      });
    }
    const events = await db.tradeEvent.findMany({
      where: scope.accountId ? { OR: [{ accountId: scope.accountId }, { accountId: null }] } : {},
      orderBy: { ts: "desc" }, take: 60,
    });
    return ok({
      account: { id: acct.accountId, name: acct.accountName, equity: acct.equity, cash: acct.cash },
      positions: rows,
      recentEvents: events.map((e) => ({ ...e, oldValue: optParse(e.oldValue), newValue: optParse(e.newValue), metadata: optParse(e.metadataJson), metadataJson: undefined })),
      note: "initial risk = |entry − initial stop| × qty; R multiple = unrealized ÷ initial risk; every stop/target change is a TradeEvent",
    });
  } catch (e) {
    return handleError(e);
  }
}

/** Stop modification through the engine's no-widening gate (or run the
 * management tick for a position). */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const action = String(body.action || "STOP");
    const positionId = String(body.positionId || "");
    if (!positionId) return fail("BAD_REQUEST", "need { positionId }");
    if (action === "STOP") {
      const newStop = Number(body.newStop);
      if (!newStop || !Number.isFinite(newStop)) return fail("BAD_REQUEST", "need finite positive newStop");
      const reason = String(body.reason || "manual adjustment").slice(0, 200);
      const actor = String(body.actor || "USER");
      const out = await modifyPositionStop(positionId, newStop, reason, actor);
      if (!out.ok) return fail(out.error, (out as any).detail ?? "", 422);
      return ok(out);
    }
    if (action === "MANAGE") {
      const out = await managePosition(positionId, String(body.actor || "USER"));
      if (!out.ok) return fail(out.error, "", 422);
      return ok(out.data);
    }
    return fail("BAD_REQUEST", `unsupported action ${action}`);
  } catch (e) {
    return handleError(e);
  }
}

function safeParse(json: string | null): any | null {
  try { return json ? JSON.parse(json) : null; } catch { return null; }
}
function optParse(json: string | null): any {
  try { return json ? JSON.parse(json) : null; } catch { return json; }
}
