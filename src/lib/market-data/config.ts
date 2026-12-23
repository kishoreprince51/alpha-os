/**
 * MARKET DATA CONFIG — zero-budget operating policy.
 *
 * Env is the master switch-set; the DB registry mirrors it for the UI and can
 * only TIGHTEN (disable) a source at runtime, never bypass the policy:
 * paid vendors stay disabled without Owner approval, market depth stays
 * disabled without an authorised feed, broker integration is never required.
 */
import type { PermissionCategory } from "./types";

export interface MdProviderConfig {
  enabled: boolean;
  /** optional credentials (never hardcoded; read from env only) */
  envKeys: string[];
}

export interface MdConfig {
  mode: "FREE" | "PAID_ALLOWED";
  providers: Record<string, MdProviderConfig>;
}

const BOOL_ENV_DEFAULT_TRUE = new Set([
  "ENABLE_NSE_PUBLIC", "ENABLE_BSE_PUBLIC", "ENABLE_JUGAAD_DATA", "ENABLE_NSEPYTHON",
  "ENABLE_TEJHQ", "ENABLE_YAHOO_FALLBACK",
]);

export function mdEnvBool(key: string, dflt: boolean): boolean {
  const v = process.env[key];
  if (v == null || v === "") return dflt;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

/** Parse the full department configuration from env. */
export function loadMdConfig(): MdConfig {
  const mode = (process.env.MARKET_DATA_MODE || "FREE").toUpperCase() === "PAID_ALLOWED" ? "PAID_ALLOWED" : "FREE";
  return {
    mode,
    providers: {
      NSE_MCP_CM: { enabled: mdEnvBool("ENABLE_NSE_PUBLIC", true), envKeys: [] },
      NSE_MCP_BH: { enabled: mdEnvBool("ENABLE_NSE_PUBLIC", true), envKeys: [] },
      BSE_PUBLIC: { enabled: mdEnvBool("ENABLE_BSE_PUBLIC", true), envKeys: [] },
      JUGAAD_DATA: { enabled: mdEnvBool("ENABLE_JUGAAD_DATA", true), envKeys: [] },
      NSEPYTHON: { enabled: mdEnvBool("ENABLE_NSEPYTHON", true), envKeys: [] },
      TEJHQ: { enabled: mdEnvBool("ENABLE_TEJHQ", true), envKeys: [] },
      YAHOO: { enabled: mdEnvBool("ENABLE_YAHOO_FALLBACK", true), envKeys: [] },
      TRUEDATA: { enabled: mdEnvBool("ENABLE_TRUEDATA", false), envKeys: ["TRUEDATA_USER", "TRUEDATA_TOKEN"] },
      GFDL: { enabled: mdEnvBool("ENABLE_GFDL", false), envKeys: ["GFDL_API_KEY"] },
      MARKET_DEPTH: { enabled: mdEnvBool("ENABLE_MARKET_DEPTH", false), envKeys: ["MARKET_DEPTH_PROVIDER", "MARKET_DEPTH_TOKEN"] },
    },
  };
}

/** Resolve whether a provider may actually run: env policy AND (for paid/
 * credential-gated vendors) the presence of credentials. A missing-credential
 * paid provider resolves to disabled regardless of the env flag. */
export function resolveEnabled(
  providerId: string,
  cfg: MdConfig = loadMdConfig(),
): { enabled: boolean; reason: string; authStatus: "NOT_REQUIRED" | "MISSING" | "CONFIGURED" } {
  const p = cfg.providers[providerId];
  if (!p) return { enabled: false, reason: "unknown provider", authStatus: "NOT_REQUIRED" };
  const needsCreds = p.envKeys.length > 0;
  const credsPresent = p.envKeys.every((k) => (process.env[k] ?? "").trim().length > 0);
  if (!p.enabled) {
    return { enabled: false, reason: "disabled by configuration (zero-budget policy)", authStatus: needsCreds ? (credsPresent ? "CONFIGURED" : "MISSING") : "NOT_REQUIRED" };
  }
  if (needsCreds && !credsPresent) {
    return { enabled: false, reason: `credentials not configured (${p.envKeys.join(", ")}) — owner action required`, authStatus: "MISSING" };
  }
  return { enabled: true, reason: "enabled", authStatus: needsCreds ? "CONFIGURED" : "NOT_REQUIRED" };
}

/** Permission gate: which purposes a source's data may serve.
 * Enforcement point for departmental consumption.
 *
 * Two vocabularies are supported: the original departmental purposes and the
 * explicit data-rights purposes required by the production audit (DISPLAY,
 * RESEARCH, MODEL_TRAINING, NON_DISPLAY_EXECUTION, HISTORICAL_REPLAY,
 * EXPORT). Both are enforced server-side; unknown purposes fail closed. */
export const PURPOSES = [
  "BRIEFING", "MARKET_STATUS", "FACTUAL_QA", "RESEARCH_EVIDENCE", "ORDER_PRICING", "TRAINING", "REDISTRIBUTION",
  "DISPLAY", "RESEARCH", "MODEL_TRAINING", "NON_DISPLAY_EXECUTION", "HISTORICAL_REPLAY", "EXPORT",
] as const;
export type Purpose = (typeof PURPOSES)[number];

const PERMISSION_MATRIX: Record<PermissionCategory, Purpose[]> = {
  INFORMATIONAL_ONLY: ["BRIEFING", "MARKET_STATUS", "FACTUAL_QA", "DISPLAY"],
  // ORDER_PRICING is permitted for PAPER-SIMULATION pricing only (never a
  // live order); recorded explicitly so the entitlement service stays the
  // single source of truth for every consumer.
  RESEARCH_EOD: ["BRIEFING", "MARKET_STATUS", "FACTUAL_QA", "RESEARCH_EVIDENCE", "RESEARCH", "DISPLAY", "HISTORICAL_REPLAY", "ORDER_PRICING"],
  UNOFFICIAL_DISPLAY: ["MARKET_STATUS", "FACTUAL_QA", "DISPLAY"],
  RESTRICTED: [],
  AUTHORISED_LIVE: ["BRIEFING", "MARKET_STATUS", "FACTUAL_QA", "RESEARCH_EVIDENCE", "ORDER_PRICING", "DISPLAY", "RESEARCH", "NON_DISPLAY_EXECUTION"],
};

/** Contractual metadata per permission category — the data-rights basis the
 * enforcement above derives from. Kept server-side; exposed read-only through
 * the consume API so consumers can see WHY a purpose is blocked. */
export const PERMISSION_CATEGORY_META: Record<PermissionCategory, {
  basis: string; obligations: string; training: "NEVER" | "PERMITTED"; redistribution: "NEVER" | "PERMITTED";
}> = {
  INFORMATIONAL_ONLY: {
    basis: "public informational pages — display/reading only",
    obligations: "attribution; no systematic extraction; no derived datasets",
    training: "NEVER", redistribution: "NEVER",
  },
  RESEARCH_EOD: {
    basis: "free research-permitted end-of-day history (personal research use)",
    obligations: "research/evaluation use only; no model training on raw rows; no redistribution",
    training: "NEVER", redistribution: "NEVER",
  },
  UNOFFICIAL_DISPLAY: {
    basis: "unofficial public API — display/status only, not a licensed feed",
    obligations: "no evidence use, no order pricing, no training, no redistribution",
    training: "NEVER", redistribution: "NEVER",
  },
  RESTRICTED: {
    basis: "no documented permission — nothing is permitted",
    obligations: "none until a licence is recorded",
    training: "NEVER", redistribution: "NEVER",
  },
  AUTHORISED_LIVE: {
    basis: "owner-authorised live interface (paper/shadow use only in this build)",
    obligations: "personal use; order tagging per exchange rules; no redistribution",
    training: "NEVER", redistribution: "NEVER",
  },
};

export function purposeAllowed(permissionCategory: PermissionCategory, purpose: Purpose): boolean {
  return PERMISSION_MATRIX[permissionCategory]?.includes(purpose) ?? false;
}

export function allowedPurposes(permissionCategory: PermissionCategory): Purpose[] {
  return [...(PERMISSION_MATRIX[permissionCategory] ?? [])];
}

/** Per-SOURCE purpose resolution for stored bars (PriceBar.source).
 * MOCK is self-generated synthetic data: every purpose is rights-cleared, but
 * rows stay labelled SIMULATOR_USE_ONLY. Third-party sources resolve through
 * their permission category; unknown sources fail CLOSED (no purposes). */
export const SOURCE_PURPOSES: Record<string, Purpose[]> = {
  MOCK: ["BRIEFING", "MARKET_STATUS", "FACTUAL_QA", "RESEARCH_EVIDENCE", "RESEARCH", "DISPLAY",
         "HISTORICAL_REPLAY", "MODEL_TRAINING", "EXPORT", "ORDER_PRICING", "NON_DISPLAY_EXECUTION"],
  TEJHQ: allowedPurposes("RESEARCH_EOD"),
  YAHOO: allowedPurposes("UNOFFICIAL_DISPLAY"),
};

export function sourcePurposes(sourceId: string | null | undefined): Purpose[] {
  if (!sourceId) return [];
  const key = String(sourceId).toUpperCase();
  if (key in SOURCE_PURPOSES) return [...SOURCE_PURPOSES[key]];
  // unknown source: fail closed — no documented permission
  return [];
}

export function barSourceAllowed(sourceId: string | null | undefined, purpose: Purpose): boolean {
  return sourcePurposes(sourceId).includes(purpose);
}

/** Audit the purposes a set of bars can serve, and which rows must be withheld. */
export function enforceBarPurposes<T extends { source: string }>(
  bars: T[], purpose: Purpose,
): { permitted: T[]; withheld: T[]; allowedSources: string[]; blockedSources: string[] } {
  const permitted: T[] = [];
  const withheld: T[] = [];
  const allowed = new Set<string>();
  const blocked = new Set<string>();
  for (const b of bars) {
    if (barSourceAllowed(b.source, purpose)) {
      permitted.push(b);
      allowed.add(String(b.source).toUpperCase());
    } else {
      withheld.push(b);
      blocked.add(String(b.source).toUpperCase());
    }
  }
  return { permitted, withheld, allowedSources: [...allowed], blockedSources: [...blocked] };
}

/** TRAINING and REDISTRIBUTION are never allowed for third-party market data
 * under the zero-budget policy (no source grants those rights). */
export const NEVER_ALLOWED: Purpose[] = ["TRAINING", "REDISTRIBUTION"];
