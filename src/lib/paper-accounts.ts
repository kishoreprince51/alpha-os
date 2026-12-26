/**
 * Paper accounts — virtual capital ledgers for the paper-trading office.
 *
 * Design (honest, preserved history):
 *  - The owner can maintain several virtual accounts and select the ACTIVE one.
 *  - The DEFAULT account owns all legacy rows (accountId = null), so nothing
 *    from before this upgrade is lost or reattributed silently.
 *  - Initial capital is never silently overwritten: changes are audited and
 *    previous performance records remain attached to their account.
 *  - No account ever touches real money: every row is PAPER / SIMULATED.
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export type PaperAccountRow = Awaited<ReturnType<typeof db.paperAccount.findFirst>>;

export async function getOrCreateDefaultAccount() {
  let acc = await db.paperAccount.findFirst({ where: { isDefault: true } });
  if (!acc) {
    const cfg = await db.riskConfig.findUnique({ where: { id: "default" } });
    acc = await db.paperAccount.create({
      data: {
        name: "Primary Paper Account",
        initialCapital: Math.min(cfg?.capital ?? 1000, 1000),
        isDefault: true,
        isActive: true,
        note: "Default account — owns all legacy paper rows created before multi-account support.",
      },
    });
    await audit("SYSTEM", "PAPER_ACCOUNT_CREATED", "PaperAccount", acc.id,
      `Default paper account created with virtual capital ₹${acc.initialCapital}`, { initialCapital: acc.initialCapital });
  }
  return acc;
}

export async function getActiveAccount() {
  let acc = await db.paperAccount.findFirst({ where: { isActive: true } });
  if (!acc) {
    acc = await getOrCreateDefaultAccount();
    await db.paperAccount.update({ where: { id: acc.id }, data: { isActive: true } });
  }
  return acc;
}

/** The account a legacy (accountId=null) row belongs to. */
export async function getDefaultAccount() {
  return getOrCreateDefaultAccount();
}

export async function listAccounts() {
  const accounts = await db.paperAccount.findMany({ orderBy: { createdAt: "asc" } });
  if (!accounts.some((a) => a.isDefault)) await getOrCreateDefaultAccount();
  return db.paperAccount.findMany({ orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
}

export async function createAccount(name: string, initialCapital: number, note?: string) {
  if (!name?.trim()) throw new Error("ACCOUNT_NAME_REQUIRED");
  if (!(initialCapital > 0) || !Number.isFinite(initialCapital)) throw new Error("INVALID_CAPITAL");
  if (initialCapital > 1000) throw new Error("CAPITAL_LIMIT_EXCEEDED: maximum virtual capital per user is ₹1,000");
  const { withAccountLock, ensurePaperCapitalAccount } = await import("@/lib/capital");
  // Same owner-wide lock as allocateCapital: cumulative capital across all
  // paper accounts (including the new account) must not exceed ₹1,000. The
  // check runs before any row is created, so a rejection leaves no partial state.
  return withAccountLock("OWNER_CAPITAL", async () => {
    const capRows = await db.capitalAccount.findMany({ select: { assignedCapital: true } });
    const usedPaise = capRows.reduce((sum, c) => sum + Math.round(Number(c.assignedCapital) * 100), 0);
    const newPaise = Math.round(initialCapital * 100);
    if (usedPaise + newPaise > 100000) {
      throw new Error("CAPITAL_LIMIT_EXCEEDED: maximum virtual capital per user is ₹1,000");
    }
    const acc = await db.paperAccount.create({
      data: { name: name.trim().slice(0, 80), initialCapital: Math.round(initialCapital * 100) / 100, note: note?.slice(0, 300) },
    });
    await audit("USER", "PAPER_ACCOUNT_CREATED", "PaperAccount", acc.id,
      `Paper account "${acc.name}" created with virtual capital ₹${acc.initialCapital} (SIMULATED — no real money)`,
      { initialCapital: acc.initialCapital });
    // CAPITAL CONSTITUTION: every paper account gets its own capital ledger.
    await ensurePaperCapitalAccount(acc);
    return acc;
  });
}

export async function activateAccount(id: string) {
  const acc = await db.paperAccount.findUnique({ where: { id } });
  if (!acc) throw new Error("ACCOUNT_NOT_FOUND");
  await db.paperAccount.updateMany({ data: { isActive: false } });
  await db.paperAccount.update({ where: { id }, data: { isActive: true } });
  await audit("USER", "PAPER_ACCOUNT_ACTIVATED", "PaperAccount", id, `Active paper account switched to "${acc.name}"`, {});
  return { ...acc, isActive: true };
}

/** Set initial capital. NEVER destructive: audited, and performance history stays.
 * Routed through the Capital Constitution engine (Boss allocation SET) so the
 * trading budget and the paper account capital can never diverge. */
export async function setInitialCapital(id: string, amount: number) {
  if (!(amount > 0) || !Number.isFinite(amount)) throw new Error("INVALID_CAPITAL");
  if (amount > 1000) throw new Error("CAPITAL_LIMIT_EXCEEDED: maximum virtual capital per user is ₹1,000");
  const acc = await db.paperAccount.findUnique({ where: { id } });
  if (!acc) throw new Error("ACCOUNT_NOT_FOUND");
  const before = acc.initialCapital;
  const { allocateCapital } = await import("@/lib/capital");
  const res = await allocateCapital({
    scope: "PAPER", paperAccountId: id, action: "SET", amount, actor: "BOSS",
    reason: "Initial capital adjusted from paper accounts",
  });
  if (!res.ok) throw new Error(res.code);
  const updated = await db.paperAccount.findUnique({ where: { id } });
  if (!updated) throw new Error("ACCOUNT_NOT_FOUND");
  await audit("USER", "PAPER_CAPITAL_ADJUSTED", "PaperAccount", id,
    `Initial capital of "${acc.name}" set from ₹${before} to ₹${updated.initialCapital} (SIMULATED; historical performance records preserved)`,
    { before, after: updated.initialCapital });
  return { before, after: updated.initialCapital, account: updated };
}

export async function deleteAccount(id: string) {
  const acc = await db.paperAccount.findUnique({ where: { id } });
  if (!acc) throw new Error("ACCOUNT_NOT_FOUND");
  if (acc.isDefault) throw new Error("CANNOT_DELETE_DEFAULT");
  // accounts with any orders/trades/positions are archived, never deleted
  const [orders, trades, positions] = await Promise.all([
    db.paperOrder.count({ where: { accountId: id } }),
    db.paperTrade.count({ where: { accountId: id } }),
    db.paperPosition.count({ where: { accountId: id } }),
  ]);
  if (orders + trades + positions > 0) throw new Error("ACCOUNT_HAS_HISTORY");
  await db.paperAccount.delete({ where: { id } });
  await audit("USER", "PAPER_ACCOUNT_DELETED", "PaperAccount", id, `Empty paper account "${acc.name}" deleted`, {});
  return { ok: true };
}

export type AccountScope = { accountId: string; isDefault: boolean };

/** Account scope filter for queries: the active account's rows plus, for the
 * default account, legacy rows (accountId null). */
export async function activeScope(): Promise<AccountScope> {
  const acc = await getActiveAccount();
  return { accountId: acc.id, isDefault: acc.isDefault };
}

export function scopeWhere(scope: AccountScope) {
  return scope.isDefault
    ? { OR: [{ accountId: scope.accountId }, { accountId: null }] }
    : { accountId: scope.accountId };
}
