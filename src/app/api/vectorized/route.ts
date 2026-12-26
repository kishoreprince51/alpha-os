import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runEngine } from "@/lib/engine";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const command = String(body.command || "risk");
    const allowed = ["portfolio", "sweep", "walkforward", "risk", "compare", "signals"];
    if (!allowed.includes(command)) {
      return fail("BAD_COMMAND", `command must be one of: ${allowed.join(", ")}`);
    }
    const result = await runEngine<any>(`vectorized.${command}`, body, 120_000);
    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
