/**
 * Capital ledger, reservations, allocation and enforcement state.
 *
 * Single source of truth for the Boss-assigned trading budget:
 *   Available = Assigned + Realized − Reserved − Invested − Charges
 *   Committed = Reserved + Invested + Charges − Realized
 *   Gross Exposure = marked position value + active reservation exposure
 *
 * Every mutation is serialized per capital account (in-process mutex) and
 * written inside a database transaction with an immutable ledger entry.
 */
import "server-only";
import type { Prisma, CapitalAccount } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getLastLabeledPrice } from "@/lib/prices";
import { getActiveAccount } from "@/lib/paper-accounts";
import {
  dec, add, sub, mul, divCeil, ceil2, floor2, minD, maxD, absD, fmt4, fmt2, toNum, inr, ZERO, type Dec,
} from "./decimal";
export { dec, fmt4, ZERO, add as addD } from "./decimal";
export type { Dec } from "./decimal";

import {
  evaluateOrderMath, serializeComputation, type CapitalOrderRequest, type CapitalComputation,
} from "./compute";
import { checkOwnerConstitution, MAX_VIRTUAL_CAPITAL_INR } from "./owner-constitution";
export { MAX_VIRTUAL_CAPITAL_INR };

export type CapitalScope = "PAPER" | "LIVE";
export type DbClient = Prisma.TransactionClient | typeof db;
const LIVE_VERIFY_MAX_AGE_MS = 24 * 3600 * 1000;
const OWNER_ACTORS = new Set(["BOSS", "OWNER", "USER"]);

export interface CapitalState {
  accountId: string;
  scope: CapitalScope;
  paperAccountId: string | null;
  assigned: Dec;
  reserved: Dec;
  reservedExposure: Dec;
  invested: Dec;
  charges: Dec;
  realized: Dec;
  committed: Dec;
  available: Dec;
  grossExposure: Dec;
  unrealizedPnl: Dec;
  effectiveBudget: Dec | null;
  brokerAvailable: Dec | null;
  brokerVerifiedAt: string | null;
  brokerFresh: boolean;
  liveEnabled: boolean;
  emergencyLocked: boolean;
  emergencyLockReason: string | null;
  utilizationPct: number;
  exposureUnverifiable: boolean;
  unverifiedSymbols: string[];
  reservationCount: number;
  positions: Array<{
    instrumentId: string; symbol: string; qty: number; avgPrice: number; lastPrice: number;
    value: string; unrealized: string;
  }>;
}

export interface CapitalCheck { name: string; ok: boolean; detail: string; }

export interface ReserveResult {
  ok: boolean;
  code?: string;
  detail?: string;
  checks: CapitalCheck[];
  state: CapitalState | null;
  computation?: CapitalComputation;
  reservation?: { id: string; orderId: string; reservedAmount: string };
}

/* ─────────────────────────── mutex ─────────────────────────── */

const chains = new Map<string, Promise<void>>();
export async function withAccountLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const chained = prev.then(() => gate);
  chains.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (chains.get(key) === chained) chains.delete(key);
  }
}

/* ─────────────────────────── account resolution ─────────────────────────── */

export async function ensurePaperCapitalAccount(
  pa: { id: string; initialCapital: number },
  q: DbClient = db,
): Promise<CapitalAccount> {
  const existing = await q.capitalAccount.findUnique({ where: { paperAccountId: pa.id } });
  if (existing) return existing;
  const cappedInitial = Math.min(pa.initialCapital, 1000);
  const assigned = cappedInitial > 0 ? floor2(dec(cappedInitial)) : ZERO;
  let cap: CapitalAccount;
  try {
    cap = await q.capitalAccount.create({
      data: { scope: "PAPER", paperAccountId: pa.id, assignedCapital: fmt4(assigned) },
    });
  } catch (e) {
    const again = await q.capitalAccount.findUnique({ where: { paperAccountId: pa.id } });
    if (again) return again;
    throw e;
  }
  if (assigned > 0n) {
    const state = await computeState(q, cap);
    await appendLedger(q, cap.id, {
      type: "ALLOCATION", amount: assigned, state, actor: "BOSS",
      reason: "Initial virtual capital of the paper account allocated as the trading budget",
      refType: "PaperAccount", refId: pa.id,
      metadata: { source: "PAPER_ACCOUNT_INITIAL_CAPITAL" },
    });
  }
  return cap;
}

export async function ensureLiveCapitalAccount(q: DbClient = db): Promise<CapitalAccount> {
  const existing = await q.capitalAccount.findFirst({ where: { scope: "LIVE" } });
  if (existing) return existing;
  try {
    return await q.capitalAccount.create({
      data: { scope: "LIVE", assignedCapital: fmt4(ZERO), liveEnabled: false },
    });
  } catch (e) {
    const again = await q.capitalAccount.findFirst({ where: { scope: "LIVE" } });
    if (again) return again;
    throw e;
  }
}

export async function resolveCapitalAccount(opts?: { scope?: CapitalScope; paperAccountId?: string }): Promise<CapitalAccount> {
  const scope = opts?.scope ?? "PAPER";
  if (scope === "LIVE") return ensureLiveCapitalAccount();
  const pa = opts?.paperAccountId
    ? await db.paperAccount.findUnique({ where: { id: opts.paperAccountId } })
    : await getActiveAccount();
  if (!pa) throw new Error("PAPER_ACCOUNT_NOT_FOUND");
  return ensurePaperCapitalAccount(pa);
}

/* ─────────────────────────── state computation ─────────────────────────── */

export async function buildPriceMapForPaper(paperAccountId: string | null): Promise<Map<string, number | null>> {
  const pa = paperAccountId
    ? await db.paperAccount.findUnique({ where: { id: paperAccountId } })
    : await db.paperAccount.findFirst({ where: { isDefault: true } });
  if (!pa) return new Map();
  const cap = await ensurePaperCapitalAccount(pa);
  return buildPriceMap(cap);
}

export async function buildPriceMap(account: CapitalAccount): Promise<Map<string, number | null>> {
  const map = new Map<string, number | null>();
  if (account.scope !== "PAPER" || !account.paperAccountId) return map;
  const pa = await db.paperAccount.findUnique({ where: { id: account.paperAccountId } });
  const where = pa?.isDefault
    ? { OR: [{ accountId: pa.id }, { accountId: null }] }
    : { accountId: account.paperAccountId };
  const rows = await db.paperPosition.findMany({ where, select: { instrumentId: true } });
  for (const r of rows) {
    if (map.has(r.instrumentId)) continue;
    const lp = await getLastLabeledPrice(r.instrumentId).catch(() => null);
    map.set(r.instrumentId, lp?.price ?? null);
  }
  return map;
}

