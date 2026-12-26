import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runEngine } from "@/lib/engine";
export const runtime = "nodejs";

const ALLOWED = [
  "validate_dataset", "ingest", "detect_fidelity",
  "orderbook.snapshot", "orderbook.delta",
  "match", "queue.estimate",
  "latency", "slippage", "analytics",
  "event_process", "checkpoint.save", "checkpoint.load",
];

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const command = String(body.command || "");
    if (!ALLOWED.includes(command)) {
      return fail("BAD_COMMAND", `command must be one of: ${ALLOWED.join(", ")}`);
    }
    const result = await runEngine<any>(`replay.${command}`, body, 120_000);
    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
