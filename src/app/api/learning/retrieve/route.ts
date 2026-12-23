import { ownerGuard } from "@/lib/auth";
import { ok, handleError, readJson } from "@/lib/api";
import { similarTrades } from "@/lib/learning/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Similar-trade retrieval for a prospective decision. Returns evidence with
 * sample sufficiency and limitations — never a directive, never a probability
 * claim from a small sample.
 */
export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const res = await similarTrades(body.context ?? {}, { limit: Number(body.limit ?? 20) });
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