export async function computeState(
  q: DbClient,
  account: CapitalAccount,
  priceMap?: Map<string, number | null>,
): Promise<CapitalState> {
  const scope: CapitalScope = account.scope === "LIVE" ? "LIVE" : "PAPER";
  // Capital Constitution: never report more than the configured hard cap,
  // even for legacy/over-limit accounts.
  const assigned = minD(dec(account.assignedCapital), dec(1000));
  const reservations = await q.capitalReservation.findMany({
    where: { capitalAccountId: account.id, status: "ACTIVE" },
  });
  let reserved = ZERO;
  let reservedExposure = ZERO;
  for (const r of reservations) {
    reserved += dec(r.reservedAmount);
    reservedExposure += dec(r.exposureAmount);
  }
  const positions: CapitalState["positions"] = [];
  let invested = ZERO;
  let grossPositions = ZERO;
  let unrealized = ZERO;
  let exposureUnverifiable = false;
  const unverifiedSymbols: string[] = [];

  if (scope === "PAPER" && account.paperAccountId) {
    const pa = await q.paperAccount.findUnique({ where: { id: account.paperAccountId } });
    const where = pa?.isDefault
      ? { OR: [{ accountId: pa.id }, { accountId: null }] }
      : { accountId: account.paperAccountId };
    const rows = await q.paperPosition.findMany({ where, include: { instrument: true } });
    for (const p of rows) {
      if (!p.netQty) continue;
      const avg = dec(p.avgPrice);
      const qty = BigInt(Math.abs(p.netQty));
      invested += avg * qty;
      let last: number | null;
      if (priceMap) last = priceMap.get(p.instrumentId) ?? null;
      else {
        const lp = await getLastLabeledPrice(p.instrumentId).catch(() => null);
        last = lp?.price ?? null;
      }
      if (last == null) {
        exposureUnverifiable = true;
        unverifiedSymbols.push(p.instrument.symbol);
        last = p.avgPrice;
      }
      const lastD = dec(last);
      const value = lastD * qty;
      const pnl = (lastD - avg) * qty;
      grossPositions += value;
      unrealized += pnl;
      positions.push({
        instrumentId: p.instrumentId, symbol: p.instrument.symbol, qty: p.netQty,
        avgPrice: p.avgPrice, lastPrice: last, value: fmt2(value), unrealized: fmt2(pnl),
      });
    }
  }

  const ledgerRows = await q.capitalLedgerEntry.findMany({
    where: { capitalAccountId: account.id, type: { in: ["CHARGE", "REALIZE"] } },
    select: { type: true, amount: true },
  });
  let charges = ZERO;
  let realized = ZERO;
  for (const e of ledgerRows) {
    if (e.type === "CHARGE") charges += dec(e.amount);
    else realized += dec(e.amount);
  }

  const committed = reserved + invested + charges - realized;
  const brokerAvailable = account.brokerAvailableCapital != null ? dec(account.brokerAvailableCapital) : null;
  const verifiedAt = account.brokerVerifiedAt ? new Date(account.brokerVerifiedAt).getTime() : null;
  const brokerFresh = brokerAvailable != null && verifiedAt != null && (Date.now() - verifiedAt) <= LIVE_VERIFY_MAX_AGE_MS;
  const effectiveBudget = scope === "LIVE"
    ? (brokerFresh && brokerAvailable != null ? minD(assigned, brokerAvailable) : null)
    : assigned;
  const available = scope === "LIVE" && effectiveBudget == null
    ? ZERO
    : (effectiveBudget as Dec) - committed;
  const grossExposure = grossPositions + reservedExposure;
  const utilizationPct = assigned > 0n
    ? Math.round((Number(committed) / Number(assigned)) * 10000) / 100
    : 0;

  return {
    accountId: account.id, scope, paperAccountId: account.paperAccountId,
    assigned, reserved, reservedExposure, invested, charges, realized, committed, available,
    grossExposure, unrealizedPnl: unrealized, effectiveBudget,
    brokerAvailable, brokerVerifiedAt: account.brokerVerifiedAt ? new Date(account.brokerVerifiedAt).toISOString() : null,
    brokerFresh, liveEnabled: account.liveEnabled,
    emergencyLocked: account.emergencyLocked, emergencyLockReason: account.emergencyLockReason,
    utilizationPct, exposureUnverifiable, unverifiedSymbols,
    reservationCount: reservations.length, positions,
  };
}

export function stateSummary(s: CapitalState) {
  return {
    scope: s.scope, assigned: fmt2(s.assigned), available: fmt2(s.available), reserved: fmt2(s.reserved),
    invested: fmt2(s.invested), charges: fmt2(s.charges), realized: fmt2(s.realized),
    committed: fmt2(s.committed), grossExposure: fmt2(s.grossExposure),
    effectiveBudget: s.effectiveBudget != null ? fmt2(s.effectiveBudget) : null,
    utilizationPct: s.utilizationPct, emergencyLocked: s.emergencyLocked,
  };
}

export function stateView(s: CapitalState, account: CapitalAccount) {
  return {
    accountId: account.id, scope: s.scope, paperAccountId: s.paperAccountId,
    assignedCapital: toNum(s.assigned), availableCapital: toNum(s.available),
    reservedCapital: toNum(s.reserved), investedCapital: toNum(s.invested),
    realizedPnl: toNum(s.realized), unrealizedPnl: toNum(s.unrealizedPnl),
    charges: toNum(s.charges), remainingBudget: toNum(s.available),
    grossExposure: toNum(s.grossExposure), committedCapital: toNum(s.committed),
    effectiveBudget: s.effectiveBudget != null ? toNum(s.effectiveBudget) : null,
    utilizationPct: s.utilizationPct,
    emergencyLocked: s.emergencyLocked, emergencyLockReason: s.emergencyLockReason,
    liveEnabled: s.liveEnabled,
    brokerAvailableCapital: s.brokerAvailable != null ? toNum(s.brokerAvailable) : null,
    brokerVerifiedAt: s.brokerVerifiedAt, brokerFresh: s.brokerFresh,
    exposureUnverifiable: s.exposureUnverifiable, unverifiedSymbols: s.unverifiedSymbols,
    reservationCount: s.reservationCount, positions: s.positions,
    formatted: {
      assigned: inr(s.assigned), available: inr(s.available), reserved: inr(s.reserved),
      invested: inr(s.invested), realized: inr(s.realized), unrealized: inr(s.unrealizedPnl),
      charges: inr(s.charges), remaining: inr(s.available), grossExposure: inr(s.grossExposure),
      maxExposure: inr(s.effectiveBudget ?? ZERO), committed: inr(s.committed),
    },
  };
}

/* ─────────────────────────── ledger append ─────────────────────────── */

export async function appendLedger(
  q: DbClient, accountId: string,
  e: {
    type: string; amount: Dec; state: CapitalState;
    refType?: string; refId?: string; actor: string; reason?: string;
    metadata?: Record<string, unknown>;
  },
) {
  const agg = await q.capitalLedgerEntry.aggregate({
    where: { capitalAccountId: accountId }, _max: { seq: true },
  });
  const seq = (agg._max.seq ?? 0) + 1;
  return q.capitalLedgerEntry.create({
    data: {
      capitalAccountId: accountId, seq, type: e.type, amount: fmt4(e.amount),
      assignedAfter: fmt4(e.state.assigned), reservedAfter: fmt4(e.state.reserved),
      investedAfter: fmt4(e.state.invested), chargesAfter: fmt4(e.state.charges),
      realizedAfter: fmt4(e.state.realized), availableAfter: fmt4(e.state.available),
      refType: e.refType ?? null, refId: e.refId ?? null,
      actor: e.actor, reason: e.reason ?? null,
      metadataJson: JSON.stringify(e.metadata ?? {}),
    },
  });
}

async function getSlippageBps(): Promise<number> {
  try {
    const cfg = await db.budgetConfig.findFirst();
    const v = cfg?.slippageBpsPerSide;
    return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 8;
  } catch {
    return 8;
  }
}

/* ─────────────────────────── limit checks ─────────────────────────── */

