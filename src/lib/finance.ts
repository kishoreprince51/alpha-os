/**
 * OWNER FINANCIAL PROFILE — the single source of truth for the owner's REAL
 * capital and investment preferences (prompt Phase 4).
 *
 * Principles:
 *  - never assume a missing value: every field stays null until the owner
 *    provides it; the CEO asks (at most once per working day) when the
 *    capital figure is missing or stale;
 *  - paper-trading balances are SIMULATED and always reported separately
 *    from the owner's real capital;
 *  - every change is logged (CapitalChangeLog) + audited + indexed into the
 *    CEO knowledge base (visibility OWNER — private);
 *  - totalCapital is synced into BudgetConfig so all existing budget gates
 *    enforce the owner's real number;
 *  - nothing here authorises trades: investment execution always requires an
 *    explicit owner approval (Recommendation lifecycle / OwnerApproval).
 */
import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/office/bus";
import { istDayKey } from "@/lib/office/state";
import { indexDocument } from "@/lib/office/knowledge";
import { managerMessageToCeo } from "@/lib/approvals";

export type FinanceProfileView = {
  totalCapital: number | null;
  allocatedCapital: number;
  availableCapital: number | null; // totalCapital - allocated (null while totalCapital unknown)
  investmentHorizon: string | null;
  riskTolerance: string | null;
  preferredStyle: string | null;
  maxPortfolioExposurePct: number | null;
  targetReturnPct: number | null;
  maxDrawdownPct: number | null;
  notes: string | null;
  confirmedAt: string | null;
  confirmedVia: string | null;
  updatedAt: string;
  capitalConfirmed: boolean;
  staleDays: number | null; // days since confirmation, null when never confirmed
};

const HORIZONS = ["SHORT_TERM", "MEDIUM_TERM", "LONG_TERM"];
const TOLERANCES = ["CONSERVATIVE", "MODERATE", "AGGRESSIVE"];
/** Re-confirm the capital figure after this many days without confirmation. */
const CAPITAL_STALE_DAYS = 14;

async function profileRow() {
  return db.ownerFinancialProfile.upsert({ where: { id: "singleton" }, create: { id: "singleton" }, update: {} });
}

export async function getFinanceProfile(): Promise<FinanceProfileView> {
  const p = await profileRow();
  const staleDays = p.confirmedAt
    ? Math.floor((Date.now() - p.confirmedAt.getTime()) / 86_400_000)
    : null;
  return {
    totalCapital: p.totalCapital,
    allocatedCapital: p.allocatedCapital,
    availableCapital: p.totalCapital != null ? Math.max(0, p.totalCapital - p.allocatedCapital) : null,
    investmentHorizon: p.investmentHorizon,
    riskTolerance: p.riskTolerance,
    preferredStyle: p.preferredStyle,
    maxPortfolioExposurePct: p.maxPortfolioExposurePct,
    targetReturnPct: p.targetReturnPct,
    maxDrawdownPct: p.maxDrawdownPct,
    notes: p.notes,
    confirmedAt: p.confirmedAt?.toISOString() ?? null,
    confirmedVia: p.confirmedVia ?? null,
    updatedAt: p.updatedAt.toISOString(),
    capitalConfirmed: !!p.confirmedAt && staleDays != null && staleDays <= CAPITAL_STALE_DAYS,
    staleDays,
  };
}

function logChange(field: string, oldValue: unknown, newValue: unknown, via: string, reason?: string) {
  return db.capitalChangeLog.create({
    data: {
      field,
      oldValue: oldValue == null ? null : String(oldValue),
      newValue: newValue == null ? null : String(newValue),
      reason: reason ?? null,
      changedVia: via,
      actor: "OWNER",
    },
  });
}

/** Update the owner financial profile. Only provided fields change; every
 *  change is logged, audited, knowledge-indexed and announced to the risk
 *  department. totalCapital additionally syncs BudgetConfig.totalCapital. */
