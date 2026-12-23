import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runChiefDecision, getChiefDashboard, listChiefDecisions } from "@/lib/chief/chief";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const symbol = url.searchParams.get("symbol");
    if (url.searchParams.get("view") === "history") {
      const limit = Number(url.searchParams.get("limit") || 50);
      return ok({ decisions: await listChiefDecisions(symbol, limit) });
    }
    return ok(await getChiefDashboard());
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const symbol = String(body.symbol || "").toUpperCase();
    if (!symbol) return fail("BAD_REQUEST", "symbol is required", 400);
    const res = await runChiefDecision({
      symbol,
      question: body.question ? String(body.question).slice(0, 600) : undefined,
      timeframe: body.timeframe ? String(body.timeframe).slice(0, 80) : undefined,
      provider: body.provider ? String(body.provider) : undefined,
      executePaper: body.executePaper === true,
    });
    if (!res.ok) {
      const status = res.error === "INSTRUMENT_NOT_FOUND" ? 404 : res.error === "PRICE_UNAVAILABLE" ? 503 : 400;
      return fail(res.error, res.detail ?? "", status);
    }
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