export function checkLimits(
  account: CapitalAccount, state: CapitalState, math: CapitalComputation,
): { ok: boolean; code?: string; detail?: string; checks: CapitalCheck[] } {
  const checks: CapitalCheck[] = [];
  const firstRef: { cur: { code: string; detail: string } | null } = { cur: null };
  const addCheck = (name: string, ok: boolean, detail: string, code: string) => {
    checks.push({ name, ok, detail });
    if (!ok && !firstRef.cur) firstRef.cur = { code, detail };
  };
  const budget = state.effectiveBudget ?? ZERO;

  addCheck("CAPITAL_ALLOCATED", state.assigned > 0n,
    state.assigned > 0n ? `Assigned capital ${inr(state.assigned)}` : "No trading capital has been allocated by Boss",
    "NO_CAPITAL_ALLOCATED");
  addCheck("EMERGENCY_LOCK", !account.emergencyLocked,
    account.emergencyLocked ? `Emergency trading lock engaged${account.emergencyLockReason ? `: ${account.emergencyLockReason}` : ""}` : "Emergency lock not engaged",
    "CAPITAL_EMERGENCY_LOCK");
  if (state.scope === "LIVE") {
    addCheck("LIVE_TRADING_ENABLED", account.liveEnabled,
      account.liveEnabled ? "Live trading explicitly enabled" : "Live trading is disabled by default",
      "LIVE_TRADING_DISABLED");
    addCheck("BROKER_BALANCE_VERIFIED", state.effectiveBudget != null,
      state.effectiveBudget != null
        ? `Verified broker capital ${inr(state.brokerAvailable ?? ZERO)}; effective budget ${inr(state.effectiveBudget)}`
        : "Verified broker available capital is unavailable or stale — live trading fails closed",
      "BROKER_BALANCE_UNAVAILABLE");
  }
  addCheck("EXPOSURE_VERIFIABLE", !state.exposureUnverifiable,
    state.exposureUnverifiable
      ? `Cannot verify current exposure for: ${state.unverifiedSymbols.join(", ")}`
      : "Current exposure verified",
    "EXPOSURE_UNVERIFIABLE");
  addCheck("MAX_LOSS_WITHIN_AVAILABLE", math.maxLossWithCosts <= state.available,
    `Max possible loss incl. costs ${inr(math.maxLossWithCosts)} vs available ${inr(state.available)}`,
    "MAX_LOSS_EXCEEDS_AVAILABLE");
  addCheck("AVAILABLE_CAPITAL", math.required <= state.available,
    `Order requires ${inr(math.required)} (exposure ${inr(math.exposure)} + charges ${inr(math.chargesEstimate)} + slippage ${inr(math.slippageEstimate)}) but only ${inr(state.available)} is available`,
    "INSUFFICIENT_AVAILABLE_CAPITAL");
  addCheck("COMMITTED_WITHIN_BUDGET", state.committed + math.required <= budget,
    `Committed ${inr(state.committed)} + required ${inr(math.required)} vs budget ${inr(budget)}`,
    "COMMITTED_EXCEEDS_BUDGET");
  addCheck("GROSS_EXPOSURE_WITHIN_BUDGET", state.grossExposure + math.exposure <= budget,
    `Gross exposure ${inr(state.grossExposure)} + proposed ${inr(math.exposure)} vs budget ${inr(budget)}`,
    "GROSS_EXPOSURE_EXCEEDS_BUDGET");

  return firstRef.cur ? { ok: false, code: firstRef.cur.code, detail: firstRef.cur.detail, checks } : { ok: true, checks };
}

/* ─────────────────────────── rejection record ─────────────────────────── */

export async function recordRejection(
  account: CapitalAccount | null, req: CapitalOrderRequest | null,
  code: string, detail: string, checks: CapitalCheck[], state: CapitalState | null,
  meta: { actor?: string; source?: string; orderId?: string } = {},
) {
  try {
    await db.capitalRejection.create({
      data: {
        capitalAccountId: account?.id ?? null, scope: account?.scope ?? "PAPER",
        code, detail: detail.slice(0, 1000), symbol: req?.symbol ?? null, side: req?.side ?? null,
        qty: req?.qty ?? null, price: req?.price != null ? String(req.price) : null,
        instrumentClass: req?.instrumentClass ?? null,
        requestedBy: meta.actor ?? null, source: meta.source ?? null, orderId: meta.orderId ?? null,
        checksJson: JSON.stringify(checks), stateJson: JSON.stringify(state ? stateSummary(state) : {}),
      },
    });
    if (account && state) {
      await appendLedger(db, account.id, {
        type: "REJECTION", amount: ZERO, state, actor: meta.actor ?? "SYSTEM",
        reason: `${code}: ${detail}`.slice(0, 500), refType: "PaperOrder", refId: meta.orderId,
        metadata: { code, symbol: req?.symbol ?? null },
      });
    }
    await audit(meta.actor ?? "SYSTEM", "CAPITAL_ORDER_REJECTED", "CapitalAccount", account?.id ?? null,
      `${code}: ${detail}`.slice(0, 500), { code, symbol: req?.symbol ?? null, checks });
  } catch {
    /* recording must never allow the order through */
  }
}

/* ─────────────────────────── reserve ─────────────────────────── */

export async function reserveForOrder(
  orderId: string, req: CapitalOrderRequest,
  opts: { actor?: string; source?: string; paperAccountId?: string; reservationOrderQty?: number; alreadyFilledQty?: number } = {},
): Promise<ReserveResult> {
  const actor = opts.actor ?? "SYSTEM";
  const source = opts.source ?? "PAPER_ORDER";
  let account: CapitalAccount;
  try {
    account = await resolveCapitalAccount({ scope: "PAPER", paperAccountId: opts.paperAccountId });
  } catch (e) {
    return { ok: false, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: (e as Error).message, checks: [], state: null };
  }
  return withAccountLock(account.id, async () => {
    const fresh = await db.capitalAccount.findUnique({ where: { id: account.id } });
    if (!fresh) return { ok: false, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: "capital account missing", checks: [], state: null };
    const slippageBps = await getSlippageBps();
    let math: CapitalComputation;
    try {
      math = await evaluateOrderMath(req, slippageBps);
    } catch (e) {
      const detail = (e as Error).message;
      const state = await computeState(db, fresh);
      await recordRejection(fresh, req, "CHARGE_ESTIMATE_UNAVAILABLE", detail, [], state, { actor, source, orderId });
      return { ok: false, code: "CHARGE_ESTIMATE_UNAVAILABLE", detail, checks: [], state };
    }
    if (!math.ok) {
      const state = await computeState(db, fresh);
      const code = math.code ?? "CAPITAL_REJECTED";
      const detail = math.detail ?? "capital check rejected the order";
      await recordRejection(fresh, req, code, detail, [], state, { actor, source, orderId });
      return { ok: false, code, detail, checks: [], state, computation: math };
    }
    const priceMap = await buildPriceMap(fresh);
    const state = await computeState(db, fresh, priceMap);
    const verdict = checkLimits(fresh, state, math);
    if (!verdict.ok) {
      await recordRejection(fresh, req, verdict.code!, verdict.detail!, verdict.checks, state, { actor, source, orderId });
      return { ok: false, code: verdict.code!, detail: verdict.detail!, checks: verdict.checks, state, computation: math };
    }
    try {
      const result = await db.$transaction(async (tx): Promise<ReserveResult> => {
        const existing = await tx.capitalReservation.findUnique({ where: { orderId } });
        if (existing && existing.status === "ACTIVE") {
          return { ok: false, code: "DUPLICATE_ORDER", detail: `order ${orderId} already has a capital reservation`, checks: verdict.checks, state };
        }
        const resData = {
          capitalAccountId: fresh.id, orderId, symbol: req.symbol, side: req.side ?? "BUY",
          instrumentClass: math.instrumentClass, orderQty: opts.reservationOrderQty ?? req.qty ?? 1,
          filledQty: opts.alreadyFilledQty ?? 0,
          initialReservedAmount: fmt4(math.required), reservedAmount: fmt4(math.required),
          exposureAmount: fmt4(math.exposure), maxLossAmount: fmt4(math.maxLossWithCosts),
          chargesEstimate: fmt4(math.chargesEstimate), slippageEstimate: fmt4(math.slippageEstimate),
          status: "ACTIVE", releasedAt: null, reason: null,
        };
        const reservation = existing
          ? await tx.capitalReservation.update({ where: { id: existing.id }, data: resData })
          : await tx.capitalReservation.create({ data: resData });
        const after = await computeState(tx, fresh, priceMap);
        await appendLedger(tx, fresh.id, {
          type: "RESERVE", amount: math.required, state: after, refType: "PaperOrder", refId: orderId,
          actor, reason: `Reserved for ${req.symbol} ${req.side} ${req.qty}`,
          metadata: {
            exposure: fmt4(math.exposure), charges: fmt4(math.chargesEstimate),
            slippage: fmt4(math.slippageEstimate), maxLoss: fmt4(math.maxLossWithCosts),
          },
        });
        await appendLedger(tx, fresh.id, {
          type: "APPROVAL", amount: ZERO, state: after, refType: "PaperOrder", refId: orderId,
          actor, reason: `Capital approved for ${req.symbol} ${req.side} ${req.qty}`,
          metadata: { required: fmt4(math.required), exposure: fmt4(math.exposure) },
        });
        return { ok: true, checks: verdict.checks, state: after, computation: math, reservation: { id: reservation.id, orderId, reservedAmount: reservation.reservedAmount } };
      });
      if (result.ok) {
        await audit(actor, "CAPITAL_ORDER_APPROVED", "PaperOrder", orderId,
          `Capital approved: ${req.symbol} ${req.side} ${req.qty} requires ${inr(math.required)} (exposure ${inr(math.exposure)}, charges ${inr(math.chargesEstimate)}, slippage ${inr(math.slippageEstimate)})`,
          { checks: verdict.checks, state: stateSummary(state) }).catch(() => {});
      }
      return result;
    } catch (e) {
      const detail = `Capital reservation failed: ${(e as Error).message}`;
      await recordRejection(fresh, req, "CAPITAL_RESERVATION_FAILED", detail, verdict.checks, state, { actor, source, orderId });
      return { ok: false, code: "CAPITAL_RESERVATION_FAILED", detail, checks: verdict.checks, state };
    }
  });
}

