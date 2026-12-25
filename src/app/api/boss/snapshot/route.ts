import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { capturePortfolioSnapshot } from "@/lib/boss/command-center";
export const runtime = "nodejs";

export async function POST() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await capturePortfolioSnapshot({ actor: "OWNER_WEB" }));
  } catch (e) {
    return handleError(e);
  }
}