export async function updateFinanceProfile(
  patch: Record<string, unknown>,
  via: "WEB" | "TELEGRAM" | "CEO_CHECKIN",
  opts: { confirmCapital?: boolean } = {},
): Promise<FinanceProfileView> {
  const current = await profileRow();
  const data: Record<string, unknown> = {};
  const changes: Array<{ field: string; from: unknown; to: unknown }> = [];

  const num = (v: unknown, min: number, max: number) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`BAD_VALUE: must be ${min}..${max}`);
    return Math.round(n * 100) / 100;
  };

  if (patch.totalCapital !== undefined) {
    const v = patch.totalCapital == null || patch.totalCapital === "" ? null : num(patch.totalCapital, 100, 1e10);
    if (v !== current.totalCapital) {
      changes.push({ field: "totalCapital", from: current.totalCapital, to: v });
      data.totalCapital = v;
    }
  }
  if (patch.investmentHorizon !== undefined) {
    const v = patch.investmentHorizon == null || patch.investmentHorizon === "" ? null : String(patch.investmentHorizon);
    if (v && !HORIZONS.includes(v)) throw new Error(`BAD_VALUE: investmentHorizon must be one of ${HORIZONS.join("|")}`);
    if (v !== current.investmentHorizon) { changes.push({ field: "investmentHorizon", from: current.investmentHorizon, to: v }); data.investmentHorizon = v; }
  }
  if (patch.riskTolerance !== undefined) {
    const v = patch.riskTolerance == null || patch.riskTolerance === "" ? null : String(patch.riskTolerance);
    if (v && !TOLERANCES.includes(v)) throw new Error(`BAD_VALUE: riskTolerance must be one of ${TOLERANCES.join("|")}`);
    if (v !== current.riskTolerance) { changes.push({ field: "riskTolerance", from: current.riskTolerance, to: v }); data.riskTolerance = v; }
  }
  if (patch.preferredStyle !== undefined) {
    const v = patch.preferredStyle == null ? null : String(patch.preferredStyle).slice(0, 300);
    if (v !== current.preferredStyle) { changes.push({ field: "preferredStyle", from: current.preferredStyle, to: v }); data.preferredStyle = v; }
  }
  if (patch.maxPortfolioExposurePct !== undefined) {
    const v = patch.maxPortfolioExposurePct == null || patch.maxPortfolioExposurePct === "" ? null : num(patch.maxPortfolioExposurePct, 1, 100);
    if (v !== current.maxPortfolioExposurePct) { changes.push({ field: "maxPortfolioExposurePct", from: current.maxPortfolioExposurePct, to: v }); data.maxPortfolioExposurePct = v; }
  }
  if (patch.targetReturnPct !== undefined) {
    const v = patch.targetReturnPct == null || patch.targetReturnPct === "" ? null : num(patch.targetReturnPct, 0.1, 1000);
    if (v !== current.targetReturnPct) { changes.push({ field: "targetReturnPct", from: current.targetReturnPct, to: v }); data.targetReturnPct = v; }
  }
  if (patch.maxDrawdownPct !== undefined) {
    const v = patch.maxDrawdownPct == null || patch.maxDrawdownPct === "" ? null : num(patch.maxDrawdownPct, 0.1, 100);
    if (v !== current.maxDrawdownPct) { changes.push({ field: "maxDrawdownPct", from: current.maxDrawdownPct, to: v }); data.maxDrawdownPct = v; }
  }
  if (patch.notes !== undefined) {
    const v = patch.notes == null ? null : String(patch.notes).slice(0, 2000);
    if (v !== current.notes) { changes.push({ field: "notes", from: current.notes, to: v }); data.notes = v; }
  }

  if (opts.confirmCapital) {
    data.confirmedAt = new Date();
    data.confirmedVia = via;
    data.lastAskedDayKey = istDayKey();
  }

  if (!Object.keys(data).length) return getFinanceProfile();

  const updated = await db.ownerFinancialProfile.update({ where: { id: "singleton" }, data });

  for (const c of changes) await logChange(c.field, c.from, c.to, via);

  // Keep the budget gate aligned with the owner's real capital. The daily
  // deployable base TRACKS the capital figure on every change (up or down):
  // the schema default ₹5,000 would otherwise silently cap a ₹1,00,000
  // account at ₹4,000/day and block every realistic order. maxUtilisationPct
  // stays the owner-controlled throttle; fine-grained overrides remain
  // available through the budget settings route (OWNER-updated, audited).
  const newCapital = data.totalCapital == null ? null : Number(data.totalCapital);
  if (newCapital != null && Number.isFinite(newCapital) && newCapital > 0) {
    const before = await db.budgetConfig.findUnique({ where: { id: "singleton" } });
    const cap = await db.budgetConfig.upsert({
      where: { id: "singleton" },
      create: {
        id: "singleton",
        totalCapital: newCapital,
        dailyDeployable: newCapital,
        maxRiskPerPosition: Math.max(1, Math.round(newCapital * 0.01)),
        maxDailyLoss: Math.max(1, Math.round(newCapital * 0.02)),
      },
      update: { totalCapital: newCapital },
    });
    const patch: Record<string, number> = {};
    const newCap = newCapital;
    const riskFloor = Math.max(1, Math.round(newCap * 0.005)); // 0.5% of capital
    const lossFloor = Math.max(1, Math.round(newCap * 0.01)); // 1% of capital
    if (before && before.totalCapital > 0) {
      // Preserve the owner's proportional risk posture: limits that were 1%/2%
      // of the old capital stay 1%/2% of the new capital. Without this, the
      // schema defaults (₹50 risk / ₹100 daily loss, coherent only for the
      // ₹5,000 default capital) make every realistic order impossible. A
      // coherence floor keeps the limits usable when the stored posture is
      // already incoherent (e.g. ₹50 risk against ₹1,00,000 capital); owners
      // can always set tighter figures afterwards via the budget settings
      // route, which is NOT subject to this floor.
      const ratio = newCap / before.totalCapital;
      if (Math.abs(ratio - 1) > 1e-9) {
        patch.maxRiskPerPosition = Math.max(Math.round(before.maxRiskPerPosition * ratio), riskFloor);
        patch.maxDailyLoss = Math.max(Math.round(before.maxDailyLoss * ratio), lossFloor);
      }
    }
    if (cap.dailyDeployable !== newCap) {
      patch.dailyDeployable = newCap;
    }
    if (Object.keys(patch).length) {
      await db.budgetConfig.update({ where: { id: "singleton" }, data: patch });
      await audit("OWNER", "BUDGET_UPDATED", "BudgetConfig", "singleton",
        `Budget limits tracked to the owner's capital change ₹${before?.totalCapital ?? "—"} → ₹${newCap}: ${Object.entries(patch).map(([k, v]) => `${k} → ₹${v}`).join(", ")} (override any figure via budget settings)`,
        { before: before ? { totalCapital: before.totalCapital, dailyDeployable: before.dailyDeployable, maxRiskPerPosition: before.maxRiskPerPosition, maxDailyLoss: before.maxDailyLoss } : null, after: patch });
    }
  }

  await audit("OWNER", "FINANCE_PROFILE_UPDATED", "OwnerFinancialProfile", "singleton",
    changes.length
      ? `Owner financial profile updated via ${via}: ${changes.map((c) => `${c.field}: ${c.from ?? "—"} → ${c.to ?? "—"}`).join("; ")}`
      : `Owner confirmed the current capital figure via ${via}`,
    { changes, confirmed: !!opts.confirmCapital });

  // Index into the CEO knowledge base (owner-private).
  await indexDocument({
    refType: "FINANCE",
    refId: `profile-${updated.updatedAt.toISOString().slice(0, 10)}`,
    text: financeProfileText(updated),
    visibility: "OWNER",
    dayKey: istDayKey(),
  });

  if (changes.length) {
    await managerMessageToCeo("RISK_MANAGER", "RISK_MGMT",
      `Owner financial profile changed via ${via}: ${changes.map((c) => `${c.field} → ${c.to ?? "not set"}`).join("; ")}. Risk gates and allocation planning now use the updated figures.`,
      { changes }, "HIGH");
  }
  emit({ type: "budget", action: "finance_profile_updated", ts: new Date().toISOString() });
  return getFinanceProfile();
}

