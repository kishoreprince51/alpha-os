import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runEngine } from "@/lib/engine";
export const runtime = "nodejs";

const ALLOWED = ["ingest", "search", "delete", "list", "stats"];

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const command = String(body.command || "stats");
    if (!ALLOWED.includes(command)) {
      return fail("BAD_COMMAND", `command must be one of: ${ALLOWED.join(", ")}`);
    }
    const result = await runEngine<any>(`vectordb.${command}`, body, 120_000);
    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
