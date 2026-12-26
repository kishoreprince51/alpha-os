import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { type Dec, dec, fmt4, ZERO, add as addD } from "./decimal";
import { inr } from "./decimal";

/** Owner-level constitutional limit: cumulative virtual capital across all
 * paper accounts belonging to the same owner must never exceed ₹1,000.
 * Since Alpha OS is single-owner, this aggregates across ALL paper accounts. */

export const MAX_VIRTUAL_CAPITAL_INR = 1000;
export const OWNER_TOTAL_CAPITAL_LIMIT_INR = MAX_VIRTUAL_CAPITAL_INR;

export interface OwnerAccountSnapshot {
  paperAccountId: string;
  currency: string;
  assigned: string;
  committed: string;
  grossExposure: string;
}

export interface OwnerConstitutionViolation {
  code: "OWNER_TOTAL_CAPITAL_EXCEEDED";
  ownerId: string;
  accounts: OwnerAccountSnapshot[];
  totalAssigned: string;
  totalCommitted: string;
  totalGrossExposure: string;
  limit: string;
  detail: string;
}

async function getAllPaperAccountCapitals(tx?: Prisma.TransactionClient): Promise<Array<{
  paperAccountId: string;
  currency: string;
  assigned: Dec;
  committed: Dec;
  grossExposure: Dec;
}>> {
  const q = tx ?? db;
  const accounts = await q.paperAccount.findMany({ select: { id: true, currency: true } });
  const result: Array<{ paperAccountId: string; currency: string; assigned: Dec; committed: Dec; grossExposure: Dec }> = [];
  for (const pa of accounts) {
    const cap = await q.capitalAccount.findUnique({ where: { paperAccountId: pa.id } });
    if (!cap) continue;
    const assigned = dec(cap.assignedCapital);
    // committed = reserved + invested + charges - realized (simplified: use assigned - available)
    // For owner-level, we check assigned capital sum
    result.push({
      paperAccountId: pa.id,
      currency: pa.currency,
      assigned,
      committed: ZERO,
      grossExposure: ZERO,
    });
  }
  return result;
}

export async function computeOwnerTotalCapital(
  ownerId: string = "OWNER",
  tx?: Prisma.TransactionClient,
): Promise<{
  ownerId: string;
  accounts: Array<{ paperAccountId: string; currency: string; assigned: string; committed: string; grossExposure: string }>;
  totalAssigned: string;
  totalCommitted: string;
  totalGrossExposure: string;
}> {
  const q = tx ?? db;
  const accounts = await q.paperAccount.findMany({ select: { id: true, currency: true } });
  const snapshots: Array<{ paperAccountId: string; currency: string; assigned: string; committed: string; grossExposure: string }> = [];
  let totalAssigned = ZERO;
  let totalCommitted = ZERO;
  let totalGrossExposure = ZERO;

  for (const pa of accounts) {
    const cap = await q.capitalAccount.findUnique({ where: { paperAccountId: pa.id } });
    if (!cap) continue;
    const assigned = dec(cap.assignedCapital);
    totalAssigned = totalAssigned + assigned;
    snapshots.push({
      paperAccountId: pa.id,
      currency: pa.currency,
      assigned: fmt4(assigned),
      committed: "0.0000",
      grossExposure: "0.0000",
    });
  }

  return {
    ownerId,
    accounts: snapshots,
    totalAssigned: fmt4(totalAssigned),
    totalCommitted: fmt4(totalCommitted),
    totalGrossExposure: fmt4(totalGrossExposure),
  };
}

export async function checkOwnerConstitution(
  ownerId: string = "OWNER",
  proposedAdditionalAssigned: Dec,
  tx?: Prisma.TransactionClient,
  excludePaperAccountId?: string,
): Promise<OwnerConstitutionViolation | null> {
  const q = tx ?? db;
  const accounts = await q.paperAccount.findMany({ select: { id: true, currency: true } });
  let totalAssigned = ZERO;
  const snapshots: OwnerAccountSnapshot[] = [];

  for (const pa of accounts) {
    if (excludePaperAccountId && pa.id === excludePaperAccountId) continue;
    const cap = await q.capitalAccount.findUnique({ where: { paperAccountId: pa.id } });
    if (!cap) continue;
    const assigned = dec(cap.assignedCapital);
    totalAssigned = totalAssigned + assigned;
    snapshots.push({
      paperAccountId: pa.id,
      currency: pa.currency,
      assigned: fmt4(assigned),
      committed: "0.0000",
      grossExposure: "0.0000",
    });
  }

  const newTotal = totalAssigned + proposedAdditionalAssigned;
  if (newTotal > dec(MAX_VIRTUAL_CAPITAL_INR)) {
    return {
      code: "OWNER_TOTAL_CAPITAL_EXCEEDED",
      ownerId,
      accounts: snapshots,
      totalAssigned: fmt4(totalAssigned),
      totalCommitted: "0.0000",
      totalGrossExposure: "0.0000",
      limit: fmt4(dec(MAX_VIRTUAL_CAPITAL_INR)),
      detail: `Cumulative virtual capital across all accounts would be ${inr(newTotal)} (current ${inr(totalAssigned)} + proposed ${inr(proposedAdditionalAssigned)}), exceeding the owner-level limit of ₹${MAX_VIRTUAL_CAPITAL_INR}`,
    };
  }
  return null;
}

export async function getOwnerConstitution(ownerId: string = "OWNER"): Promise<{
  ownerId: string;
  accounts: OwnerAccountSnapshot[];
  totalAssigned: string;
  totalCommitted: string;
  totalGrossExposure: string;
  limit: string;
  ok: boolean;
  detail: string;
}> {
  const data = await computeOwnerTotalCapital(ownerId);
  const totalAssigned = dec(data.totalAssigned);
  const limit = dec(OWNER_TOTAL_CAPITAL_LIMIT_INR);
  const ok = totalAssigned <= limit;
  return {
    ownerId,
    accounts: data.accounts,
    totalAssigned: data.totalAssigned,
    totalCommitted: data.totalCommitted,
    totalGrossExposure: data.totalGrossExposure,
    limit: fmt4(limit),
    ok,
    detail: ok
      ? `Owner-level capital ${inr(totalAssigned)} is within the ₹${OWNER_TOTAL_CAPITAL_LIMIT_INR} limit`
      : `Owner-level capital ${inr(totalAssigned)} exceeds the ₹${OWNER_TOTAL_CAPITAL_LIMIT_INR} limit`,
  };
}