/* ─────────────────────────── settle fill ─────────────────────────── */

export async function settleCapitalFill(
  tx: Prisma.TransactionClient,
  p: {
    orderId: string; paperAccountId: string | null; side: string;
    orderQty: number; filledQty: number; fillPrice: number; chargesTotal: number;
    action: "OPENED" | "INCREASED" | "REDUCED" | "CLOSED" | "UNCHANGED";
    realizedGross?: number; priceMap?: Map<string, number | null>; actor?: string;
  },
): Promise<CapitalState | null> {
  if (p.action === "UNCHANGED") return null;
  const pa = p.paperAccountId
    ? await tx.paperAccount.findUnique({ where: { id: p.paperAccountId } })
    : await tx.paperAccount.findFirst({ where: { isDefault: true } });
  if (!pa) throw new Error("CAPITAL_ACCOUNT_UNAVAILABLE");
  const cap = await ensurePaperCapitalAccount(pa, tx);
  const charges = dec(p.chargesTotal);
  const actor = p.actor ?? "SYSTEM";
  const isEntry = p.action === "OPENED" || p.action === "INCREASED";

  if (isEntry) {
    const res = await tx.capitalReservation.findUnique({ where: { orderId: p.orderId } });
    if (!res || res.status === "RELEASED") throw new Error("CAPITAL_RESERVATION_MISSING");
    const initial = dec(res.initialReservedAmount);
    const reserved = dec(res.reservedAmount);
    const orderQty = Math.max(1, p.orderQty);
    const remainingBefore = Math.max(1, orderQty - res.filledQty);
    const consumedRaw = divCeil(initial * BigInt(p.filledQty), BigInt(remainingBefore));
    const consumed = consumedRaw > reserved ? reserved : consumedRaw;
    const newReserved = reserved - consumed;
    const newFilled = res.filledQty + p.filledQty;
    const status = newFilled >= orderQty || newReserved <= 0n ? "CONSUMED" : "ACTIVE";
    await tx.capitalReservation.update({
      where: { id: res.id },
      data: {
        reservedAmount: fmt4(newReserved), filledQty: newFilled, status,
        releasedAt: status === "CONSUMED" ? new Date() : null,
      },
    });
    const after = await computeState(tx, cap, p.priceMap);
    if (consumed > 0n) {
      await appendLedger(tx, cap.id, {
        type: "RELEASE", amount: -consumed, state: after, refType: "PaperOrder", refId: p.orderId,
        actor, reason: `Reservation consumed by fill ${p.filledQty}/${orderQty}`,
        metadata: { consumed: fmt4(consumed), remainingReserved: fmt4(newReserved), status },
      });
    }
    const fillValue = dec(p.fillPrice) * BigInt(p.filledQty);
    await appendLedger(tx, cap.id, {
      type: "FILL", amount: fillValue, state: after, refType: "PaperOrder", refId: p.orderId,
      actor, reason: `Fill ${p.side} ${p.filledQty} @ ₹${p.fillPrice}`, metadata: { action: p.action },
    });
    if (charges > 0n) {
      await appendLedger(tx, cap.id, {
        type: "CHARGE", amount: charges, state: after, refType: "PaperOrder", refId: p.orderId,
        actor, reason: `Trading charges for fill ${p.orderId}`,
      });
    }
    return after;
  }

  // exit fill: release any leftover reservation, book realized P&L and charges
  const res = await tx.capitalReservation.findUnique({ where: { orderId: p.orderId } });
  if (res && res.status === "ACTIVE") {
    const remaining = dec(res.reservedAmount);
    await tx.capitalReservation.update({
      where: { id: res.id },
      data: { reservedAmount: fmt4(ZERO), status: "RELEASED", releasedAt: new Date(), reason: "exit fill" },
    });
    const afterRel = await computeState(tx, cap, p.priceMap);
    if (remaining > 0n) {
      await appendLedger(tx, cap.id, {
        type: "RELEASE", amount: -remaining, state: afterRel, refType: "PaperOrder", refId: p.orderId,
        actor, reason: "Reservation released on exit fill",
      });
    }
  }
  const after = await computeState(tx, cap, p.priceMap);
  const realizedGross = dec(p.realizedGross ?? 0);
  await appendLedger(tx, cap.id, {
    type: "REALIZE", amount: realizedGross, state: after, refType: "PaperOrder", refId: p.orderId,
    actor, reason: `Realized P&L on ${p.action} ${p.side} ${p.filledQty} @ ₹${p.fillPrice}`,
    metadata: { closingQty: p.filledQty },
  });
  if (charges > 0n) {
    await appendLedger(tx, cap.id, {
      type: "CHARGE", amount: charges, state: after, refType: "PaperOrder", refId: p.orderId,
      actor, reason: `Trading charges for exit ${p.orderId}`,
    });
  }
  return after;
}

/* ─────────────────────────── release ─────────────────────────── */

export async function releaseReservation(orderId: string, reason: string, actor = "SYSTEM") {
  const res = await db.capitalReservation.findUnique({ where: { orderId } });
  if (!res || res.status !== "ACTIVE") return { ok: true as const, released: 0 };
  return withAccountLock(res.capitalAccountId, async () => {
    const fresh = await db.capitalReservation.findUnique({ where: { orderId } });
    if (!fresh || fresh.status !== "ACTIVE") return { ok: true as const, released: 0 };
    const account = await db.capitalAccount.findUnique({ where: { id: fresh.capitalAccountId } });
    if (!account) return { ok: true as const, released: 0 };
    const remaining = dec(fresh.reservedAmount);
    const priceMap = await buildPriceMap(account);
    await db.$transaction(async (tx) => {
      await tx.capitalReservation.update({
        where: { id: fresh.id },
        data: { reservedAmount: fmt4(ZERO), status: "RELEASED", releasedAt: new Date(), reason: reason.slice(0, 200) },
      });
      const after = await computeState(tx, account, priceMap);
      if (remaining > 0n) {
        await appendLedger(tx, account.id, {
          type: "RELEASE", amount: -remaining, state: after, refType: "PaperOrder", refId: orderId,
          actor, reason: reason.slice(0, 200),
        });
      }
    });
    await audit(actor, "CAPITAL_RESERVATION_RELEASED", "PaperOrder", orderId,
      `Released ${inr(remaining)}: ${reason}`, {}).catch(() => {});
    return { ok: true as const, released: toNum(remaining) };
  });
}

