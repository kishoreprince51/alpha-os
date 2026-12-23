/**
 * MARKET DATA ENGINEERING — Historical Data Centre (screen F).
 * GET — per-instrument dataset coverage (from the real PriceBar store with
 *       source labels), dataset inventory (ingest batches), last updates.
 * GET ?export=csv&symbol=X — export a stored series as CSV (research use,
 *       provenance header included; no redistribution licence is granted).
 * POST — trigger a manual EOD sync workflow (TejHQ, append-only).
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, requireOwner, parseStrictJson } from "@/lib/api";
// strict zod parsing replaces readJson
import { z } from "zod";
import { audit } from "@/lib/audit";
import { runEodSyncNow } from "@/lib/market-data/workflows";
import { istDateKey } from "@/lib/market-data/session";
import { tejhqStatus } from "@/lib/market-data/adapters/tejhq";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const url = new URL(req.url);

    if (url.searchParams.get("export") === "csv") {
      const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase();
      if (!symbol) return fail("BAD_REQUEST", "symbol required for export", 422);
      const inst = await db.instrument.findUnique({ where: { symbol } });
      if (!inst) return fail("INSTRUMENT_NOT_FOUND", `no instrument ${symbol}`, 404);
      const bars = await db.priceBar.findMany({
        where: { instrumentId: inst.id, timeframe: "1d" },
        orderBy: { ts: "asc" },
      });
      const lines = [
        `# Project Alpha historical export — ${symbol} (${inst.exchange})`,
        `# columns: date,open,high,low,close,volume,source`,
        `# sources are labelled per row (MOCK = seeded synthetic research data; TEJHQ = free research-permitted EOD; YAHOO = unofficial)`,
        `# exported_at=${new Date().toISOString()}`,
        `# licence: research/internal use only — no redistribution of exchange-derived data`,
        `date,open,high,low,close,volume,source`,
        ...bars.map((b) => `${istDateKey(b.ts)},${b.open},${b.high},${b.low},${b.close},${b.volume},${b.source}`),
      ];
      await audit("USER", "MD_HISTORY_EXPORT", "Instrument", inst.id, `Exported ${bars.length} bars for ${symbol}`, {});
      return new Response(lines.join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="alpha-${symbol}-daily.csv"`,
        },
      });
    }

    const [instruments, ingests, tejStatus] = await Promise.all([
      db.instrument.findMany({ select: { id: true, symbol: true, name: true, exchange: true, segment: true } }),
      db.marketDataIngest.findMany({ where: { kind: "EOD_BARS" }, orderBy: { startedAt: "desc" }, take: 15 }),
      tejhqStatus().catch(() => null),
    ]);

    const coverage: any[] = [];
    for (const inst of instruments) {
      const bars = await db.priceBar.findMany({
        where: { instrumentId: inst.id, timeframe: "1d" },
        orderBy: { ts: "asc" },
        select: { ts: true, source: true },
      });
      if (!bars.length) continue;
      const bySource: Record<string, number> = {};
      for (const b of bars) bySource[b.source] = (bySource[b.source] ?? 0) + 1;
      coverage.push({
        symbol: inst.symbol, name: inst.name, exchange: inst.exchange, segment: inst.segment,
        bars: bars.length,
        firstDate: istDateKey(bars[0].ts),
        lastDate: istDateKey(bars[bars.length - 1].ts),
        lastSource: bars[bars.length - 1].source,
        bySource,
        lastUpdate: bars[bars.length - 1].ts.toISOString(),
      });
    }
    coverage.sort((a, b) => b.bars - a.bars);

    const totalTejhq = await db.priceBar.count({ where: { source: "TEJHQ" } });
    const totalMock = await db.priceBar.count({ where: { source: "MOCK" } });

    return ok({
      coverage,
      inventory: {
        TEJHQ: { bars: totalTejhq, description: "Free research-permitted EOD (api.tejhq.dev, append-only sync)" },
        MOCK: { bars: totalMock, description: "Seeded synthetic research dataset (clearly labelled; simulator use)" },
      },
      pipeline: tejStatus
        ? { trading_date: tejStatus.trading_date, stage: tejStatus.stage, prices_published_at: tejStatus.prices_published_at }
        : { note: "TejHQ pipeline status unavailable (recorded honestly)" },
      recentIngests: ingests.map((i) => ({
        id: i.id, sourceId: i.sourceId, symbols: safeParse(i.symbolsJson),
        recordsStored: i.recordsStored, quarantined: i.quarantined,
        status: i.status, at: i.startedAt.toISOString(),
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

const historyPostSchema = z.object({
  action: z.literal("sync_eod"),
  symbols: z.array(z.string().trim().toUpperCase().regex(/^[A-Z0-9&._-]{1,20}$/)).min(1).max(500).optional(),
}).strict();

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const parsed = await parseStrictJson(req, historyPostSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const symbols = body.symbols && body.symbols.length ? body.symbols : undefined;
    const res = await runEodSyncNow("MANUAL_WEB", symbols);
    await audit("USER", "MD_EOD_SYNC_TRIGGERED", "MarketDataDepartment", null, `Manual EOD sync (${res.status})`, {});
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}

function safeParse(s: string): any {
  try { return JSON.parse(s); } catch { return []; }
}
