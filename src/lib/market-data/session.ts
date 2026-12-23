/**
 * MARKET SESSION — IST trading-session and exchange-calendar awareness.
 *
 * Timestamps are stored UTC internally and displayed in Asia/Kolkata (IST,
 * UTC+05:30). Session boundaries: 09:15–15:30 IST Mon–Fri, plus the
 * MarketHoliday table (CLOSED / SPECIAL sessions). A missing update outside
 * an active trading session must NOT be classified as stale by itself.
 */
import { db } from "@/lib/db";
import type { Exchange } from "./types";

const IST_OFFSET_MIN = 330; // UTC+05:30

export type SessionPhase = "PRE_OPEN" | "OPEN" | "POST_CLOSE" | "CLOSED" | "WEEKEND" | "HOLIDAY" | "SPECIAL";

export interface SessionInfo {
  phase: SessionPhase;
  /** IST calendar day key YYYY-MM-DD */
  dayKey: string;
  istTime: string; // HH:MM
  isTradingDay: boolean;
  note?: string;
}

/** IST minutes-since-midnight for a given instant. */
export function istMinutes(d: Date = new Date()): number {
  const t = new Date(d.getTime() + IST_OFFSET_MIN * 60_000);
  return t.getUTCHours() * 60 + t.getUTCMinutes();
}

/** IST day key, e.g. 2026-11-12 */
export function istDayKey(d: Date = new Date()): string {
  return new Date(d.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

/** IST trading-date key for a daily bar stored at IST midnight (UTC 18:30 prev day). */
export function istDateKey(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

/** Parse an IST wall-clock timestamp ("12-Nov-2026 11:49:34", "2026-11-12 12:29:28"
 * or ISO with explicit offset) → Date. Naive datetime strings are treated as
 * IST wall clock (the convention of the adopted Indian providers). */
export function parseIstTimestamp(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const s = String(raw).trim();
  // ISO form carrying an explicit offset or Z — respect it
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(s)) {
    if (/[Zz]|[+-]\d{2}:?\d{2}$/.test(s)) {
      const d = new Date(s.includes("T") ? s : s.replace(" ", "T"));
      if (!isNaN(d.getTime())) return d;
    }
    // naive "YYYY-MM-DD HH:MM:SS" → IST wall clock
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
    if (m) {
      const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - IST_OFFSET_MIN * 60_000);
      if (!isNaN(d.getTime())) return d;
    }
    const d2 = new Date(s.includes("T") ? s : s.replace(" ", "T"));
    return isNaN(d2.getTime()) ? null : d2;
  }
  // NSE form: "12-Nov-2026 11:49:34" (IST wall clock)
  const m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})$/);
  if (m) {
    const months: Record<string, number> = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
    };
    const mon = months[m[2].toLowerCase()];
    if (mon === undefined) return null;
    // Build UTC from IST wall clock
    const utcMs = Date.UTC(+m[3], mon, +m[1], +m[4], +m[5], +m[6]) - IST_OFFSET_MIN * 60_000;
    const d = new Date(utcMs);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

/** Trading-session info, honouring the holiday table. */
export async function getSessionInfo(exchange: Exchange = "NSE", now: Date = new Date()): Promise<SessionInfo> {
  const dayKey = istDayKey(now);
  const istTime = new Date(now.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(11, 16);
  const weekday = new Date(now.getTime() + IST_OFFSET_MIN * 60_000).getUTCDay();
  const mins = istMinutes(now);

  const holiday = await db.marketHoliday
    .findUnique({ where: { exchange_date: { exchange, date: dayKey } } })
    .catch(() => null);

  // Calendar entries win over the weekday rule: a holiday is closed even on a
  // weekday, and a special session (e.g. Sunday Muhurat) is open despite the weekend.
  if (holiday?.sessionType === "CLOSED") {
    return { phase: "HOLIDAY", dayKey, istTime, isTradingDay: false, note: holiday.name };
  }
  if (holiday?.sessionType === "SPECIAL") {
    // e.g. Muhurat session with custom hours
    const open = holiday.open ? hhmmToMin(holiday.open) : 1080;
    const close = holiday.close ? hhmmToMin(holiday.close) : 1200;
    const inSession = mins >= open && mins <= close;
    return { phase: inSession ? "SPECIAL" : "CLOSED", dayKey, istTime, isTradingDay: inSession, note: holiday.name };
  }
  if (weekday === 0 || weekday === 6) {
    return { phase: "WEEKEND", dayKey, istTime, isTradingDay: false };
  }
  const OPEN_MIN = 555; // 09:15 IST
  const CLOSE_MIN = 930; // 15:30 IST
  if (mins >= 480 && mins < OPEN_MIN) return { phase: "PRE_OPEN", dayKey, istTime, isTradingDay: true };
  if (mins >= OPEN_MIN && mins <= CLOSE_MIN) return { phase: "OPEN", dayKey, istTime, isTradingDay: true };
  return { phase: mins > CLOSE_MIN ? "POST_CLOSE" : "CLOSED", dayKey, istTime, isTradingDay: true };
}

function hhmmToMin(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Sync check without DB (weekends + clock only) — used by pure unit tests. */
export function isWeekendIst(now: Date = new Date()): boolean {
  const day = new Date(now.getTime() + IST_OFFSET_MIN * 60_000).getUTCDay();
  return day === 0 || day === 6;
}
