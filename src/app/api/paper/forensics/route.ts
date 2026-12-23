import { ownerGuard } from "@/lib/auth";
/** Loss analysis & forensics — aggregate classification of losing trades
 * (and strengths of winners) from the journal + engine forensics. */
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { runEngine } from "@/lib/engine";
import { activeScope, scopeWhere } from "@/lib/paper-accounts";
export const runtime = "nodejs";

function classifyLoss(t: any, forensics: any, thesis: any): string {
  if (t.exitReason === "GAP_STOP") return "GAP_RISK";
  if (t.exitReason === "STOP") {
    if (forensics?.cost_analysis?.slippage_rs > 0 && Math.abs(t.pnl) > 0 && forensics?.cost_analysis?.cost_drag_pct > 20) return "EXECUTION_COST";
    if (forensics?.expected_vs_actual?.entry_deviation > 1.0) return "ENTRY_TIMING";
    return "STOP_HIT";
  }
  if (t.exitReason === "TRAILING_STOP") return "TRAIL_GAVE_BACK";
  if (t.exitReason === "TIME") return "TIME_EXIT";
  if (t.exitReason === "MANUAL") return "MANUAL_DISCRETION";
  if (forensics?.thesis_check === "THESIS_FAILED") return "THESIS_FAILED";
  if (forensics?.data_quality === "STALE") return "DATA_QUALITY";
  return thesis?.recommendation ? "COMMITTEE_MISS" : "OTHER";
}

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const window = url.searchParams.get("window") ?? "all"; // day | week | month | all
    const since = window === "day" ? new Date(Date.now() - 36 * 3600 * 1000)
      : window === "week" ? new Date(Date.now() - 8 * 86400_000)
      : window === "month" ? new Date(Date.now() - 31 * 86400_000)
      : new Date(0);
    const scope = await activeScope();
    const trades = await db.paperTrade.findMany({
      where: { exitAt: { gte: since }, ...scopeWhere(scope) },
      orderBy: { exitAt: "desc" }, take: 500,
    });
    if (!trades.length) {
      return fail("NO_TRADES", `No closed paper trades in the '${window}' window — the forensics engine needs real simulated trades to analyse.`, 404);
    }
    const insts = await db.instrument.findMany({
      where: { id: { in: [...new Set(trades.map((t) => t.instrumentId))] } },
      select: { id: true, symbol: true, sector: true },
    });
    const instById = new Map(insts.map((i) => [i.id, i]));
    const losses = trades.filter((t) => t.pnl < 0);
    const wins = trades.filter((t) => t.pnl > 0);
    const byClass: Record<string, number> = {};
    const bySector: Record<string, { n: number; pnl: number }> = {};
    const rows = losses.map((t) => {
      const forensics = t.forensicsJson ? JSON.parse(t.forensicsJson) : null;
      const cls = classifyLoss(t, forensics, t.thesisJson ? JSON.parse(t.thesisJson) : null);
      byClass[cls] = (byClass[cls] ?? 0) + 1;
      const inst = instById.get(t.instrumentId);
      const sec = inst?.sector ?? "?";
      bySector[sec] = { n: (bySector[sec]?.n ?? 0) + 1, pnl: (bySector[sec]?.pnl ?? 0) + t.pnl };
      return {
        id: t.id, symbol: inst?.symbol ?? "?", side: t.side, qty: t.qty,
        entry: t.entryPrice, exit: t.exitPrice, pnl: t.pnl, charges: t.charges,
        slippageRs: t.slippageRs, exitReason: t.exitReason, partialNo: t.partialNo,
        exitAt: t.exitAt, lossClass: cls,
        entryDeviation: forensics?.expected_vs_actual?.entry_deviation ?? null,
        thesisCheck: forensics?.thesis_check ?? null,
        findings: forensics?.findings ?? [],
      };
    });
    // recurring-mistake ranking
    const recurring = Object.entries(byClass).sort((a, b) => b[1] - a[1]).map(([cls, n]) => ({
      class: cls, count: n,
      guidance: RECURRING_GUIDANCE[cls] ?? "Review the trade journal entry and its forensic findings.",
    }));
    // winner strengths
    const winStats = {
      n: wins.length, totalPnl: Math.round(wins.reduce((s, w) => s + w.pnl, 0) * 100) / 100,
      byExitReason: wins.reduce((m: any, w) => { m[w.exitReason] = (m[w.exitReason] ?? 0) + 1; return m; }, {}),
      bestSymbol: [...wins].sort((a, b) => b.pnl - a.pnl)[0] ? instById.get([...wins].sort((a, b) => b.pnl - a.pnl)[0].instrumentId)?.symbol ?? null : null,
    };
    const totals = {
      trades: trades.length, losses: losses.length, winRate: Math.round(wins.length / trades.length * 1000) / 10,
      netPnl: Math.round(trades.reduce((s, t) => s + t.pnl, 0) * 100) / 100,
      totalCharges: Math.round(trades.reduce((s, t) => s + t.charges, 0) * 100) / 100,
      totalSlippage: Math.round(trades.reduce((s, t) => s + t.slippageRs, 0) * 100) / 100,
      worstTrade: (() => {
        const w = [...losses].sort((a, b) => a.pnl - b.pnl)[0];
        return w ? { symbol: instById.get(w.instrumentId)?.symbol ?? "?", pnl: w.pnl, reason: w.exitReason } : null;
      })(),
    };
    return ok({
      window, totals, lossClasses: byClass, bySector, recurring,
      losses: rows.slice(0, 100), winnerStrengths: winStats,
      guardrails: [
        "AI agents can never increase risk or change strategies after losses — strategy modifications require backtesting evidence and owner approval.",
        "Classification is deterministic (exit reason + forensic fields); no LLM invents causes.",
      ],
    });
  } catch (e) {
    return handleError(e);
  }
}

const RECURRING_GUIDANCE: Record<string, string> = {
  GAP_RISK: "Gaps through stops are unavoidable — reduce position size before events, or skip names with imminent high-impact calendar items.",
  STOP_HIT: "Stops doing their job. Check whether the stop distance fits the instrument's ATR (too tight = noise-triggered).",
  TRAIL_GAVE_BACK: "Trailing stop locked profit then gave some back — consider a wider trail multiplier or partial booking at T1.",
  ENTRY_TIMING: "Entries deviated from the committee's reference zone — require the committee entry-zone check before sizing.",
  EXECUTION_COST: "Charges+slippage ate the edge — prefer wider targets or fewer, larger (risk-capped) trades.",
  THESIS_FAILED: "The original thesis broke — review committee evidence quality for this pattern.",
  MANUAL_DISCRETION: "Manual exits realised losses — document discretionary rules before entering.",
  TIME_EXIT: "Time-based exits on stale setups — verify the setup still matches its stated horizon.",
  COMMITTEE_MISS: "Committee recommendation failed — feed this outcome back into the department evidence trail.",
  DATA_QUALITY: "Decisions were made on weak data — the NO_TRADE rule must win over the urge to act.",
  OTHER: "Unclassified — inspect the forensic JSON for this trade.",
};
