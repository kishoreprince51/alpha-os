/**
 * MARKET DATA ENGINEERING — INTERNAL CONSUMPTION INTERFACE (department §8).
 *
 * The documented data API every other Project Alpha department must use.
 * NEVER direct adapter access. Enforces the permission matrix per
 * (provider × purpose): informational-only data cannot reach recommendation
 * evidence; unofficial data never reaches order pricing; nothing feeds
 * training or redistribution (no source grants those rights).
 *
 * GET /api/market-data/consume?dept=TECH_RESEARCH&symbol=RELIANCE&purpose=RESEARCH_EVIDENCE
 *
 * Consumers: Market Intelligence, Microstructure, Technical Research,
 * Fundamental Research, Quantitative Research, F&O Research, Risk Management,
 * Portfolio Construction, Strategy Research, Strategy Validation, Backtesting,
 * Macro, Corporate Intelligence, Compliance, AI Research, Executive
 * Management, Skills Lab, Knowledge/QA — via their dept keys.
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, requireOwner } from "@/lib/api";
import { audit } from "@/lib/audit";
import { PURPOSES, purposeAllowed, allowedPurposes, sourcePurposes, enforceBarPurposes,
         PERMISSION_CATEGORY_META, type Purpose } from "@/lib/market-data/config";
import { selectBestQuote, DEFAULT_WATCH } from "@/lib/market-data/engine";
import { CANONICAL_TO_INTERNAL } from "@/lib/market-data/normalise";
import { getSessionInfo, istDateKey } from "@/lib/market-data/session";
import { DEPARTMENTS, type DeptKey } from "@/lib/office/roster";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEPT_PURPOSE_DEFAULTS: Partial<Record<DeptKey, Purpose>> = {
  MARKET_INTEL: "BRIEFING",
  MICROSTRUCTURE: "MARKET_STATUS",
  TECH_RESEARCH: "RESEARCH_EVIDENCE",
  FUND_RESEARCH: "RESEARCH_EVIDENCE",
  QUANT_RESEARCH: "RESEARCH_EVIDENCE",
  FNO_RESEARCH: "RESEARCH_EVIDENCE",
  RISK_MGMT: "RESEARCH_EVIDENCE",
  PORTFOLIO: "RESEARCH_EVIDENCE",
  STRATEGY_RESEARCH: "RESEARCH_EVIDENCE",
  STRATEGY_VALIDATION: "RESEARCH_EVIDENCE",
  BACKTESTING: "RESEARCH_EVIDENCE",
  MACRO: "MARKET_STATUS",
  CORP_INTEL: "FACTUAL_QA",
  COMPLIANCE: "FACTUAL_QA",
  AI_RESEARCH: "FACTUAL_QA",
  EXEC: "BRIEFING",
  SKILLS_LAB: "FACTUAL_QA",
  KNOWLEDGE_QA: "FACTUAL_QA",
};

export async function GET(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const deptKey = (url.searchParams.get("dept") ?? "").toUpperCase() as DeptKey;
    const purposeParam = (url.searchParams.get("purpose") ?? "").toUpperCase() as Purpose;
    const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase();
    const kind = (url.searchParams.get("kind") ?? "quotes").toLowerCase();

    if (!DEPARTMENTS[deptKey]) return fail("BAD_REQUEST", `unknown dept key — valid: ${Object.keys(DEPARTMENTS).join(", ")}`, 422);
    const purpose = purposeParam || DEPT_PURPOSE_DEFAULTS[deptKey] || "FACTUAL_QA";
    if (!PURPOSES.includes(purpose)) return fail("BAD_REQUEST", `purpose must be one of ${PURPOSES.join("|")}`, 422);

    await audit(`DEPT:${deptKey}`, "MD_CONSUME", "MarketDataDepartment", null, `${deptKey} requested ${kind}${symbol ? ` ${symbol}` : ""} for purpose ${purpose}`, {});

    const session = await getSessionInfo("NSE");

    if (kind === "quotes") {
      const symbols = symbol ? [symbol] : DEFAULT_WATCH;
      const results: any[] = [];
      for (const sym of symbols) {
        const internal = CANONICAL_TO_INTERNAL[sym] ?? sym;
        const best = await selectBestQuote("NSE", sym).catch(() => null);
        if (best) {
          const cap = await db.marketDataSource.findUnique({ where: { id: best.quote.sourceId } });
          const permCategory = (cap?.permissionCategory ?? "RESTRICTED") as any;
          const allowed = purposeAllowed(permCategory, purpose);
          results.push({
            exchange: "NSE", symbol: sym, instrumentType: best.quote.instrumentType,
            ltp: best.quote.ltp, changePct: best.quote.changePct, volume: best.quote.volume,
            exchangeTs: best.quote.exchangeTs?.toISOString() ?? null,
            receivedTs: best.quote.receivedTs?.toISOString() ?? null,
            freshness: best.quote.freshness, isDelayed: best.quote.isDelayed,
            delaySeconds: best.quote.delaySeconds,
            source: best.quote.sourceId,
            permissionCategory: permCategory,
            purposeAllowed: allowed,
            ...(allowed
              ? {}
              : {
                  blockedReason:
                    `Source ${best.quote.sourceId} (${permCategory}) is not permitted for purpose ${purpose}. This is a permission constraint, not missing data.`,
                }),
            alternatives: best.alternatives.map((a: any) => ({ source: a.sourceId, freshness: a.freshness, ltp: a.ltp })),
          });
        } else {
          results.push({
            exchange: "NSE", symbol: sym, freshness: "UNAVAILABLE",
            blockedReason: "No validated observation from any enabled source. Nothing was fabricated.",
          } as any);
        }
        void internal;
      }
      return ok({
        dept: deptKey, purpose, session, results,
        note: "Quotes carry source, timestamps, freshness and permission status. Purposes: " + PURPOSES.join("|") + ". Delayed data is never labelled live.",
      });
    }

    if (kind === "bars") {
      if (!symbol) return fail("BAD_REQUEST", "symbol required for kind=bars", 422);
      const internal = CANONICAL_TO_INTERNAL[symbol] ?? symbol;
      const inst = await db.instrument.findUnique({ where: { symbol: internal } });
      if (!inst) return fail("INSTRUMENT_NOT_FOUND", `no instrument ${symbol}`, 404);
      const limit = Math.min(2000, Number(url.searchParams.get("limit") ?? 500));
      const bars = await db.priceBar.findMany({
        where: { instrumentId: inst.id, timeframe: "1d" },
        orderBy: { ts: "desc" },
        take: limit,
      });
      // REAL purpose enforcement (audit §6.1): filter rows by the requesting
      // purpose and each row's source permission. Unknown sources fail closed.
      // The previous implementation returned the same bars for every purpose.
      const enforced = enforceBarPurposes(bars, purpose);
      const sourcePermissions: Record<string, { purposes: string[]; permissionCategory?: string }> = {};
      for (const src of new Set(bars.map((b) => String(b.source).toUpperCase()))) {
        const capRow = await db.marketDataSource.findFirst({ where: { id: src } }).catch(() => null);
        sourcePermissions[src] = {
          purposes: sourcePurposes(src),
          ...(capRow?.permissionCategory ? { permissionCategory: capRow.permissionCategory } : {}),
        };
      }
      return ok({
        dept: deptKey, purpose, symbol: internal,
        bars: enforced.permitted.slice().reverse().map((b) => ({
          date: istDateKey(b.ts), open: b.open, high: b.high, low: b.low, close: b.close,
          volume: b.volume, source: b.source,
        })),
        permissionEnforcement: {
          enforced: true,
          purpose,
          rowsTotal: bars.length,
          rowsPermitted: enforced.permitted.length,
          rowsWithheld: enforced.withheld.length,
          allowedSources: enforced.allowedSources,
          blockedSources: enforced.blockedSources,
          failClosed: true,
          blockedReason: enforced.permitted.length === 0
            ? `No stored bar from a source that permits purpose ${purpose}. Sources present: ${[...new Set(bars.map((b) => b.source))].join(", ") || "none"}. This is a data-rights constraint, not missing data.`
            : null,
        },
        sourcePermissions,
        purposesVocabulary: PURPOSES,
        permissionBasis: PERMISSION_CATEGORY_META,
        note: "Daily bars with per-row source labels and REAL purpose enforcement: rows are withheld when their source does not permit the requested purpose (fail-closed for unknown sources). MOCK rows are the seeded synthetic research dataset (SIMULATOR_USE_ONLY); TEJHQ rows are free research-permitted EOD; YAHOO rows are unofficial display-only. Order pricing must use the labelled-price path (lib/prices.ts), not this endpoint.",
      });
    }

    if (kind === "health") {
      const { departmentHealth } = await import("@/lib/market-data/engine");
      const health = await departmentHealth();
      return ok({
        dept: deptKey, purpose, ...health,
        note: "Department health summary for automated consumers. If reliable live data is unavailable, this is stated here rather than papered over.",
      });
    }

    return fail("BAD_REQUEST", "kind must be one of quotes | bars | health", 422);
  } catch (e) {
    return handleError(e);
  }
}
