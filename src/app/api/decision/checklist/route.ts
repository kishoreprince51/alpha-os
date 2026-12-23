import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runChecklist, evaluateDecision } from "@/lib/decision";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** PRE-TRADE CHECKLIST — 20 questions answered PASS/FAIL/WARNING/NOT_APPLICABLE
 * from live data. Accepts either explicit checklist inputs (desk calculator)
 * or { symbol } to assemble the inputs from a fresh decision evaluation. */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    if (body.symbol) {
      const symbol = String(body.symbol).toUpperCase();
      // policy flows into the decision too — freshness/RR/liquidity thresholds
      // are strategy-configurable (master prompt §19), never hardcoded
      const policy = body.policy && typeof body.policy === "object" ? body.policy : undefined;
      const decision = await evaluateDecision(symbol, { persist: false, decidedBy: "USER", policy });
      if (decision.verdict !== "TRADE_CANDIDATE") {
        return ok({ authorized: false, not_evaluable: true,
                    reason: decision.reasonCode, detail: decision.reason,
                    note: "checklist runs on authorized candidates; this symbol did not produce one" });
      }
      const d: any = decision.data;
      const inputs = {
        context: d.stages?.market_analysis?.context,
        regime: d.stages?.regime,
        entry_plan: d.stages?.entry_plan,
        stop_plan: d.stop_plan, target_plan: d.target_plan,
        sizing: d.sizing, rr: d.risk_reward,
        liquidity: { ok: !!d.liquidity?.ok, rejections: d.liquidity?.rejections ?? [],
                     metrics: { spread_pct: null } },
        exposure_check: d.portfolio_exposure ?? { allowed: true },
        data: { fresh: true, authorized: true },
        margin: d.margin ?? { available: null, required: d.sizing?.notional ?? null },
        execution_plan: d.execution_plan,
        event_hours: d.event_hours ?? null,
      };
      const out = await runChecklist(inputs, body.policy ?? {});
      return ok(out);
    }
    if (!body.inputs || typeof body.inputs !== "object") {
      return fail("BAD_REQUEST", "need { inputs } or { symbol }");
    }
    const out = await runChecklist(body.inputs, body.policy ?? {});
    return ok(out);
  } catch (e) {
    return handleError(e);
  }
}
