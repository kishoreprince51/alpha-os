import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { killSwitch } from "@/lib/paper";
import { cancelAllOpenOrders } from "@/lib/paper-orders";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const engage = !!body.engage;
    if (engage && !body.reason) return fail("BAD_REQUEST", "engage requires a reason");
    if (!engage && !body.confirm) {
      return fail("CONFIRMATION_REQUIRED", "Lifting the kill switch requires { confirm: true }", 428);
    }
    const res = await killSwitch(engage, body.reason);
    // emergency cancel-all accompanies engagement (master-prompt §6): an
    // engaged kill switch must not leave working orders behind
    let cancelAll: { cancelled: unknown[]; failed: unknown[] } | null = null;
    if (engage) {
      try {
        cancelAll = await cancelAllOpenOrders(body.reason);
      } catch (e) {
        cancelAll = { cancelled: [], failed: [{ orderId: null, error: String((e as Error).message).slice(0, 160) }] };
      }
    }
    return ok({ ...res, emergencyCancelAll: cancelAll });
  } catch (e) {
    return handleError(e);
  }
}