/* ─────────────────────────── pending-fill revalidation ─────────────────────────── */

export async function revalidatePendingFill(
  order: { id: string; qty: number; side: string; accountId: string | null },
  fillQty: number, fillPrice: number, chargesTotal: number,
): Promise<{ ok: boolean; code?: string; detail?: string }> {
  const res = await db.capitalReservation.findUnique({ where: { orderId: order.id } });
  if (!res) {
    return { ok: false, code: "CAPITAL_RESERVATION_MISSING", detail: "entry order has no capital reservation — fill blocked (fail closed)" };
  }
  if (res.status !== "ACTIVE") {
    return { ok: false, code: "CAPITAL_RESERVATION_NOT_ACTIVE", detail: `reservation status ${res.status} — fill blocked` };
  }
  const account = await db.capitalAccount.findUnique({ where: { id: res.capitalAccountId } });
  if (!account) return { ok: false, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: "capital account missing" };
  if (account.emergencyLocked) {
    return { ok: false, code: "CAPITAL_EMERGENCY_LOCK", detail: "Emergency trading lock is engaged" };
  }
  const priceMap = await buildPriceMap(account);
  const state = await computeState(db, account, priceMap);
  const reserved = dec(res.reservedAmount);
  const perUnitSlip = divCeil(dec(res.slippageEstimate), BigInt(Math.max(1, res.orderQty)));
  const slip = perUnitSlip * BigInt(fillQty);
  const required = dec(fillPrice) * BigInt(fillQty) + dec(chargesTotal) + slip;
  if (required > reserved) {
    const extra = required - reserved;
    if (extra > state.available) {
      const detail = `Pending fill at ₹${fillPrice} needs ${inr(required)} but reservation ${inr(reserved)} + available ${inr(state.available)} is insufficient`;
      await recordRejection(account, {
        symbol: res.symbol, side: res.side as "BUY" | "SELL", qty: fillQty, price: fillPrice,
        instrumentClass: res.instrumentClass as CapitalOrderRequest["instrumentClass"],
      }, "INSUFFICIENT_AVAILABLE_CAPITAL", detail, [], state, { actor: "SYSTEM", source: "PENDING_FILL_REVALIDATION", orderId: order.id });
      return { ok: false, code: "INSUFFICIENT_AVAILABLE_CAPITAL", detail };
    }
    await db.$transaction(async (tx) => {
      await tx.capitalReservation.update({
        where: { id: res.id },
        data: {
          reservedAmount: fmt4(reserved + extra),
          initialReservedAmount: fmt4(dec(res.initialReservedAmount) + extra),
        },
      });
      const after = await computeState(tx, account, priceMap);
      await appendLedger(tx, account.id, {
        type: "RESERVE", amount: extra, state: after, refType: "PaperOrder", refId: order.id,
        actor: "SYSTEM", reason: `Top-up reservation for pending fill at ₹${fillPrice}`,
      });
    });
  }
  return { ok: true };
}

/* ─────────────────────────── Boss allocation ─────────────────────────── */

export interface AllocateInput {
  scope?: CapitalScope;
  paperAccountId?: string;
  action: "SET" | "INCREASE" | "DECREASE";
  amount: number | string;
  actor?: string;
  reason?: string;
  confirm?: boolean;
}

export async function allocateCapital(input: AllocateInput) {
  const actor = String(input.actor ?? "BOSS").toUpperCase();
  if (!OWNER_ACTORS.has(actor)) {
    return { ok: false as const, code: "UNAUTHORIZED_ACTOR", detail: "Only Boss (owner) can allocate or change the trading budget" };
  }
  let raw: Dec;
  try {
    raw = dec(input.amount);
  } catch {
    return { ok: false as const, code: "INVALID_AMOUNT", detail: "amount must be a positive number" };
  }
  if (raw <= 0n) return { ok: false as const, code: "INVALID_AMOUNT", detail: "amount must be greater than zero" };
      if (raw > dec(MAX_VIRTUAL_CAPITAL_INR)) return { ok: false as const, code: "CAPITAL_LIMIT_EXCEEDED", detail: `virtual capital allocation cannot exceed ₹${MAX_VIRTUAL_CAPITAL_INR} per user` };
  if (raw > dec(1_000_000_000_000)) return { ok: false as const, code: "INVALID_AMOUNT", detail: "amount is too large" };
  if (raw % 100n !== 0n) return { ok: false as const, code: "INVALID_AMOUNT", detail: "amount may have at most 2 decimal places (paise)" };
  const action = input.action;
  if (!["SET", "INCREASE", "DECREASE"].includes(action)) {
    return { ok: false as const, code: "INVALID_ACTION", detail: "action must be SET, INCREASE or DECREASE" };
  }
  let account: CapitalAccount;
  try {
    account = await resolveCapitalAccount({ scope: input.scope ?? "PAPER", paperAccountId: input.paperAccountId });
  } catch (e) {
    return { ok: false as const, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: (e as Error).message };
  }
  // Owner-level capital constitution: cumulative virtual capital across ALL
  // paper accounts must stay within ₹1,000. The owner-wide lock serializes the
  // check and the write across accounts so concurrent requests on different
  // accounts cannot both pass the owner check (single-writer SQLite app).
  return withAccountLock("OWNER_CAPITAL", async () => {
  if (action === "SET" || action === "INCREASE") {
    const ownerId = "OWNER";
    const excludeId = account.paperAccountId ?? undefined;
    let proposedAdditional: Dec;
    if (action === "SET") {
      proposedAdditional = raw;
    } else {
      const beforeState = await computeState(db, account, await buildPriceMap(account));
      proposedAdditional = beforeState.assigned + raw;
    }
    if (proposedAdditional > 0n) {
      const ownerViolation = await checkOwnerConstitution(ownerId, proposedAdditional, db, excludeId);
      if (ownerViolation) {
        return { ok: false as const, code: ownerViolation.code, detail: ownerViolation.detail };
      }
    }
  }
  return withAccountLock(account.id, async () => {
    const fresh = await db.capitalAccount.findUnique({ where: { id: account.id } });
    if (!fresh) return { ok: false as const, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: "capital account missing" };
    const priceMap = await buildPriceMap(fresh);
    const state = await computeState(db, fresh, priceMap);
    const current = state.assigned;
    let next: Dec;
    if (action === "SET") next = raw;
    else if (action === "INCREASE") next = current + raw;
    else next = current - raw;
    if (next < 0n) {
      return { ok: false as const, code: "INVALID_AMOUNT", detail: `decrease of ${inr(raw)} exceeds assigned capital ${inr(current)}` };
    }
    if (next > dec(1000)) {
      return { ok: false as const, code: "CAPITAL_LIMIT_EXCEEDED", detail: `allocation ${inr(next)} exceeds maximum virtual capital of ₹1,000 per user` };
    }
    if (action === "DECREASE" && input.confirm !== true) {
      return { ok: false as const, code: "CONFIRMATION_REQUIRED", detail: "Decreasing the allocation requires explicit confirmation (confirm: true)" };
    }
    if (next < state.committed) {
      return {
        ok: false as const, code: "ALLOCATION_BELOW_COMMITTED",
        detail: `New allocation ${inr(next)} is below committed capital ${inr(state.committed)} (reserved ${inr(state.reserved)} + invested ${inr(state.invested)} + charges ${inr(state.charges)} − realized ${inr(state.realized)})`,
      };
    }
    const delta = next - current;
    const ledgerType = action === "SET" ? "ALLOCATION" : action === "INCREASE" ? "INCREASE" : "DECREASE";
    const updated = await db.$transaction(async (tx) => {
      const acc = await tx.capitalAccount.update({ where: { id: fresh.id }, data: { assignedCapital: fmt4(next) } });
      if (fresh.scope === "PAPER" && fresh.paperAccountId) {
        await tx.paperAccount.update({ where: { id: fresh.paperAccountId }, data: { initialCapital: toNum(next) } });
        const pa = await tx.paperAccount.findUnique({ where: { id: fresh.paperAccountId } });
        if (pa?.isDefault) {
          await tx.riskConfig.update({ where: { id: "default" }, data: { capital: toNum(next) } }).catch(() => {});
        }
      }
      const after = await computeState(tx, acc, priceMap);
      await appendLedger(tx, acc.id, {
        type: ledgerType, amount: delta, state: after, actor: "BOSS",
        reason: input.reason?.slice(0, 300) || `Boss ${action.toLowerCase()} allocation to ${inr(next)}`,
        metadata: { action, previousAssigned: fmt4(current), newAssigned: fmt4(next), scope: fresh.scope },
      });
      return { acc, after };
    });
    await audit("BOSS", "CAPITAL_ALLOCATED", "CapitalAccount", fresh.id,
      `Boss ${action}: assigned capital ${inr(current)} → ${inr(next)} (${fresh.scope})`,
      { action, previousAssigned: fmt4(current), newAssigned: fmt4(next), reason: input.reason ?? null }).catch(() => {});
    return { ok: true as const, previousAssigned: current, newAssigned: next, state: updated.after, account: updated.acc };
  });
  });
}

