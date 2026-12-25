import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { getTradeLedger } from "@/lib/boss/command-center";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { searchParams } = new URL(req.url);
    const filters: any = {};
    const env = searchParams.get("env");
    if (env) filters.env = env;
    const status = searchParams.get("status");
    if (status) filters.status = status as any;
    const symbol = searchParams.get("symbol");
    if (symbol) filters.symbol = symbol;
    const strategy = searchParams.get("strategy");
    if (strategy) filters.strategy = strategy;
    const agent = searchParams.get("agent");
    if (agent) filters.agent = agent;
    const from = searchParams.get("from");
    if (from) filters.from = from;
    const to = searchParams.get("to");
    if (to) filters.to = to;
    const limit = searchParams.get("limit");
    if (limit) filters.limit = Number(limit);
    return ok(await getTradeLedger(filters));
  } catch (e) {
    return handleError(e);
  }
}
