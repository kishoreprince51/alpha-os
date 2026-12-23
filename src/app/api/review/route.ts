import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { reviewTrade } from "@/lib/decision";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** POST-TRADE REVIEW — independent review of a CLOSED trade: gross/net P&L,
 * costs, R-multiple, MAE/MFE, slippage, entry/exit quality, rule-violation
 * flags. GET lists stored reviews; POST { tradeId } generates one on demand
 * (generation also runs automatically when a position fully closes). */
export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { db } = await import("@/lib/db");
    const url = new URL(req.url);
    const take = Math.min(Number(url.searchParams.get("take") || 50), 100);
    const rows = await db.tradeReview.findMany({ orderBy: { createdAt: "desc" }, take });
    return ok(rows.map((r) => ({
      ...r,
      flags: (() => { try { return JSON.parse(r.flagsJson || "[]"); } catch { return []; } })(),
      metrics: (() => { try { return JSON.parse(r.metricsJson || "{}"); } catch { return {}; } })(),
      flagsJson: undefined, metricsJson: undefined,
    })));
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const tradeId = String(body.tradeId || "");
    if (!tradeId) return fail("BAD_REQUEST", "need { tradeId }");
    const out = await reviewTrade(tradeId);
    if (!out.ok) return fail(out.error, "", 404);
    await audit("USER", "TRADE_REVIEW_REQUESTED", "TradeReview", tradeId,
      `manual post-trade review generated`, {});
    return ok(out.review);
  } catch (e) {
    return handleError(e);
  }
}
