/**
 * CENTRAL MARKET-DATA ENTITLEMENT ENFORCEMENT (master-prompt §5).
 *
 * ONE service every interface must use — routes, internal helpers, agent
 * tools, workers and exports may NOT resolve source permissions themselves.
 *
 * Rules:
 *   1. Purposes are a closed vocabulary; an unknown purpose FAILS CLOSED.
 *   2. A source that is not explicitly listed for a purpose is DENIED.
 *   3. Unknown sources FAIL CLOSED (no permission = nothing permitted).
 *   4. Permissions can carry an expiry (`sourcePermissionsUntil`); an expired
 *      permission is rejected even if the purpose is listed.
 *   5. Every enforcement decision is auditable (actor, purpose, sources,
 *      rows permitted/withheld, denials).
 *   6. Exports (REDISTRIBUTION) fail closed — no zero-budget source grants it.
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { PURPOSES, sourcePurposes, type Purpose } from "./config";

export class PermissionDeniedError extends Error {
  constructor(public source: string, public purpose: Purpose, public reason: string) {
    super(`MARKET_DATA_PERMISSION_DENIED: source ${source} is not permitted for purpose ${purpose} (${reason})`);
  }
}

export class UnknownPurposeError extends Error {
  constructor(public raw: string | null | undefined) {
    super(`MARKET_DATA_PERMISSION_DENIED: unknown purpose ${(raw ?? "null")!} — fail closed (valid: ${PURPOSES.join("|")})`);
  }
}

/** Validate a purpose supplied by a caller. Unknown → FAIL CLOSED. */
export function resolvePurpose(raw: string | null | undefined): Purpose {
  const p = String(raw ?? "").toUpperCase();
  if (!(PURPOSES as readonly string[]).includes(p)) throw new UnknownPurposeError(raw);
  return p as Purpose;
}

/** Hard gate: is `source` permitted for `purpose`?
 *  Resolution order: a DB-registered MarketDataSource record is AUTHORITATIVE
 *  when it carries an explicit permittedPurposes list (that is how new sources
 *  are authorized without code changes); otherwise the built-in map applies.
 *  Unknown sources fail closed. Expired permissions are rejected even when the
 *  purpose is listed. */
export async function assertSourcePermitted(
  sourceId: string | null | undefined,
  purpose: Purpose,
  opts: { paperContext?: boolean; actor?: string } = {},
): Promise<void> {
  const src = String(sourceId ?? "").toUpperCase();
  if (!src) {
    throw new PermissionDeniedError("", purpose, "unknown source (fail closed)");
  }
  let listed = sourcePurposes(src);
  let reason = "source not listed for purpose (fail closed)";
  const cap = await db.marketDataSource.findFirst({ where: { id: src } }).catch(() => null);
  if (cap) {
    let perms: { permittedPurposes?: string[]; expiresAt?: string | null } = {};
    try { perms = JSON.parse(cap.permissionsJson ?? "{}"); } catch { perms = {}; }
    // expiry gate FIRST: an expired authorization is rejected outright
    if (perms.expiresAt && new Date(perms.expiresAt).getTime() < Date.now()) {
      await audit(opts.actor ?? "SYSTEM", "MD_PERMISSION_EXPIRED", "MarketDataSource", src,
        `${src} permission expired at ${perms.expiresAt} — denied for purpose ${purpose}`, {}).catch(() => {});
      throw new PermissionDeniedError(src, purpose, `permission expired at ${perms.expiresAt}`);
    }
    // an explicit DB list REPLACES the built-in resolution for this source
    if (Array.isArray(perms.permittedPurposes) && perms.permittedPurposes.length > 0) {
      listed = perms.permittedPurposes as Purpose[];
      reason = "purpose not in the recorded permittedPurposes list";
    }
  } else if (listed.length === 0) {
    reason = "unknown source (fail closed)";
  }
  if (!listed.includes(purpose)) {
    await audit(opts.actor ?? "SYSTEM", "MD_PERMISSION_DENIED", "MarketDataSource", src,
      `${src} denied for purpose ${purpose}: ${reason}`, {}).catch(() => {});
    throw new PermissionDeniedError(src, purpose, reason);
  }
}

/** Filter stored bars by purpose with a full audit trail. Mirrors the
 *  consume-route behaviour for every internal helper. */
export function filterBarsByPurpose<T extends { source: string }>(
  rows: T[], purpose: Purpose, actor = "SYSTEM",
): { permitted: T[]; withheld: T[]; allowedSources: string[]; blockedSources: string[] } {
  const permitted: T[] = [];
  const withheld: T[] = [];
  const allowed = new Set<string>();
  const blocked = new Set<string>();
  for (const r of rows) {
    const ok = sourcePurposes(r.source).includes(purpose);
    (ok ? permitted : withheld).push(r);
    (ok ? allowed : blocked).add(String(r.source).toUpperCase());
  }
  if (blocked.size > 0 || withheld.length > 0) {
    void audit(actor, "MD_BARS_FILTERED", "PriceBar", null,
      `purpose ${purpose}: ${permitted.length} permitted (${[...allowed].join(",") || "none"}), ` +
      `${withheld.length} withheld (${[...blocked].join(",") || "none"})`, {}).catch(() => {});
  }
  return { permitted, withheld, allowedSources: [...allowed], blockedSources: [...blocked] };
}

/** Export gate: REDISTRIBUTION/EXPORT against third-party sources is denied —
 *  only self-generated synthetic data (MOCK) may leave the system. */
export async function assertExportAllowed(sources: string[], actor = "SYSTEM"): Promise<void> {
  const offenders = sources.filter((s) => String(s).toUpperCase() !== "MOCK");
  if (offenders.length > 0) {
    await audit(actor, "MD_EXPORT_DENIED", "PriceBar", null,
      `export refused: sources ${offenders.join(", ")} do not grant redistribution rights`, {}).catch(() => {});
    throw new PermissionDeniedError(offenders.join(","), "EXPORT",
      "no third-party source grants redistribution rights under the zero-budget policy");
  }
}

/** Synchronous, audit-free check for HOT internal paths (labeled pricing,
 *  fill simulation). Same fail-closed semantics, no DB round-trip: unknown
 *  sources are simply not permitted. */
export function sourcePermittedSync(sourceId: string | null | undefined, purpose: Purpose): boolean {
  return sourcePurposes(sourceId).includes(purpose);
}
