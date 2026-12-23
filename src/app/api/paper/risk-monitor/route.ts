import { ownerGuard } from "@/lib/auth";
/** Risk monitor — live SL/target/trailing proximity, limits usage, stale gates. */
import { ok, handleError } from "@/lib/api";
import { riskMonitor } from "@/lib/paper-orders";
export const runtime = "nodejs";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await riskMonitor());
  } catch (e) {
    return handleError(e);
  }
}
