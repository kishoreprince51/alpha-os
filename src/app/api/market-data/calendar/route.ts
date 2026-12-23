/**
 * MARKET DATA ENGINEERING — trading calendar API.
 * GET  — holidays + special sessions (with sources).
 * POST — owner adds/updates a calendar entry (audited; used to extend the
 *        probe-verified seed with the full exchange circular).
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { getSessionInfo } from "@/lib/market-data/session";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [rows, session] = await Promise.all([
      db.marketHoliday.findMany({ orderBy: { date: "asc" } }),
      getSessionInfo("NSE"),
    ]);
    return ok({
      session,
      entries: rows.map((r) => ({
        exchange: r.exchange, date: r.date, name: r.name, sessionType: r.sessionType,
        open: r.open, close: r.close, source: r.source,
      })),
      note: "Entries marked VERIFIED_PROBE were confirmed against live NSE services during source verification (2026-11-11/12). Owner-added entries extend the calendar; the session engine consults it before classifying anything as stale.",
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const exchange = String(body.exchange ?? "NSE").toUpperCase();
    const date = String(body.date ?? "");
    const name = String(body.name ?? "").trim();
    const sessionType = String(body.sessionType ?? "CLOSED").toUpperCase();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("BAD_REQUEST", "date must be YYYY-MM-DD", 422);
    if (!name) return fail("BAD_REQUEST", "name required", 422);
    if (!["CLOSED", "SPECIAL"].includes(sessionType)) return fail("BAD_REQUEST", "sessionType must be CLOSED | SPECIAL", 422);
    if (!["NSE", "BSE"].includes(exchange)) return fail("BAD_REQUEST", "exchange must be NSE | BSE", 422);

    const row = await db.marketHoliday.upsert({
      where: { exchange_date: { exchange, date } },
      create: {
        id: `${exchange}:${date}`, exchange, date, name, sessionType,
        open: sessionType === "SPECIAL" ? String(body.open ?? "18:15") : null,
        close: sessionType === "SPECIAL" ? String(body.close ?? "19:45") : null,
        source: "OWNER",
      },
      update: { name, sessionType, open: body.open ? String(body.open) : null, close: body.close ? String(body.close) : null, source: "OWNER" },
    });
    await audit("USER", "MD_CALENDAR_UPDATE", "MarketHoliday", row.id, `${exchange} ${date} → ${sessionType} (${name})`, {});
    return ok({ entry: { exchange, date, name, sessionType } });
  } catch (e) {
    return handleError(e);
  }
}
