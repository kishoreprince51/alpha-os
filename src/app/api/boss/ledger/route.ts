import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { listFinancialEvents } from "@/lib/boss/financial-ledger";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { searchParams } = new URL(req.url);
    const env = searchParams.get("env");
    const eventType = searchParams.get("eventType");
    const symbol = searchParams.get("symbol");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    return ok(await listFinancialEvents({ env: env ?? undefined, eventType: eventType ?? undefined, symbol: symbol ?? undefined, from: from ?? undefined, to: to ?? undefined }));
  } catch (e) {
    return handleError(e);
  }
}
