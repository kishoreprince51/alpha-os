import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { getLeaderboard } from "@/lib/leaderboard";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await getLeaderboard());
  } catch (e) {
    return handleError(e);
  }
}
