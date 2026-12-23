import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError } from "@/lib/api";
import { exposureDashboard } from "@/lib/decision";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** PORTFOLIO EXPOSURE DASHBOARD — gross/net/sector/symbol/strategy/correlated
 * exposure, total open risk and limit breaches, computed by the decision
 * engine from the live (labeled-price) book. */
export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const out = await exposureDashboard();
    return ok(out);
  } catch (e) {
    return handleError(e);
  }
}
