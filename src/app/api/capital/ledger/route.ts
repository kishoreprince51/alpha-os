import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { getCapitalOverview } from "@/lib/capital";
export const runtime = "nodejs";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const o = await getCapitalOverview();
    return ok({
      ledger: o.ledger,
      allocationHistory: o.allocationHistory,
      reservations: o.reservations,
      rejections: o.rejections,
      paper: o.paper,
      live: o.live,
    });
  } catch (e) {
    return handleError(e);
  }
}
