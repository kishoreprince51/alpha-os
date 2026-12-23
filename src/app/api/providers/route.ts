import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { yahooQuote, recordProviderEvent } from "@/lib/prices";
import { audit } from "@/lib/audit";
import { runEngine } from "@/lib/engine";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const providers = await db.dataProviderStatus.findMany({ orderBy: { provider: "asc" } });
    const engine = await runEngine<any>("health", {}, 15_000).catch((e) => ({ error: e.code ?? "DOWN" }));
    return ok({
      providers: providers.map((p) => ({
        provider: p.provider, mode: p.mode, status: p.status,
        lastSuccessAt: p.lastSuccessAt, lastErrorAt: p.lastErrorAt,
        lastError: p.lastError, latencyMs: p.latencyMs, notes: p.notes,
      })),
      engine: engine?.engine_version ? { status: "UP", version: engine.engine_version, python: engine.python } : { status: "DOWN", error: engine?.error },
      freshnessRules: {
        daily: "stale if bar older than 24h; recommendations blocked when stale (audit enforced)",
        intraday: "stale if bar older than 10 minutes (displayed, not blocking in v1)",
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
    if (body.action !== "test_yahoo") return fail("UNKNOWN_ACTION", "supported: test_yahoo");
    const symbol = String(body.symbol || "RELIANCE");
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst?.yahooSymbol) return fail("NO_YAHOO_MAPPING", symbol, 404);
    const t0 = Date.now();
    try {
      const q = await yahooQuote(inst.yahooSymbol);
      await recordProviderEvent("YAHOO", true, Date.now() - t0);
      await audit("USER", "PROVIDER_TEST", "DataProviderStatus", "YAHOO",
        `Yahoo test OK for ${symbol}: ₹${q.price} (${Date.now() - t0}ms)`, {});
      return ok({ ok: true, latencyMs: Date.now() - t0, quote: q });
    } catch (e: any) {
      await recordProviderEvent("YAHOO", false, undefined, e.code ?? e.message);
      return ok({ ok: false, error: e.code ?? e.message,
        note: "Yahoo may be rate-limiting (HTTP 429) or blocked. The app degrades to MOCK data with clear labels — this is compliant behavior." });
    }
  } catch (e) {
    return handleError(e);
  }
}
