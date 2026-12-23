/**
 * MARKET DATA ENGINEERING — Live Market Monitor (screen C).
 * GET  — validated quote rows with full provenance (source, exchange ts,
 *        received ts, delay, delayed/live indicator, validation status).
 * POST — trigger a manual collection cycle now (real workflow, honest result).
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, requireOwner, parseStrictJson } from "@/lib/api";
// strict zod parsing replaces readJson
import { z } from "zod";
import { audit } from "@/lib/audit";
import { selectBestQuote } from "@/lib/market-data/engine";
import { resolvePurpose, assertSourcePermitted, PermissionDeniedError } from "@/lib/market-data/entitlements";
import { purposeAllowed } from "@/lib/market-data/config";
import { runQuotesCycleNow } from "@/lib/market-data/workflows";
import { getSessionInfo } from "@/lib/market-data/session";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const search = (url.searchParams.get("q") ?? "").trim().toUpperCase();
    // ENTITLEMENT GATE (master-prompt §5): a purpose is REQUIRED and validated
    // server-side (unknown → fail closed). Default is the least-privileged
    // display purpose; every surfaced quote's source must permit it.
    let purpose;
    try {
      purpose = resolvePurpose(url.searchParams.get("purpose") ?? "DISPLAY");
    } catch (e) {
      return fail("BAD_REQUEST", String((e as Error).message), 422);
    }
    if (!purposeAllowed("INFORMATIONAL_ONLY", purpose) &&
        !purposeAllowed("RESEARCH_EOD", purpose) &&
        !purposeAllowed("UNOFFICIAL_DISPLAY", purpose) &&
        !purposeAllowed("AUTHORISED_LIVE", purpose) &&
        purpose !== "MODEL_TRAINING" && purpose !== "REDISTRIBUTION") {
      return fail("BAD_REQUEST", `purpose ${purpose} is not a valid quote purpose`, 422);
    }
    const session = await getSessionInfo("NSE");

    const rows = await db.marketQuote.findMany({
      where: search
        ? { OR: [{ symbol: { contains: search } }, { name: { contains: search } }] }
        : {},
      orderBy: { updatedAt: "desc" },
      take: 200,
    });

    // group by exchange+symbol: best source surfaced, alternatives preserved
    const byKey = new Map<string, any[]>();
    for (const r of rows) {
      const key = `${r.exchange}:${r.symbol}`;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key)!.push(r);
    }
    const instruments: any[] = [];
    for (const [key, group] of byKey) {
      const [exchange, symbol] = key.split(":");
      const best = await selectBestQuote(exchange, symbol);
      const anyValid = group.some((g) => g.validationStatus === "VALID");
      let row = best?.quote ?? group[0];
      // per-quote permission: a quote whose source does not permit the
      // requested purpose is withheld from the response (fail closed)
      let permError: string | null = null;
      if (row?.sourceId) {
        try {
          await assertSourcePermitted(row.sourceId, purpose, { actor: "API:quotes" });
        } catch (e) {
          permError = String((e as Error).message);
        }
      }
      if (permError) {
        instruments.push({ exchange, symbol, purpose,
          withheld: true, blockedReason: permError });
        continue;
      }
      instruments.push({
        exchange, symbol, purpose,
        name: row.name ?? symbol,
        instrumentType: row.instrumentType,
        ltp: row.ltp, changePct: row.changePct, volume: row.volume,
        open: row.open, high: row.high, low: row.low, prevClose: row.prevClose,
        source: row.sourceId,
        exchangeTs: row.exchangeTs?.toISOString() ?? null,
        receivedTs: row.receivedTs?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
        freshness: anyValid ? row.freshness : "UNAVAILABLE",
        isDelayed: row.isDelayed,
        delaySeconds: row.delaySeconds,
        validationStatus: row.validationStatus,
        sources: group.map((g) => ({ source: g.sourceId, freshness: g.freshness, ltp: g.ltp, updatedAt: g.updatedAt.toISOString(), validationStatus: g.validationStatus })),
      });
    }
    instruments.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));

    return ok({
      session,
      instruments,
      note: "Rows come from the validated MarketQuote store. Sources are labelled: NSE MCP quotes are delayed crawl snapshots (informational), Yahoo is unofficial/indicative. Nothing here is a certified live exchange feed.",
    });
  } catch (e) {
    return handleError(e);
  }
}

const quotesPostSchema = z.object({
  action: z.literal("refresh"),
}).strict();

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const parsed = await parseStrictJson(req, quotesPostSchema);
    if (!parsed.ok) return parsed.response;
    const res = await runQuotesCycleNow("MANUAL_WEB");
    await audit("USER", "MD_QUOTES_REFRESH", "MarketDataDepartment", null, `Manual quote cycle triggered (${res.status})`, {});
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