/* ─────────────────────────── emergency lock ─────────────────────────── */

export async function setEmergencyLock(input: {
  engage: boolean; reason?: string; actor?: string; scope?: CapitalScope; paperAccountId?: string;
}) {
  const actor = String(input.actor ?? "BOSS").toUpperCase();
  if (!OWNER_ACTORS.has(actor) && actor !== "SYSTEM") {
    return { ok: false as const, code: "UNAUTHORIZED_ACTOR", detail: "Only Boss (owner) can change the emergency trading lock" };
  }
  let account: CapitalAccount;
  try {
    account = await resolveCapitalAccount({ scope: input.scope ?? "PAPER", paperAccountId: input.paperAccountId });
  } catch (e) {
    return { ok: false as const, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: (e as Error).message };
  }
  const result = await withAccountLock(account.id, async () => {
    const fresh = await db.capitalAccount.findUnique({ where: { id: account.id } });
    if (!fresh) return { ok: false as const, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: "capital account missing" };
    const priceMap = await buildPriceMap(fresh);
    const updated = await db.$transaction(async (tx) => {
      const acc = await tx.capitalAccount.update({
        where: { id: fresh.id },
        data: input.engage
          ? { emergencyLocked: true, emergencyLockReason: (input.reason ?? "Emergency trading lock engaged by Boss").slice(0, 300), emergencyLockedAt: new Date() }
          : { emergencyLocked: false, emergencyLockReason: null, emergencyLockedAt: null },
      });
      const after = await computeState(tx, acc, priceMap);
      await appendLedger(tx, acc.id, {
        type: input.engage ? "LOCK" : "UNLOCK", amount: ZERO, state: after, actor,
        reason: input.reason?.slice(0, 300) || (input.engage ? "Emergency trading lock engaged" : "Emergency trading lock released"),
      });
      return { acc, after };
    });
    await audit(actor, input.engage ? "CAPITAL_EMERGENCY_LOCK" : "CAPITAL_EMERGENCY_UNLOCK", "CapitalAccount", fresh.id,
      input.engage ? `Emergency trading lock engaged: ${input.reason ?? ""}` : "Emergency trading lock released", {}).catch(() => {});
    return { ok: true as const, state: updated.after, account: updated.acc };
  });
  if (result.ok && input.engage && (input.scope ?? "PAPER") === "PAPER") {
    // cancel open paper orders AFTER releasing the account lock (cancelOrder releases reservations)
    try {
      const pa = account.paperAccountId ? await db.paperAccount.findUnique({ where: { id: account.paperAccountId } }) : null;
      const where = pa?.isDefault
        ? { OR: [{ accountId: pa.id }, { accountId: null }] }
        : { accountId: account.paperAccountId ?? "__none__" };
      const open = await db.paperOrder.findMany({
        where: { status: { in: ["OPEN", "PARTIAL", "PENDING_FILL", "PENDING_APPROVAL"] }, ...where },
        select: { id: true },
      });
      const { cancelOrder } = await import("@/lib/paper-orders");
      for (const o of open) {
        await cancelOrder(o.id, "EMERGENCY_CAPITAL_LOCK").catch(() => {});
      }
    } catch { /* lock itself is already enforced */ }
  }
  return result;
}

/* ─────────────────────────── live broker verification ─────────────────────────── */

export async function verifyLiveBrokerBalance(input: {
  availableCapital: number | string; source?: string; actor?: string;
}) {
  const actor = String(input.actor ?? "BOSS").toUpperCase();
  if (!OWNER_ACTORS.has(actor) && actor !== "SYSTEM" && actor !== "BROKER") {
    return { ok: false as const, code: "UNAUTHORIZED_ACTOR", detail: "Not allowed to verify live broker balance" };
  }
  let amt: Dec;
  try {
    amt = floor2(dec(input.availableCapital));
  } catch {
    return { ok: false as const, code: "INVALID_AMOUNT", detail: "availableCapital must be a number" };
  }
  if (amt < 0n) return { ok: false as const, code: "INVALID_AMOUNT", detail: "availableCapital cannot be negative" };
  const account = await ensureLiveCapitalAccount();
  return withAccountLock(account.id, async () => {
    const fresh = await db.capitalAccount.findUnique({ where: { id: account.id } });
    if (!fresh) return { ok: false as const, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: "live capital account missing" };
    const priceMap = await buildPriceMap(fresh);
    const updated = await db.$transaction(async (tx) => {
      const acc = await tx.capitalAccount.update({
        where: { id: fresh.id },
        data: { brokerAvailableCapital: fmt4(amt), brokerVerifiedAt: new Date(), brokerSource: (input.source ?? "BROKER").slice(0, 80) },
      });
      const after = await computeState(tx, acc, priceMap);
      await appendLedger(tx, acc.id, {
        type: "BROKER_VERIFY", amount: amt, state: after, actor,
        reason: `Verified broker available capital ${inr(amt)} (${input.source ?? "BROKER"})`,
        metadata: { source: input.source ?? "BROKER" },
      });
      return { acc, after };
    });
    await audit(actor, "CAPITAL_BROKER_VERIFIED", "CapitalAccount", fresh.id,
      `Live broker available capital verified: ${inr(amt)} (${input.source ?? "BROKER"})`, {}).catch(() => {});
    return { ok: true as const, state: updated.after, account: updated.acc };
  });
}

export async function markLiveBrokerUnavailable(reason: string, actor = "SYSTEM") {
  const account = await ensureLiveCapitalAccount();
  return withAccountLock(account.id, async () => {
    const fresh = await db.capitalAccount.findUnique({ where: { id: account.id } });
    if (!fresh) return { ok: false as const, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: "live capital account missing" };
    const priceMap = await buildPriceMap(fresh);
    const updated = await db.$transaction(async (tx) => {
      const acc = await tx.capitalAccount.update({
        where: { id: fresh.id },
        data: { brokerAvailableCapital: null, brokerVerifiedAt: null, brokerSource: null },
      });
      const after = await computeState(tx, acc, priceMap);
      await appendLedger(tx, acc.id, {
        type: "BROKER_VERIFY", amount: ZERO, state: after, actor,
        reason: `Broker balance unavailable: ${reason}`.slice(0, 300),
        metadata: { unavailable: true, reason },
      });
      return { acc, after };
    });
    await audit(actor, "CAPITAL_BROKER_UNAVAILABLE", "CapitalAccount", fresh.id,
      `Live broker balance unavailable: ${reason} — live trading fails closed`, {}).catch(() => {});
    return { ok: true as const, state: updated.after, account: updated.acc };
  });
}

