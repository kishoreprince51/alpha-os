import { ownerGuard } from "@/lib/auth";
/** Paper-ledger reconciliation (audit §7.4): orders ↔ fills ↔ positions ↔ trades.
 * Reports mismatches; never silently repairs financial history. */
import { ok, handleError } from "@/lib/api";
import { reconcilePaperLedger } from "@/lib/paper-orders";
export const runtime = "nodejs";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const res = await reconcilePaperLedger();
    return ok({ ...res, note: "Reconciliation REPORTS mismatches. Repairs are append-only corrections requiring an owner decision — this endpoint never mutates financial history." });
  } catch (e) {
    return handleError(e);
  }
}
