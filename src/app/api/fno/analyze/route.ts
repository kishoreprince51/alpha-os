import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** F&O ANALYTICS — options strategy evaluation (payoff, portfolio Greeks,
 * APPROXIMATE margin, IV analytics, expiry risk), plus single-purpose modes:
 * mode=iv | margin | greeks | strategy (default).
 * Margin figures are labeled approximations — real SPAN needs exchange
 * scenario files; the engine refuses to pretend otherwise. */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const mode = String(body.mode || "strategy").toLowerCase();
    if (!["strategy", "iv", "margin", "greeks"].includes(mode)) {
      return fail("BAD_REQUEST", "mode must be strategy|iv|margin|greeks");
    }
    const runEngine = (await import("@/lib/engine")).runEngine;
    let out: Record<string, unknown>;
    if (mode === "iv") {
      out = await runEngine("fno.iv_stats", {
        atm_iv_history: body.atm_iv_history ?? null,
        current_atm_iv: body.current_atm_iv ?? null,
        chain: body.chain ?? null,
      }, 30_000);
    } else if (mode === "margin") {
      out = await runEngine("fno.margin", { legs: body.legs ?? [], spot: body.spot, spec: body.spec ?? {} }, 30_000);
    } else if (mode === "greeks") {
      const tYears = body.t_years != null ? Number(body.t_years)
        : (body.dte_days != null ? Number(body.dte_days) / 365 : undefined);
      out = await runEngine("fno.greeks_portfolio", {
        legs: body.legs ?? [], spot: body.spot,
        t_years: tYears,
        r: body.r ?? 0.065, ivs: body.ivs ?? null,
      }, 30_000);
    } else {
      out = await runEngine("fno.strategy", {
        strategy: String(body.strategy || ""),
        legs: body.legs ?? [], spec: body.spec ?? {},
        spot: body.spot, t_years: body.t_years, ivs: body.ivs ?? null,
        spots: body.spots ?? null, atm_iv_history: body.atm_iv_history ?? null,
        dte_days: body.dte_days != null ? Number(body.dte_days) : null,
      }, 30_000);
    }
    await audit("USER", "FNO_ANALYZED", "FnoContract", null,
      `F&O ${mode} analysis: ${body.strategy ?? "n/a"}`, {});
    return ok(out);
  } catch (e) {
    return handleError(e);
  }
}
