import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { reconcileFinancialLedger } from "@/lib/boss/financial-ledger";
export const runtime = "nodejs";

export async function POST() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await reconcileFinancialLedger());
  } catch (e) {
    return handleError(e);
  }
}
