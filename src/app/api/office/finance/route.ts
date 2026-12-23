import { ownerGuard } from "@/lib/auth";
/**
 * INVESTMENT OFFICE v4 — Owner Financials.
 * GET  : the owner's real capital profile (never-assumed values stay null),
 *        capital change history, and whether the CEO will ask about capital today.
 * POST : { action: "update", ...fields } | { action: "confirm", amount? } —
 *        every change is logged (CapitalChangeLog), audited, knowledge-indexed
 *        (owner-private) and synced into the budget gate.
 */
import { ok, fail, handleError, readJson } from "@/lib/api";
import {
  getFinanceProfile, updateFinanceProfile, confirmCapital,
  maybeCapitalCheckin, capitalHistory,
} from "@/lib/finance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const [profile, history] = await Promise.all([getFinanceProfile(), capitalHistory(30)]);
    return ok({
      profile,
      history,
      policy: {
        staleDaysLimit: 14,
        note: "Paper-trading balances are SIMULATED and reported separately. The office never assumes a financial value the owner did not provide.",
      },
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
    const action = String(body.action ?? "");

    if (action === "confirm") {
      const amount = body.amount == null || body.amount === "" ? undefined : Number(body.amount);
      if (amount != null && !Number.isFinite(amount)) return fail("BAD_VALUE", "amount must be a number");
      const profile = await confirmCapital("WEB", amount);
      return ok({ profile, confirmed: true });
    }

    if (action === "update") {
      const allowed = [
        "totalCapital", "investmentHorizon", "riskTolerance", "preferredStyle",
        "maxPortfolioExposurePct", "targetReturnPct", "maxDrawdownPct", "notes",
      ] as const;
      const patch: Record<string, unknown> = {};
      for (const k of allowed) if (body[k] !== undefined) patch[k] = body[k];
      if (!Object.keys(patch).length) return fail("BAD_VALUE", `no recognised fields — allowed: ${allowed.join(", ")}`);
      const profile = await updateFinanceProfile(patch, "WEB", { confirmCapital: !!body.confirmCapital });
      return ok({ profile, updated: true });
    }

    if (action === "checkin_preview") {
      // What the CEO would ask the owner today (does not mark it as asked).
      const p = await getFinanceProfile();
      const staleDays = p.staleDays;
      const willAsk = p.totalCapital == null || staleDays == null || staleDays > 14;
      return ok({
        willAsk,
        reason: p.totalCapital == null ? "NO_FIGURE_ON_RECORD" : staleDays == null ? "NEVER_CONFIRMED" : staleDays > 14 ? "STALE" : "CURRENT",
        staleDays,
      });
    }

    if (action === "ask_now") {
      // Manual trigger of the daily capital check-in (same once-per-day guard).
      const question = await maybeCapitalCheckin();
      return ok({ asked: !!question, question });
    }

    return fail("BAD_ACTION", "expected update | confirm | checkin_preview | ask_now");
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    if (msg.startsWith("BAD_VALUE")) return fail("BAD_VALUE", msg.slice(9));
    return handleError(e);
  }
}
