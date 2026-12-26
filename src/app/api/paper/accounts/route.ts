import { ownerGuard } from "@/lib/auth";
/** Paper accounts API — list/create/activate/capital (all SIMULATED). */
import { ok, fail, handleError, readJson } from "@/lib/api";
import { listAccounts, createAccount, activateAccount, setInitialCapital, deleteAccount, getActiveAccount } from "@/lib/paper-accounts";
export const runtime = "nodejs";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const accounts = await listAccounts();
    const active = await getActiveAccount();
    return ok({
      accounts,
      activeId: active.id,
      notice: "Virtual paper capital only — no real money is involved anywhere in this system.",
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const acc = await createAccount(String(body.name || ""), Number(body.initialCapital || 0), body.note);
    return ok({ account: acc });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "INVALID_CAPITAL") return fail("INVALID_CAPITAL", "initialCapital must be a positive number", 400);
    if (msg === "ACCOUNT_NAME_REQUIRED") return fail("ACCOUNT_NAME_REQUIRED", "name is required", 400);
    if (msg === "CAPITAL_LIMIT_EXCEEDED: maximum virtual capital per user is ₹1,000") return fail("CAPITAL_LIMIT_EXCEEDED", "maximum virtual capital per user is ₹1,000", 400);
    return handleError(e);
  }
}

export async function PATCH(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const id = String(body.id || "");
    if (!id) return fail("BAD_REQUEST", "need { id }");
    if (body.action === "activate") {
      const res = await activateAccount(id);
      return ok({ account: res });
    }
    if (body.action === "set_capital") {
      const res = await setInitialCapital(id, Number(body.initialCapital || 0));
      return ok(res);
    }
    return fail("BAD_REQUEST", "action must be activate | set_capital");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "INVALID_CAPITAL") return fail("INVALID_CAPITAL", "initialCapital must be a positive number", 400);
    if (msg === "ACCOUNT_NOT_FOUND") return fail("ACCOUNT_NOT_FOUND", "unknown account id", 404);
    if (msg === "CAPITAL_LIMIT_EXCEEDED: maximum virtual capital per user is ₹1,000") return fail("CAPITAL_LIMIT_EXCEEDED", "maximum virtual capital per user is ₹1,000", 400);
    if (msg === "ALLOCATION_BELOW_COMMITTED") return fail("ALLOCATION_BELOW_COMMITTED", "New capital is below committed capital (reserved + invested + charges − realized). Cancel orders or close positions first.", 409);
    if (msg === "INVALID_AMOUNT" || msg === "CONFIRMATION_REQUIRED" || msg === "UNAUTHORIZED_ACTOR") return fail(msg, "Capital allocation rejected by the Capital Enforcement Engine", 400);
    return handleError(e);
  }
}

export async function DELETE(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const res = await deleteAccount(String(body.id || ""));
    return ok(res);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "ACCOUNT_NOT_FOUND") return fail("ACCOUNT_NOT_FOUND", "unknown account id", 404);
    if (msg === "CANNOT_DELETE_DEFAULT") return fail("CANNOT_DELETE_DEFAULT", "the default account cannot be deleted", 400);
    if (msg === "ACCOUNT_HAS_HISTORY") return fail("ACCOUNT_HAS_HISTORY", "accounts with orders/trades/positions are preserved — history is never deleted", 409);
    return handleError(e);
  }
}