export async function setLiveEnabled(input: { enabled: boolean; actor?: string; confirm?: boolean; reason?: string }) {
  const actor = String(input.actor ?? "BOSS").toUpperCase();
  if (!OWNER_ACTORS.has(actor)) {
    return { ok: false as const, code: "UNAUTHORIZED_ACTOR", detail: "Only Boss (owner) can enable or disable live trading" };
  }
  if (input.enabled && input.confirm !== true) {
    return { ok: false as const, code: "CONFIRMATION_REQUIRED", detail: "Enabling live trading requires explicit confirmation (confirm: true)" };
  }
  const account = await ensureLiveCapitalAccount();
  return withAccountLock(account.id, async () => {
    const fresh = await db.capitalAccount.findUnique({ where: { id: account.id } });
    if (!fresh) return { ok: false as const, code: "CAPITAL_ACCOUNT_UNAVAILABLE", detail: "live capital account missing" };
    const priceMap = await buildPriceMap(fresh);
    const state = await computeState(db, fresh, priceMap);
    if (input.enabled) {
      if (state.assigned <= 0n) return { ok: false as const, code: "NO_CAPITAL_ALLOCATED", detail: "Allocate live capital before enabling live trading" };
      if (state.effectiveBudget == null) {
        return { ok: false as const, code: "BROKER_BALANCE_UNAVAILABLE", detail: "Verified broker available capital is required before live trading can be enabled" };
      }
    }
    const updated = await db.$transaction(async (tx) => {
      const acc = await tx.capitalAccount.update({ where: { id: fresh.id }, data: { liveEnabled: input.enabled } });
      const after = await computeState(tx, acc, priceMap);
      await appendLedger(tx, acc.id, {
        type: input.enabled ? "LIVE_ENABLE" : "LIVE_DISABLE", amount: ZERO, state: after, actor,
        reason: input.reason?.slice(0, 300) || (input.enabled ? "Live trading explicitly enabled by Boss" : "Live trading disabled by Boss"),
      });
      return { acc, after };
    });
    await audit(actor, input.enabled ? "CAPITAL_LIVE_ENABLED" : "CAPITAL_LIVE_DISABLED", "CapitalAccount", fresh.id,
      input.enabled ? "Live trading explicitly enabled by Boss" : "Live trading disabled", {}).catch(() => {});
    return { ok: true as const, state: updated.after, account: updated.acc };
  });
}

/* ─────────────────────────── dry-run check ─────────────────────────── */

export async function checkCapitalOrder(req: CapitalOrderRequest, opts?: { paperAccountId?: string }) {
  const account = await resolveCapitalAccount({ scope: "PAPER", paperAccountId: opts?.paperAccountId });
  const slippageBps = await getSlippageBps();
  const math = await evaluateOrderMath(req, slippageBps);
  const state = await computeState(db, account);
  if (!math.ok) {
    return { ok: false, code: math.code ?? "CAPITAL_REJECTED", detail: math.detail ?? "", checks: [], computation: serializeComputation(math), state: stateView(state, account) };
  }
  const verdict = checkLimits(account, state, math);
  return {
    ok: verdict.ok, code: verdict.code ?? null, detail: verdict.detail ?? null,
    checks: verdict.checks, computation: serializeComputation(math), state: stateView(state, account),
  };
}

/* ─────────────────────────── agent snapshot ─────────────────────────── */

export async function getCapitalSnapshotForAgent(scope: CapitalScope = "PAPER") {
  let account: CapitalAccount;
  try {
    account = await resolveCapitalAccount({ scope });
  } catch (e) {
    return {
      available: false, scope, canTrade: false, message: `CAPITAL_UNAVAILABLE: ${(e as Error).message}`,
      assigned: 0, availableCapital: 0, reserved: 0, invested: 0, charges: 0, realized: 0,
      grossExposure: 0, remainingBudget: 0, utilizationPct: 0, emergencyLocked: true,
      formatted: { assigned: inr(ZERO), available: inr(ZERO), reserved: inr(ZERO), invested: inr(ZERO), charges: inr(ZERO), grossExposure: inr(ZERO), remaining: inr(ZERO) },
    };
  }
  const state = await computeState(db, account);
  const canTrade = state.assigned > 0n && state.available > 0n && !account.emergencyLocked
    && (scope === "PAPER" || (account.liveEnabled && state.effectiveBudget != null));
  return {
    available: true, scope, accountId: account.id,
    assigned: toNum(state.assigned), availableCapital: toNum(state.available),
    reserved: toNum(state.reserved), invested: toNum(state.invested),
    charges: toNum(state.charges), realized: toNum(state.realized),
    grossExposure: toNum(state.grossExposure), remainingBudget: toNum(state.available),
    effectiveBudget: state.effectiveBudget != null ? toNum(state.effectiveBudget) : null,
    utilizationPct: state.utilizationPct, emergencyLocked: account.emergencyLocked,
    liveEnabled: account.liveEnabled, canTrade,
    positions: state.positions,
    formatted: {
      assigned: inr(state.assigned), available: inr(state.available), reserved: inr(state.reserved),
      invested: inr(state.invested), charges: inr(state.charges), realized: inr(state.realized),
      grossExposure: inr(state.grossExposure), remaining: inr(state.available),
      maxExposure: inr(state.effectiveBudget ?? ZERO),
    },
    message: canTrade
      ? `Boss-assigned trading budget ${inr(state.assigned)}; available ${inr(state.available)}; reserved ${inr(state.reserved)}; invested ${inr(state.invested)}; gross exposure ${inr(state.grossExposure)}; charges ${inr(state.charges)}. Every candidate must fit within available capital including charges and slippage.`
      : "WAIT — INSUFFICIENT ALLOCATED CAPITAL",
  };
}

/* ─────────────────────────── overview ─────────────────────────── */

