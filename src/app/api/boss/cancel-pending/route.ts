import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { cancelEligiblePendingOrders } from "@/lib/boss/controls";
export const runtime = "nodejs";

export async function POST() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await cancelEligiblePendingOrders());
  } catch (e) {
    return handleError(e);
  }
}