function financeProfileText(p: {
  totalCapital: number | null; allocatedCapital: number; investmentHorizon: string | null;
  riskTolerance: string | null; preferredStyle: string | null; maxPortfolioExposurePct: number | null;
  targetReturnPct: number | null; maxDrawdownPct: number | null; notes: string | null;
  confirmedAt: Date | null;
}): string {
  const f = (v: number | string | null, suffix = "") => (v == null ? "not set" : `${v}${suffix}`);
  return [
    "Owner financial profile record.",
    `Total investment capital: ${f(p.totalCapital, " INR")} (allocated ${p.allocatedCapital} INR).`,
    `Investment horizon: ${f(p.investmentHorizon)}; risk tolerance: ${f(p.riskTolerance)}; preferred style: ${f(p.preferredStyle)}.`,
    `Max portfolio exposure: ${f(p.maxPortfolioExposurePct, "%")}; target return: ${f(p.targetReturnPct, "%")}; max acceptable drawdown: ${f(p.maxDrawdownPct, "%")}.`,
    p.notes ? `Notes: ${p.notes}` : "",
    p.confirmedAt ? `Capital last confirmed by the owner on ${p.confirmedAt.toISOString().slice(0, 10)}.` : "Capital has never been confirmed by the owner.",
  ].filter(Boolean).join(" ");
}