export async function getCapitalOverview() {
  const pa = await getActiveAccount();
  const paperAcc = await ensurePaperCapitalAccount(pa);
  const liveAcc = await ensureLiveCapitalAccount();
  const [paperState, liveState] = await Promise.all([computeState(db, paperAcc), computeState(db, liveAcc)]);
  const accountIds = [paperAcc.id, liveAcc.id];
  const [ledger, reservations, rejections] = await Promise.all([
    db.capitalLedgerEntry.findMany({ where: { capitalAccountId: { in: accountIds } }, orderBy: [{ createdAt: "desc" }, { seq: "desc" }], take: 200 }),
    db.capitalReservation.findMany({ where: { capitalAccountId: { in: accountIds } }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.capitalRejection.findMany({ where: { OR: [{ capitalAccountId: { in: accountIds } }, { capitalAccountId: null }] }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const ledgerView = ledger.map((e) => ({
    id: e.id, seq: e.seq, type: e.type, amount: toNum(dec(e.amount)), amountText: fmt2(dec(e.amount)),
    assignedAfter: toNum(dec(e.assignedAfter)), reservedAfter: toNum(dec(e.reservedAfter)),
    investedAfter: toNum(dec(e.investedAfter)), chargesAfter: toNum(dec(e.chargesAfter)),
    realizedAfter: toNum(dec(e.realizedAfter)), availableAfter: toNum(dec(e.availableAfter)),
    refType: e.refType, refId: e.refId, actor: e.actor, reason: e.reason,
    metadata: safeJson(e.metadataJson), createdAt: e.createdAt.toISOString(),
  }));
  const reservationView = reservations.map((r) => ({
    id: r.id, orderId: r.orderId, symbol: r.symbol, side: r.side, instrumentClass: r.instrumentClass,
    orderQty: r.orderQty, filledQty: r.filledQty,
    initialReservedAmount: toNum(dec(r.initialReservedAmount)), reservedAmount: toNum(dec(r.reservedAmount)),
    exposureAmount: toNum(dec(r.exposureAmount)), maxLossAmount: toNum(dec(r.maxLossAmount)),
    chargesEstimate: toNum(dec(r.chargesEstimate)), slippageEstimate: toNum(dec(r.slippageEstimate)),
    status: r.status, reason: r.reason, createdAt: r.createdAt.toISOString(), releasedAt: r.releasedAt?.toISOString() ?? null,
  }));
  const rejectionView = rejections.map((r) => ({
    id: r.id, scope: r.scope, code: r.code, detail: r.detail, symbol: r.symbol, side: r.side, qty: r.qty,
    price: r.price, instrumentClass: r.instrumentClass, requestedBy: r.requestedBy, source: r.source,
    orderId: r.orderId, checks: safeJson(r.checksJson), state: safeJson(r.stateJson), createdAt: r.createdAt.toISOString(),
  }));
  const allocationHistory = ledgerView.filter((e) => ["ALLOCATION", "INCREASE", "DECREASE", "LOCK", "UNLOCK", "BROKER_VERIFY", "LIVE_ENABLE", "LIVE_DISABLE"].includes(e.type));
  return {
    paperAccount: { id: pa.id, name: pa.name, isDefault: pa.isDefault, isActive: pa.isActive },
    paper: stateView(paperState, paperAcc),
    live: stateView(liveState, liveAcc),
    ledger: ledgerView,
    allocationHistory,
    reservations: reservationView,
    rejections: rejectionView,
    enforcement: {
      engine: "ACTIVE",
      mode: "BACKEND_DETERMINISTIC",
      paperEnforced: true,
      liveEnforced: true,
      liveTradingEnabled: liveAcc.liveEnabled,
      emergencyLocked: paperAcc.emergencyLocked,
      formula: "Available = Assigned + Realized − Reserved − Invested − Charges",
      limits: ["Total Committed <= Assigned", "Total Gross Exposure <= Assigned", "Reserved + Invested + Charges − Realized <= Assigned", "Available >= 0"],
      liveFormula: "Effective Live Budget = MIN(Boss Allocation, Verified Broker Available Capital)",
      noBypass: "Every order path (API, UI, agents, schedulers, MCP, Telegram) passes through this engine. MCP and Telegram cannot place orders.",
    },
  };
}

function safeJson(s: string | null | undefined): any {
  try { return JSON.parse(s || "{}"); } catch { return {}; }
}

/* ─────────────────────────── reconciliation ─────────────────────────── */

export async function reconcileCapital() {
  const checkedAt = new Date().toISOString();
  const accounts = await db.capitalAccount.findMany();
  const mismatches: Array<{ accountId: string; scope: string; kind: string; detail: string }> = [];
  const accountReports: Array<Record<string, unknown>> = [];

  for (const account of accounts) {
    const priceMap = await buildPriceMap(account);
    const state = await computeState(db, account, priceMap);
    const checks: CapitalCheck[] = [];
    const budget = state.effectiveBudget ?? (state.scope === "LIVE" ? ZERO : state.assigned);
    checks.push({ name: "AVAILABLE_NON_NEGATIVE", ok: state.available >= 0n, detail: `Available ${inr(state.available)}` });
    checks.push({ name: "COMMITTED_WITHIN_BUDGET", ok: state.committed <= budget, detail: `Committed ${inr(state.committed)} vs budget ${inr(budget)}` });
    checks.push({ name: "GROSS_EXPOSURE_WITHIN_BUDGET", ok: state.grossExposure <= budget, detail: `Gross exposure ${inr(state.grossExposure)} vs budget ${inr(budget)}` });
    checks.push({ name: "EXPOSURE_VERIFIABLE", ok: !state.exposureUnverifiable, detail: state.exposureUnverifiable ? `Unverified: ${state.unverifiedSymbols.join(", ")}` : "All positions priced" });
    if (state.scope === "LIVE") {
      checks.push({ name: "LIVE_BROKER_VERIFIED", ok: state.effectiveBudget != null, detail: state.effectiveBudget != null ? `Verified broker capital ${inr(state.brokerAvailable ?? ZERO)}` : "Broker balance unavailable/stale — live fails closed" });
    }
    for (const c of checks) {
      if (!c.ok) mismatches.push({ accountId: account.id, scope: account.scope, kind: c.name, detail: c.detail });
    }

    // stale reservations: ACTIVE reservation whose order is terminal or missing
    const active = await db.capitalReservation.findMany({ where: { capitalAccountId: account.id, status: "ACTIVE" } });
    for (const r of active) {
      const order = await db.paperOrder.findUnique({ where: { id: r.orderId } });
      if (!order || ["FILLED", "CANCELLED", "EXPIRED", "REJECTED", "FAILED"].includes(order.status)) {
        mismatches.push({ accountId: account.id, scope: account.scope, kind: "STALE_RESERVATION", detail: `Order ${r.orderId} is ${order?.status ?? "missing"} but reservation is ACTIVE` });
        await releaseReservation(r.orderId, `Reconcile: order ${order?.status ?? "missing"} — stale reservation released`, "SYSTEM");
      }
    }
    // open entry orders without an ACTIVE reservation
    if (state.scope === "PAPER" && account.paperAccountId) {
      const pa = await db.paperAccount.findUnique({ where: { id: account.paperAccountId } });
      const where = pa?.isDefault ? { OR: [{ accountId: pa.id }, { accountId: null }] } : { accountId: account.paperAccountId };
      const openOrders = await db.paperOrder.findMany({ where: { status: { in: ["OPEN", "PARTIAL", "PENDING_FILL"] }, ...where } });
      for (const o of openOrders) {
        const res = await db.capitalReservation.findUnique({ where: { orderId: o.id } });
        if (res && res.status === "ACTIVE") continue;
        const pos = await db.paperPosition.findUnique({
          where: { accountKey_instrumentId: { accountKey: o.accountId ?? "DEFAULT", instrumentId: o.instrumentId } },
        });
        const isExit = !!pos && ((pos.netQty > 0 && o.side === "SELL") || (pos.netQty < 0 && o.side === "BUY"));
        if (!isExit) {
          mismatches.push({ accountId: account.id, scope: account.scope, kind: "UNRESERVED_OPEN_ORDER", detail: `Entry order ${o.id} (${o.side} ${o.qty}) has no ACTIVE capital reservation` });
        }
      }
    }
    const after = await computeState(db, account, priceMap);
    await appendLedger(db, account.id, {
      type: "RECONCILE", amount: ZERO, state: after, actor: "SYSTEM",
      reason: `Capital reconciliation: ${mismatches.filter((m) => m.accountId === account.id).length} mismatch(es)`,
      metadata: { checks, mismatches: mismatches.filter((m) => m.accountId === account.id) },
    }).catch(() => {});
    accountReports.push({ accountId: account.id, scope: account.scope, checks, state: stateSummary(after) });
  }

  const ok = mismatches.length === 0;
  await audit("SYSTEM", "CAPITAL_RECONCILED", "CapitalAccount", null,
    `Capital reconciliation ${ok ? "passed" : `found ${mismatches.length} mismatch(es)`}`, { mismatches }).catch(() => {});
  return { ok, checkedAt, accounts: accountReports, mismatches };
}
