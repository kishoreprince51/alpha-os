import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError } from "@/lib/api";
import { runEngine } from "@/lib/engine";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const limit = Number(url.searchParams.get("limit") || "50");
    const offset = Number(url.searchParams.get("offset") || "0");
    const data = await runEngine<any>("quantdinger.inventory", { limit, offset });
    return ok(data);
  } catch (e) {
    return handleError(e);
  }
}