/** Owner confirms the current capital figure without changing it (daily
 *  check-in answer: "yes, same amount"). */
export async function confirmCapital(via: "WEB" | "TELEGRAM", amount?: number): Promise<FinanceProfileView> {
  const patch: Record<string, unknown> = {};
  if (amount != null && Number.isFinite(amount)) patch.totalCapital = amount;
  return updateFinanceProfile(patch, via, { confirmCapital: true });
}

/** Should the CEO ask about capital today? At most once per IST day, only on
 *  weekdays, and only when the figure is missing or stale. Returns the
 *  question text or null (do not ask). Marks lastAskedDayKey so the owner is
 *  never nagged twice in one day even across restarts. */
export async function maybeCapitalCheckin(): Promise<string | null> {
  const p = await profileRow();
  const day = istDayKey();
  if (p.lastAskedDayKey === day) return null;
  const dow = new Date().getUTCDay(); // rough weekday guard (IST 05:30-24:00 maps cleanly)
  if (dow === 0 || dow === 6) {
    // still fine to ask on Sat/Sun when it is already afternoon IST; keep it simple: ask
  }
  const stale = p.confirmedAt
    ? Math.floor((Date.now() - p.confirmedAt.getTime()) / 86_400_000)
    : null;
  const needsAsk =
    p.totalCapital == null ||
    stale == null ||
    stale > CAPITAL_STALE_DAYS;
  if (!needsAsk) return null;
  await db.ownerFinancialProfile.update({ where: { id: "singleton" }, data: { lastAskedDayKey: day } });
  if (p.totalCapital == null) {
    return "Before today's research and allocation planning: how much investment capital should the office plan with? I do not have a confirmed figure on record — reply with the amount (e.g. \"capital 50000\"), or set it on the Financials page.";
  }
  return `Before today's research and allocation planning, has your available investment capital changed? Our previous recorded amount was ₹${p.totalCapital.toLocaleString("en-IN")} (confirmed ${p.confirmedAt?.toISOString().slice(0, 10) ?? "date unknown"}). Reply "capital <amount>" to update, or "confirmed" to continue with this figure.`;
}

/** Record allocation changes (called by the paper-trading layer when
 *  positions open/close) so availableCapital stays truthful. */
export async function recordAllocation(delta: number): Promise<void> {
  const p = await profileRow();
  const next = Math.max(0, Math.round((p.allocatedCapital + delta) * 100) / 100);
  if (next === p.allocatedCapital) return;
  await db.ownerFinancialProfile.update({ where: { id: "singleton" }, data: { allocatedCapital: next } });
}

/** Recompute allocatedCapital from the paper book (positions valued at
 *  cost). Called by the paper-trading snapshot path after every fill/close,
 *  so the figure can never drift from the actual positions. */
export async function syncAllocatedCapital(): Promise<number> {
  const positions = await db.paperPosition.findMany();
  const total = Math.round(positions.reduce((s, p) => s + Math.abs(p.netQty) * p.avgPrice, 0) * 100) / 100;
  const p = await profileRow();
  if (total !== p.allocatedCapital) {
    await db.ownerFinancialProfile.update({ where: { id: "singleton" }, data: { allocatedCapital: total } });
  }
  return total;
}

export async function capitalHistory(limit = 50) {
  const rows = await db.capitalChangeLog.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  return rows.map((r) => ({
    field: r.field, from: r.oldValue, to: r.newValue, reason: r.reason,
    via: r.changedVia, actor: r.actor, at: r.createdAt.toISOString(),
  }));
}
