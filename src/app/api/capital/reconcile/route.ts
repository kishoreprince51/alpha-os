import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { reconcileCapital } from "@/lib/capital";
export const runtime = "nodejs";

export async function POST() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await reconcileCapital());
  } catch (e) {
    return handleError(e);
  }
}
