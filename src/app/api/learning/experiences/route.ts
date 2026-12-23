import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { searchExperiences } from "@/lib/learning/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const p = new URL(req.url).searchParams;
    return ok(await searchExperiences({
      q: p.get("q") ?? undefined, strategy: p.get("strategy") ?? undefined,
      regime: p.get("regime") ?? undefined, setup: p.get("setup") ?? undefined,
      symbol: p.get("symbol") ?? undefined, direction: p.get("direction") ?? undefined,
      quadrant: p.get("quadrant") ?? undefined, exitReason: p.get("exitReason") ?? undefined,
      limit: Number(p.get("limit") ?? 50),
    }));
  } catch (e) {
    return handleError(e);
  }
}
