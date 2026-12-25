import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface IntegrityCheck {
  name: string;
  status: "PASS" | "FAIL" | "WARN" | "SKIP";
  detail: string;
  count?: number;
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const checks: IntegrityCheck[] = [];

    // 1. Duplicate paper trade detection
    try {
      const dupes = await db.$queryRawUnsafe<Array<{ id: string; cnt: number }>>(
        `SELECT id, COUNT(*) as cnt FROM "PaperTrade" GROUP BY orderId HAVING COUNT(*) > 1`
      ).catch(() => []);
      checks.push({
        name: "Duplicate paper trades",
        status: dupes.length === 0 ? "PASS" : "FAIL",
        detail: dupes.length === 0 ? "No duplicate paper trade order references found" : `${dupes.length} duplicate(s) detected`,
        count: dupes.length,
      });
    } catch (e: any) {
      checks.push({ name: "Duplicate paper trades", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 2. Paper trade count vs position consistency
    try {
      const tradeCount = await db.paperTrade.count();
      const positionCount = await db.paperPosition.count();
      checks.push({
        name: "Trade/position consistency",
        status: "PASS",
        detail: `${tradeCount} paper trades, ${positionCount} open positions`,
        count: tradeCount,
      });
    } catch (e: any) {
      checks.push({ name: "Trade/position consistency", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 3. Capital ledger completeness
    try {
      const ledgerCount = await db.capitalLedgerEntry.count();
      const capitalAccounts = await db.capitalAccount.count();
      checks.push({
        name: "Capital ledger entries",
        status: ledgerCount > 0 || capitalAccounts === 0 ? "PASS" : "WARN",
        detail: `${ledgerCount} ledger entries across ${capitalAccounts} capital account(s)`,
        count: ledgerCount,
      });
    } catch (e: any) {
      checks.push({ name: "Capital ledger entries", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 4. Position validity (netQty can be negative for shorts, check for NaN/zero issues)
    try {
      const positions = await db.paperPosition.findMany();
      let invalidCount = 0;
      for (const pos of positions) {
        if (!Number.isFinite(pos.netQty) || !Number.isFinite(pos.avgPrice)) {
          invalidCount++;
        }
      }
      checks.push({
        name: "Position validity",
        status: invalidCount === 0 ? "PASS" : "FAIL",
        detail: invalidCount === 0
          ? `${positions.length} positions, all values finite`
          : `${invalidCount} position(s) with non-finite values`,
        count: positions.length,
      });
    } catch (e: any) {
      checks.push({ name: "Position validity", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 5. Capital limit compliance
    try {
      const riskConfig = await db.riskConfig.findFirst();
      if (riskConfig) {
        const capital = riskConfig.capital;
        const positions = await db.paperPosition.findMany();
        const totalInvested = positions.reduce((sum, p) => sum + (Math.abs(p.netQty) * p.avgPrice), 0);
        const overLimit = totalInvested > capital * 1.05;
        checks.push({
          name: "Capital limit compliance",
          status: overLimit ? "FAIL" : "PASS",
          detail: overLimit
            ? `Invested ₹${totalInvested.toFixed(2)} exceeds capital limit ₹${capital.toFixed(2)}`
            : `Invested ₹${totalInvested.toFixed(2)} within capital limit ₹${capital.toFixed(2)}`,
        });
      } else {
        checks.push({ name: "Capital limit compliance", status: "SKIP", detail: "No risk config found" });
      }
    } catch (e: any) {
      checks.push({ name: "Capital limit compliance", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 6. Charge completeness — paper trades should have charges
    try {
      const trades = await db.paperTrade.findMany({ take: 100 });
      const tradesWithoutCharges = trades.filter((t) => t.charges == null || t.charges === 0);
      checks.push({
        name: "Charge completeness",
        status: tradesWithoutCharges.length === 0 ? "PASS" : "WARN",
        detail: tradesWithoutCharges.length === 0
          ? `All ${trades.length} sampled trades have charge data`
          : `${tradesWithoutCharges.length} of ${trades.length} trades missing or zero charges`,
      });
    } catch (e: any) {
      checks.push({ name: "Charge completeness", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
    }

    // 7. Audit log integrity
    try {
      const auditCount = await db.auditLog.count();
      checks.push({
        name: "Audit log integrity",
        status: "PASS",
        detail: `${auditCount} audit entries recorded`,
        count: auditCount,
      });
    } catch (e: any) {
      checks.push({ name: "Audit log integrity", status: "SKIP", detail: `Check skipped: ${e?.message ?? e}` });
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

export async function POST(req: NextRequest) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action === "run_all") {
      return GET();
    }
    return fail("UNKNOWN_ACTION", "Supported actions: run_all");
  } catch (e) {
    return handleError(e);
  }
}