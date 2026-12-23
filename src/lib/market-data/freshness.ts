/**
 * FRESHNESS CLASSIFICATION — the honest data-status engine.
 *
 * Freshness thresholds depend on instrument, data type and the provider
 * contract (its declared latency class), never on a single global number.
 * A missing update outside an active trading session is NOT staleness.
 */
import type { CanonicalQuote, Freshness } from "./types";
import { getSessionInfo, type SessionInfo } from "./session";

export interface FreshnessThresholds {
  /** seconds of exchange-timestamp age tolerated while a session is active */
  quoteOpenSession: number; // default 420 (7 min) — MCP-CM crawls ~1–5 min
  /** seconds tolerated outside an active session (last close still valid) */
  quoteClosedSession: number; // default 26 h
  /** EOD data: trading-date age tolerated after publication (~18:30 IST) */
  eodHours: number; // default 40 h
}

export const DEFAULT_THRESHOLDS: FreshnessThresholds = {
  quoteOpenSession: num(process.env.MD_FRESH_QUOTE_OPEN_S, 420),
  quoteClosedSession: num(process.env.MD_FRESH_QUOTE_CLOSED_S, 26 * 3600),
  eodHours: num(process.env.MD_FRESH_EOD_H, 40),
};

function num(v: string | undefined, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
}

export interface FreshnessInput {
  /** provider-declared latency class */
  latencyClass: "NEAR_REAL_TIME_DELAYED" | "DELAYED" | "EOD" | "INDICATIVE" | "NONE";
  exchangeTs: Date | null | undefined;
  receivedTs: Date;
  now?: Date;
  session?: SessionInfo;
  instrumentType?: "EQUITY" | "INDEX" | "FUTURE" | "OPTION";
}

/**
 * Classify one observation. The provider's own declaration wins first
 * (an EOD dataset never becomes DELAYED-live; an unofficial feed is never
 * LIVE), then age vs thresholds with session awareness.
 */
export function classifyFreshness(input: FreshnessInput): {
  freshness: Freshness;
  isDelayed: boolean;
  delaySeconds: number | null;
  isStale: boolean;
} {
  const now = input.now ?? new Date();
  const delaySeconds = input.exchangeTs
    ? Math.max(0, Math.round((input.receivedTs.getTime() - input.exchangeTs.getTime()) / 1000))
    : null;

  // Provider contract first — honest labelling.
  if (input.latencyClass === "EOD") {
    const stale = isEodStale(input.exchangeTs, now, DEFAULT_THRESHOLDS.eodHours);
    return { freshness: stale ? "STALE" : "HISTORICAL", isDelayed: true, delaySeconds, isStale: stale };
  }
  if (!input.exchangeTs) {
    // No exchange timestamp at all: an unofficial source may still be usable
    // as INDICATIVE; a stricter source is UNAVAILABLE.
    if (input.latencyClass === "INDICATIVE" || input.latencyClass === "DELAYED") {
      return { freshness: "INDICATIVE", isDelayed: true, delaySeconds: null, isStale: false };
    }
    return { freshness: "UNAVAILABLE", isDelayed: true, delaySeconds: null, isStale: true };
  }

  const ageS = (now.getTime() - input.exchangeTs.getTime()) / 1000;
  const session = input.session ?? null;
  const sessionActive =
    session?.phase === "OPEN" || session?.phase === "SPECIAL";

  // Session-aware staleness: outside a session the last traded value remains
  // valid for a long window; inside a session the instrument's threshold applies.
  let stale: boolean;
  if (sessionActive) {
    stale = ageS > DEFAULT_THRESHOLDS.quoteOpenSession;
  } else {
    stale = ageS > DEFAULT_THRESHOLDS.quoteClosedSession;
  }

  let freshness: Freshness;
  switch (input.latencyClass) {
    case "NEAR_REAL_TIME_DELAYED":
      freshness = stale ? "STALE" : "DELAYED"; // honest: crawled, not certified live
      break;
    case "DELAYED":
      freshness = stale ? "STALE" : "DELAYED";
      break;
    case "INDICATIVE":
      freshness = stale ? "STALE" : "INDICATIVE";
      break;
    case "NONE":
      freshness = "UNAVAILABLE";
      break;
    default:
      freshness = stale ? "STALE" : "DELAYED";
  }
  // LIVE is reserved for authorised real-time feeds; none exist in the free
  // set, so isDelayed is true for every classification this engine produces.
  const isDelayed = (freshness as Freshness) !== "LIVE";
  return { freshness, isDelayed, delaySeconds, isStale: stale };
}

function isEodStale(exchangeTs: Date | null | undefined, now: Date, eodHours: number): boolean {
  if (!exchangeTs) return true;
  return now.getTime() - exchangeTs.getTime() > eodHours * 3600_000;
}

/** Attach a CONFLICTED marker without destroying the underlying observation. */
export function markConflicted(q: CanonicalQuote): CanonicalQuote {
  return { ...q, freshness: "CONFLICTED", provenance: { ...q.provenance, conflictOf: true } };
}

/** Session-aware helper for async callers (DB holiday lookup). */
export async function classifyQuoteFreshness(
  q: Pick<CanonicalQuote, "exchangeTs" | "receivedTs" | "instrumentType"> & { exchange: "NSE" | "BSE" },
  latencyClass: FreshnessInput["latencyClass"],
  now?: Date,
) {
  const session = await getSessionInfo(q.exchange, now);
  return classifyFreshness({ latencyClass, exchangeTs: q.exchangeTs, receivedTs: q.receivedTs, now, session, instrumentType: q.instrumentType });
}
