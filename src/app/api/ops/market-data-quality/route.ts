import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface QualityCheck {
  name: string;
  status: "PASS" | "FAIL" | "WARN" | "SKIP";
  detail: string;
  count?: number;
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const checks: QualityCheck[] = [];

    // 1. Stale price detection
    try {
      const instruments = await db.instrument.findMany({ take: 500 });
      const now = Date.now();
      const staleThreshold = 7 * 24 * 60 * 60 * 1000; // 7 days
      let staleCount = 0;
      for (const inst of instruments) {
        try {
          const latestBar = await db.priceBar.findFirst({
            where: { instrumentId: inst.id },
            orderBy: { ts: "desc" },
          });
          if (latestBar && (now - new Date(latestBar.ts).getTime()) > staleThreshold) {
            staleCount++;
          }
        } catch {
          // Skip individual instrument errors
        }
      }
      checks.push({
        name: "Stale prices",
        status: staleCount === 0 ? "PASS" : "WARN",
        detail: staleCount === 0
          ? `All ${instruments.length} instruments have recent data`
          : `${staleCount} of ${instruments.length} instruments have data older than 7 days`,
        count: staleCount,
      });
    } catch (e: any) {
      checks.push({ name: "Stale prices", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 2. Invalid OHLC values
    try {
      const badBars = await db.priceBar.findMany({
        where: {
          OR: [
            { high: { lt: 0 } },
            { low: { lt: 0 } },
            { close: { lt: 0 } },
            { open: { lt: 0 } },
            { volume: { lt: 0 } },
          ],
        },
        take: 100,
      });
      checks.push({
        name: "Invalid OHLC values",
        status: badBars.length === 0 ? "PASS" : "FAIL",
        detail: badBars.length === 0
          ? "No negative OHLC or volume values found"
          : `${badBars.length} bar(s) with invalid OHLC/volume values`,
        count: badBars.length,
      });
    } catch (e: any) {
      checks.push({ name: "Invalid OHLC values", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 3. Duplicate bars
    try {
      const dupes = await db.$queryRawUnsafe<Array<{ instrumentId: string; ts: string; cnt: number }>>(
        `SELECT instrumentId, ts, COUNT(*) as cnt FROM "PriceBar" GROUP BY instrumentId, ts HAVING COUNT(*) > 1 LIMIT 100`
      );
      checks.push({
        name: "Duplicate bars",
        status: dupes.length === 0 ? "PASS" : "FAIL",
        detail: dupes.length === 0
          ? "No duplicate (instrument, timestamp) bars found"
          : `${dupes.length} duplicate bar group(s) detected`,
        count: dupes.length,
      });
    } catch (e: any) {
      checks.push({ name: "Duplicate bars", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 4. Data gap detection (instruments with < 10 bars)
    try {
      const instruments = await db.instrument.findMany({ take: 500 });
      let gapCount = 0;
      for (const inst of instruments) {
        const barCount = await db.priceBar.count({ where: { instrumentId: inst.id } });
        if (barCount > 0 && barCount < 10) {
          gapCount++;
        }
      }
      checks.push({
        name: "Data gaps (sparse history)",
        status: gapCount === 0 ? "PASS" : "WARN",
        detail: gapCount === 0
          ? "All instruments with data have ≥10 bars"
          : `${gapCount} instrument(s) have fewer than 10 bars`,
        count: gapCount,
      });
    } catch (e: any) {
      checks.push({ name: "Data gaps", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 5. Source labeling verification
    try {
      const barsWithoutSource = await db.priceBar.count({
        where: { source: "" },
      });
      checks.push({
        name: "Source labeling",
        status: barsWithoutSource === 0 ? "PASS" : "WARN",
        detail: barsWithoutSource === 0
          ? "All price bars have source labels"
          : `${barsWithoutSource} bar(s) missing source label`,
        count: barsWithoutSource,
      });
    } catch (e: any) {
      checks.push({ name: "Source labeling", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 6. Timestamp consistency (future dates)
    try {
      const futureBars = await db.priceBar.count({
        where: { ts: { gt: new Date() } },
      });
      checks.push({
        name: "Future timestamps",
        status: futureBars === 0 ? "PASS" : "FAIL",
        detail: futureBars === 0
          ? "No bars with future timestamps"
          : `${futureBars} bar(s) have future timestamps`,
        count: futureBars,
      });
    } catch (e: any) {
      checks.push({ name: "Future timestamps", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 7. OHLC consistency (high >= low, high >= open/close, low <= open/close)
    try {
      const inconsistentBars = await db.$queryRawUnsafe<Array<{ cnt: number }>>(
        `SELECT COUNT(*) as cnt FROM "PriceBar" WHERE high < low OR high < open OR high < close OR low > open OR low > close`
      );
      const count = Number(inconsistentBars[0]?.cnt ?? 0);
      checks.push({
        name: "OHLC consistency",
        status: count === 0 ? "PASS" : "FAIL",
        detail: count === 0
          ? "All bars have consistent OHLC relationships"
          : `${count} bar(s) with inconsistent OHLC`,
        count,
      });
    } catch (e: any) {
      checks.push({ name: "OHLC consistency", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    const failCount = checks.filter((c) => c.status === "FAIL").length;
    const warnCount = checks.filter((c) => c.status === "WARN").length;

    return ok({
      checkedAt: new Date().toISOString(),
      summary: `${checks.length} checks: ${checks.filter((c) => c.status === "PASS").length} passed, ${warnCount} warnings, ${failCount} failures`,
      overallStatus: failCount > 0 ? "FAIL" : warnCount > 0 ? "WARN" : "PASS",
      checks,
    });
  } catch (e) {
    return handleError(e);
  }
}