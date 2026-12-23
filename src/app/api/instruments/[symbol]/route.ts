import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { getBars } from "@/lib/prices";
import { runEngine } from "@/lib/engine";
import { ok, fail, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { symbol } = await params;
    const url = new URL(req.url);
    const tf = url.searchParams.get("tf") || "1d";
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst) return fail("INSTRUMENT_NOT_FOUND", symbol, 404);
    const bars = await getBars(inst.id, tf === "1w" ? "1d" : tf, 1000);
    const barsOut = tf === "1w" ? resampleToWeekly(bars) : bars.slice(-400);
    const indicators = await runEngine<any>("indicators", { bars, timeframe: tf }, 60_000).catch((e) => ({ error: e.code }));
    const news = await db.newsItem.findMany({
      where: { instrumentId: inst.id }, orderBy: { publishedAt: "desc" }, take: 8,
    });
    return ok({
      instrument: {
        symbol: inst.symbol, name: inst.name, exchange: inst.exchange, segment: inst.segment,
        sector: inst.sector, lotSize: inst.lotSize, hasFno: inst.hasFno,
        peRatio: inst.peRatio, pbRatio: inst.pbRatio, roe: inst.roe,
        debtEquity: inst.debtEquity, epsGrowthPct: inst.epsGrowthPct,
        mcapCr: inst.mcapCr, divYieldPct: inst.divYieldPct,
        week52High: inst.week52High, week52Low: inst.week52Low,
        yahooSymbol: inst.yahooSymbol,
      },
      bars: barsOut,
      indicators: indicators?.snapshot ?? indicators,
      news: news.map((n) => ({
        headline: n.headline, source: n.source, sourceType: n.sourceType,
        publishedAt: n.publishedAt.toISOString(), sentiment: n.sentiment,
        reliability: n.reliability,
        ageHours: Math.round((Date.now() - n.publishedAt.getTime()) / 3600000),
      })),
      label: "MOCK",
    });
  } catch (e) {
    return handleError(e);
  }
}

function resampleToWeekly(bars: { ts: string; o: number; h: number; l: number; c: number; v: number }[]) {
  const map = new Map<string, any>();
  for (const b of bars) {
    const d = new Date(b.ts);
    const monday = new Date(d);
    monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const key = monday.toISOString().slice(0, 10);
    const cur = map.get(key);
    if (!cur) map.set(key, { ts: monday.toISOString(), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
    else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; cur.ts = b.ts; }
  }
  return [...map.values()].slice(-160);
}
