import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { getAssetInventory } from "@/lib/boss/command-center";
export const runtime = "nodejs";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await getAssetInventory());
  } catch (e) {
    return handleError(e);
  }
}
