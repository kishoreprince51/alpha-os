/**
 * CANONICAL INSTRUMENT MASTER (audit §6.3).
 *
 * Resolves identifiers to canonical instruments with point-in-time alias
 * support, and exposes tick/lot/status metadata for order validation.
 * Historical identity changes (renames, reissues) are handled through
 * InstrumentAlias windows — a backtest or order must resolve the identifier
 * that was valid on the relevant date, never today's symbol retroactively.
 */
import { db } from "@/lib/db";

export type ResolvedInstrument = {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  segment: string;
  lotSize: number;
  tickSize: number | null;
  isin: string | null;
  exchangeToken: string | null;
  productType: string;
  tradingStatus: string;
  resolvedVia: "CANONICAL" | "ALIAS";
};

/** Resolve an identifier as of a given date (default: today).
 *  1. exact canonical symbol match;
 *  2. alias window match (validFrom <= date <= validTo, null validTo = open);
 *  3. case-insensitive canonical match.
 * Returns null when no identity is known — callers fail closed. */
export async function resolveInstrument(
  identifier: string,
  asOf: Date = new Date(),
): Promise<ResolvedInstrument | null> {
  const id = String(identifier ?? "").trim();
  if (!id) return null;
  const exact = await db.instrument.findUnique({ where: { symbol: id } });
  if (exact) return toResolved(exact, "CANONICAL");
  const upper = id.toUpperCase();
  // SQLite has no case-insensitive mode: try the common casings explicitly
  const ci = await db.instrument.findFirst({
    where: { OR: [{ symbol: upper }, { symbol: id.toLowerCase() }, { symbol: upper.replace(".NS", "") }] },
  });
  if (ci) return toResolved(ci, "CANONICAL");
  const alias = await db.instrumentAlias.findFirst({
    where: {
      AND: [
        { OR: [{ alias: upper }, { alias: id }, { alias: id.toLowerCase() }] },
        { validFrom: { lte: asOf } },
        { OR: [{ validTo: null }, { validTo: { gte: asOf } }] },
      ],
    },
    include: { instrument: true },
  });
  if (alias) return toResolved(alias.instrument, "ALIAS");
  return null;
}

function toResolved(inst: any, via: "CANONICAL" | "ALIAS"): ResolvedInstrument {
  return {
    id: inst.id,
    symbol: inst.symbol,
    name: inst.name,
    exchange: inst.exchange,
    segment: inst.segment,
    lotSize: inst.lotSize ?? 1,
    tickSize: inst.tickSize ?? null,
    isin: inst.isin ?? null,
    exchangeToken: inst.exchangeToken ?? null,
    productType: inst.productType ?? "EQ",
    tradingStatus: inst.tradingStatus ?? "ACTIVE",
    resolvedVia: via,
  };
}

/** Order-quantity validation against the instrument master. */
export function validateQuantity(
  qty: number,
  inst: { lotSize: number; tickSize: number | null },
): { ok: true } | { ok: false; reason: string } {
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, reason: "quantity must be a positive number" };
  if (!Number.isInteger(qty)) return { ok: false, reason: "quantity must be a whole number" };
  const lot = Math.max(1, inst.lotSize ?? 1);
  if (qty % lot !== 0) return { ok: false, reason: `quantity ${qty} is not a multiple of lot size ${lot}` };
  return { ok: true };
}

/** Price validation against the tick size (null tick = no constraint). */
export function validatePrice(
  price: number,
  inst: { tickSize: number | null },
): { ok: true } | { ok: false; reason: string } {
  if (!Number.isFinite(price) || price <= 0) return { ok: false, reason: "price must be a positive number" };
  const tick = inst.tickSize;
  if (tick && tick > 0) {
    const steps = price / tick;
    if (Math.abs(steps - Math.round(steps)) > 1e-6) {
      return { ok: false, reason: `price ${price} is not a multiple of tick size ${tick}` };
    }
  }
  return { ok: true };
}

/** Register a historical alias window (idempotent). */
export async function registerAlias(
  instrumentId: string, alias: string, validFrom: Date, validTo: Date | null,
  source?: string, note?: string,
): Promise<void> {
  await db.instrumentAlias.upsert({
    where: {
      instrumentId_alias_validFrom: { instrumentId, alias: alias.toUpperCase(), validFrom },
    },
    create: { instrumentId, alias: alias.toUpperCase(), validFrom, validTo, source, note },
    update: { validTo, source, note },
  });
}
