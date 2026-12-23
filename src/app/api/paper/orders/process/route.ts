import { ownerGuard } from "@/lib/auth";
/** Paper market tick — process pending orders, trailing stops, exit triggers.
 * Called by the scheduler during market hours and manually from the UI. */
import { ok, handleError } from "@/lib/api";
import { processPendingOrders } from "@/lib/paper-orders";
import { audit } from "@/lib/audit";
export const runtime = "nodejs";

export async function POST() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const res = await processPendingOrders();
    if (res.filled.length || res.exits.length || res.expired) {
      await audit("SYSTEM", "PAPER_TICK_PROCESSED", "PaperOrder", "*",
        `tick: ${res.filled.length} filled, ${res.partial.length} partial, ${res.exits.length} exits, ${res.expired} expired, ${res.skippedStale.length} skipped (stale)`,
        res as unknown as Record<string, unknown>);
    }
    return ok({ ...res, notice: "All fills are SIMULATED against labeled reference data — never broker executions." });
  } catch (e) {
    return handleError(e);
  }
}
