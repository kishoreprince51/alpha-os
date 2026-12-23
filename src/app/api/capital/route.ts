import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { getCapitalOverview } from "@/lib/capital";
export const runtime = "nodejs";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await getCapitalOverview());
  } catch (e) {
    return handleError(e);
  }
}
