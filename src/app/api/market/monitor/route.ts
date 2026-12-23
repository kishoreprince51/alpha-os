import { db } from "@/lib/db";
import { getBars, mockTick, yahooQuote, recordProviderEvent } from "@/lib/prices";
import { ok, fail, handleError, requireOwner, parseStrictJson } from "@/lib/api";
import { z } from "zod";
// readJson replaced by strict zod parsing
import { audit } from "@/lib/audit";
import { runEngine } from "@/lib/engine";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const watchSetting = await db.setting.findUnique({ where: { key: "watchlist" } });
    const symbols: string[] = JSON.parse(watchSetting?.value ?? '["RELIANCE","TCS","HDFCBANK","INFY","TATAMOTORS","SBIN"]');
    const indices = ["NIFTY50", "BANKNIFTY", "INDIAVIX"];
    const all = [...new Set([...symbols, ...indices])];
    const instruments = await db.instrument.findMany({ where: { symbol: { in: all } } });
    const minuteKey = new Date().toISOString().slice(0, 16); // per-minute deterministic tick
    const rows: any[] = [];
    for (const inst of instruments) {
      const bars = await db.priceBar.findMany({
        where: { instrumentId: inst.id, timeframe: "1d", source: { in: ["MOCK", "KITE", "ANGEL", "UPSTOX", "TEJHQ"] } },
        orderBy: { ts: "desc" }, take: 2,
      });
      if (!bars.length) {
        rows.push({ symbol: inst.symbol, name: inst.name, status: "DATA UNAVAILABLE", source: null, label: null });
        continue;
      }
      const last = bars[0];
      const prevClose = bars[1]?.close ?? last.open;
      const tick = mockTick(inst.symbol, last.close, minuteKey);
      const isIdx = inst.segment === "INDEX";
      rows.push({
        symbol: inst.symbol,
        name: inst.name,
        sector: inst.sector,
        price: tick.price,
        basePrice: last.close,
        prevClose,
        changePct: Math.round(((tick.price - prevClose) / prevClose) * 10000) / 100,
        dayHigh: last.high,
        dayLow: last.low,
        source: "MOCK",
        label: "MOCK",
        simulatedTicks: true,
        barTs: last.ts.toISOString(),
        ts: new Date().toISOString(),
      });
    }
    return ok({
      rows: rows.filter((r) => !["INDIAVIX"].includes(r.symbol)),
      vix: rows.find((r) => r.symbol === "INDIAVIX") ?? null,
      marketStatus: marketStatus(),
      note: "Simulated ticks around the last seeded MOCK close — this is NOT a market feed.",
    });
  } catch (e) {
    return handleError(e);
  }
}

/** POST: refresh UNOFFICIAL Yahoo quotes for one instrument (informational). */
const monitorPostSchema = z.object({
  symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9&._-]{1,20}$/),
}).strict();

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const parsed = await parseStrictJson(req, monitorPostSchema);
    if (!parsed.ok) return parsed.response;
    const symbol = parsed.data.symbol;
    if (!symbol) return fail("BAD_REQUEST", "symbol required");
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst?.yahooSymbol) return fail("NO_YAHOO_MAPPING", "no unofficial Yahoo mapping for this instrument", 404);
    const t0 = Date.now();
    try {
      const q = await yahooQuote(inst.yahooSymbol);
      await recordProviderEvent("YAHOO", true, Date.now() - t0);
      await audit("SYSTEM", "YAHOO_QUOTE_FETCHED", "Instrument", inst.id,
        `UNOFFICIAL quote ₹${q.price} for ${inst.symbol}`, { price: q.price });
      return ok({ ...q, instrument: inst.symbol, usage: "INFORMATIONAL ONLY — never used for orders or valuation" });
    } catch (e: any) {
      await recordProviderEvent("YAHOO", false, undefined, e.code ?? e.message);
      return fail("DATA_SOURCE_UNAVAILABLE", `Yahoo returned ${e.code ?? e.message} — showing DATA UNAVAILABLE`, 503);
    }
  } catch (e) {
    return handleError(e);
  }
}

function marketStatus() {
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  const day = ist.getUTCDay();
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const isWeekend = day === 0 || day === 6;
  const open = mins >= 555 && mins <= 930; // 09:15–15:30 IST
  return { session: isWeekend ? "WEEKEND_CLOSED" : open ? "OPEN" : mins < 555 ? "PRE_OPEN" : "CLOSED", istTime: ist.toISOString().slice(11, 16), note: "Simulated market clock — trades do not execute outside session in the monitor either way." };
}
