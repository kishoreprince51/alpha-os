/**
 * MARKET DATA ENGINEERING — F&O Monitor (screen D).
 * Honest state first: no compliant FREE source for live option chains exists
 * (verified by research probes 2026-11-11). The endpoint reports exactly what
 * is stored (nothing, or owner-supplied/licensed data once available), the
 * gap explanation, the Greeks calculator capability (DERIVED-labelled), and
 * the disabled vendor paths that could close the gap.
 */
import { db } from "@/lib/db";
import { ok, handleError, requireOwner } from "@/lib/api";
import { computeGreeks, deriveExpiryCandidates } from "@/lib/market-data/greeks";
import { loadMdConfig, resolveEnabled } from "@/lib/market-data/config";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    // Real stored contracts (none by default; never fabricated)
    const contracts = await db.fnoContract.findMany({
      where: { isTest: false },
      orderBy: [{ underlying: "asc" }, { expiry: "asc" }],
      take: 300,
    });
    const cfg = loadMdConfig();
    const gfdl = resolveEnabled("GFDL", cfg);
    const truedata = resolveEnabled("TRUEDATA", cfg);
    const depth = resolveEnabled("MARKET_DEPTH", cfg);

    // Underlyings the desk tracks (supported indices + F&O-eligible stocks in
    // the seeded universe) — names only, no invented prices.
    const fnoStocks = await db.instrument.findMany({
      where: { hasFno: true, segment: "EQ" },
      select: { symbol: true, name: true },
      take: 50,
    });
    const underlyings = [
      ...["NIFTY", "BANKNIFTY", "FINNIFTY"].map((u) => ({ symbol: u, name: u, kind: "INDEX" as const })),
      ...fnoStocks.map((s) => ({ symbol: s.symbol, name: s.name, kind: "STOCK" as const })),
    ];

    const coverage = {
      liveOptionChain: "UNSUPPORTED",
      eodFuturesBhavcopy: "RESTRICTED",
      expiryCalendar: "DERIVED_ONLY",
      openInterest: "UNSUPPORTED",
      greeks: "DERIVED_CALCULATOR_READY",
      explanation:
        "No compliant free source provides NSE F&O chains: the NSE website API is a class-D (unauthorised automated access) pattern, official bhavcopy archives refuse datacentre clients (HTTP 403), and TejHQ's F&O tree is paid. The desk therefore shows no chain data rather than fabricated values. A licensed vendor (GFDL provides option-chain feeds) would close this gap after Owner approval and credentials.",
      vendorPaths: {
        GFDL: { enabled: gfdl.enabled, reason: gfdl.reason },
        TRUEDATA: { enabled: truedata.enabled, reason: truedata.reason },
        MARKET_DEPTH: { enabled: depth.enabled, reason: depth.reason },
      },
      derivedExpiryScheduleNote:
        "Expiry candidates below are DERIVED from the Thursday weekly convention — holiday shifts are not modelled and must be re-validated against a real chain source before any research use.",
      derivedExpiryCandidates: deriveExpiryCandidates(new Date(), 4).map((d) => d.toISOString()),
    };

    // Greeks calculator capability demonstration with clearly-labelled inputs:
    // ATM example on the latest validated NIFTY 50 quote, if one exists.
    let greeksExample: any = null;
    const nifty = await db.marketQuote.findFirst({
      where: { symbol: "NIFTY 50", validationStatus: "VALID" },
      orderBy: { updatedAt: "desc" },
    });
    if (nifty?.ltp) {
      const spot = nifty.ltp;
      const strike = Math.round(spot / 50) * 50;
      const expiry = deriveExpiryCandidates(new Date(), 1)[0];
      greeksExample = {
        note: "DERIVED example computed from the latest validated NIFTY 50 observation (not a provider chain row).",
        input: { source: nifty.sourceId, spot, strike, exchangeTs: nifty.exchangeTs?.toISOString() ?? null, receivedTs: nifty.receivedTs.toISOString() },
        result: computeGreeks({ type: "CE", spot, strike, expiry, exchangeTs: nifty.exchangeTs, volatility: null, optionPrice: null }),
      };
    }

    return ok({
      contracts: contracts.map((c) => ({
        underlying: c.underlying, instrumentType: c.instrumentType,
        expiry: c.expiry.toISOString(), strike: c.strike, lotSize: c.lotSize,
        ltp: c.ltp, openInterest: c.openInterest, oiChange: c.oiChange,
        volume: c.volume, impliedVol: c.impliedVol,
        greeks: safeParse(c.greeksJson), source: c.sourceId,
        exchangeTs: c.exchangeTs?.toISOString() ?? null, receivedTs: c.receivedTs.toISOString(),
        validationStatus: c.validationStatus,
      })),
      underlyings,
      coverage,
      greeksExample,
    });
  } catch (e) {
    return handleError(e);
  }
}

function safeParse(s: string): any {
  try { return JSON.parse(s); } catch { return {}; }
}
