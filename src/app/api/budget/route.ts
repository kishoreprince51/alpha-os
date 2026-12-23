import { ownerGuard } from "@/lib/auth";
/**
 * BUDGET API — the Owner's daily research budget: status, configuration
 * (Owner-controlled; the CEO cannot change it), and EOD reconciliation.
 */
import { ok, fail, handleError, readJson } from "@/lib/api";
import { budgetStatus, updateBudgetConfig, reconcileBudgetDay, checkBudget } from "@/lib/budget";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await budgetStatus());
  } catch (e) {
    return handleError(e);
  }
}

export async function PUT(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const cfg = await updateBudgetConfig(body, "OWNER_WEB");
    return ok({ config: cfg, status: await budgetStatus() });
  } catch (e: any) {
    if (/BAD_VALUE/.test(String(e?.message))) return fail("BAD_INPUT", String(e.message), 422);
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    if (body.action === "reconcile") return ok(await reconcileBudgetDay());
    if (body.action === "check") {
      const symbol = String(body.symbol ?? "RELIANCE");
      const qty = Number(body.qty ?? 0);
      const price = Number(body.price ?? 0);
      if (!symbol || qty <= 0 || price <= 0) return fail("BAD_INPUT", "need symbol, qty > 0, price > 0", 422);
      return ok(await checkBudget({ symbol, qty, price, stop: body.stop != null ? Number(body.stop) : null, sector: body.sector ? String(body.sector) : null }));
    }
    return fail("BAD_INPUT", "supported: { action: 'reconcile' } | { action: 'check', symbol, qty, price, stop?, sector? }", 422);
  } catch (e) {
    return handleError(e);
  }
}
