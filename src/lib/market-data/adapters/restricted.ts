/**
 * RESTRICTED / INTERFACE-ONLY ADAPTERS — jugaad-data, NSEPython, BSE public downloads.
 *
 * These adapters implement the full department interface but their underlying
 * endpoints (NSE archives / NSE website APIs / BSE download files) returned
 * HTTP 403 to honest non-browser clients from the deployment datacentre
 * (verified 2026-11-11, probe transcripts preserved). The department reports
 * this honestly: the adapter is INTERFACE_ONLY / BLOCKED_NETWORK and is never
 * presented as operational. No scraping workarounds, no browser spoofing, no
 * session-cookie reuse — those patterns are prohibited by policy.
 */
import type { AdapterCapability, CanonicalBar, CanonicalQuote } from "../types";
import { resolveEnabled, type MdConfig } from "../config";
import { politeFetch, recordFeedEvent } from "../http";

export const JUGAAD_DATA_CAPABILITY: AdapterCapability = {
  id: "JUGAAD_DATA",
  name: "jugaad-data (open-source NSE/BSE scraper library)",
  category: "OPEN_SOURCE_LIB",
  adapterFile: "src/lib/market-data/adapters/restricted.ts",
  transport: ["REST"],
  exchanges: ["NSE", "BSE"],
  dataTypes: ["CANDLE", "CORPORATE_ACTION", "OPTION_CHAIN"],
  latencyClass: "NONE",
  historicalDepth: "depends on underlying NSE endpoints (blocked from this network)",
  authRequired: false,
  isFree: true,
  requiresOwnerApproval: false,
  permissionCategory: "RESTRICTED",
  rateLimitNote: "n/a while blocked",
  docsUrl: "https://github.com/BennyThadikaran/jugaad-data",
  licenceNote: "MIT library code; underlying data subject to NSE/BSE rights — automated use from this network is blocked/unverified",
  integrationStatus: "INTERFACE_ONLY",
  notes: "Library reviewed (research 2026-11-11): clean design, bhavcopy + index + F&O EOD downloads. Underlying endpoints (nsearchives.nseindia.com) return 403 to this deployment's honest clients — adapter implemented but honestly not operational here. Never auto-executes library code.",
};

export const NSEPYTHON_CAPABILITY: AdapterCapability = {
  id: "NSEPYTHON",
  name: "NSEPython (open-source NSE API wrapper)",
  category: "OPEN_SOURCE_LIB",
  adapterFile: "src/lib/market-data/adapters/restricted.ts",
  transport: ["REST"],
  exchanges: ["NSE"],
  dataTypes: ["QUOTE", "CANDLE", "OPTION_CHAIN"],
  latencyClass: "NONE",
  historicalDepth: "depends on underlying NSE website endpoints (blocked from this network)",
  authRequired: false,
  isFree: true,
  requiresOwnerApproval: false,
  permissionCategory: "RESTRICTED",
  rateLimitNote: "n/a while blocked",
  docsUrl: "https://github.com/aeron7/nsepython",
  licenceNote: "MIT library code; underlying data subject to NSE rights — website API automation unverified/blocked from this network",
  integrationStatus: "INTERFACE_ONLY",
  notes: "Wraps NSE website endpoints (class-D access pattern from a datacentre). The department does not bypass: no cookie reuse, no browser spoofing. Interface implemented; operational only if a permitted path is ever established from an authorised network.",
};

export const BSE_PUBLIC_CAPABILITY: AdapterCapability = {
  id: "BSE_PUBLIC",
  name: "BSE Public Download Facility (bhavcopy)",
  category: "RESTRICTED_ARCHIVE",
  adapterFile: "src/lib/market-data/adapters/restricted.ts",
  transport: ["REST"],
  exchanges: ["BSE"],
  dataTypes: ["CANDLE"],
  latencyClass: "EOD",
  historicalDepth: "UDiFF era ≥2024-07-08 (BSE)",
  authRequired: false,
  isFree: true,
  requiresOwnerApproval: false,
  permissionCategory: "RESTRICTED",
  rateLimitNote: "manual/browser use is the documented norm",
  docsUrl: "https://www.bseindia.com/download/download_reports.aspx",
  licenceNote: "official download facility — automated use UNVERIFIED (403 to honest datacentre clients); manual downloads fine",
  integrationStatus: "BLOCKED_NETWORK",
  notes: "Probed 2026-11-11: download URLs → HTTP 403 from the deployment datacentre. BSE EOD equity data is instead served via TejHQ (BSE tree from 2024-07-08) and Yahoo .BO (delayed).",
};

const NSE_ARCHIVES_PROBE = "https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_20261111_F_0000.csv.zip";
const BSE_PROBE = "https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_20261111_F_0000.CSV";

/** Single polite probe of the underlying endpoint — records the honest result. */
export async function probeBlockedEndpoint(providerId: string, url: string): Promise<{ ok: boolean; detail: string; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const res = await politeFetch(providerId, url, { method: "GET", timeoutMs: 15_000, retries: 0 });
    // A 200 here would be surprising but honest to report
    return { ok: true, detail: `HTTP ${res.status} — endpoint reachable (${res.text.length} bytes)`, latencyMs: Date.now() - t0 };
  } catch (e: any) {
    const status = e?.status ?? null;
    await recordFeedEvent(providerId, "REQUEST_ERROR", { endpoint: url, status, latencyMs: Date.now() - t0, detail: "blocked-endpoint probe" });
    return {
      ok: false,
      detail: status === 403
        ? `HTTP 403 — endpoint refuses non-browser clients from this network (blocked; not a malfunction)`
        : String(e?.message ?? e).slice(0, 200),
      latencyMs: Date.now() - t0,
    };
  }
}

export async function jugaadTest() { return probeBlockedEndpoint("JUGAAD_DATA", NSE_ARCHIVES_PROBE); }
export async function nsepythonTest() { return probeBlockedEndpoint("NSEPYTHON", NSE_ARCHIVES_PROBE); }
export async function bsePublicTest() { return probeBlockedEndpoint("BSE_PUBLIC", BSE_PROBE); }

/** Interface conformance: these throw honest errors — never fabricate data. */
export function restrictedUnavailable(providerId: string): never {
  throw new Error(`ADAPTER_UNAVAILABLE: ${providerId} underlying endpoints are blocked/unverified from this deployment network. No data is fabricated; the adapter interface exists for when a permitted path is established.`);
}

export function jugaadEnabled(cfg: MdConfig) { return resolveEnabled("JUGAAD_DATA", cfg); }
export function nsepythonEnabled(cfg: MdConfig) { return resolveEnabled("NSEPYTHON", cfg); }
export function bsePublicEnabled(cfg: MdConfig) { return resolveEnabled("BSE_PUBLIC", cfg); }
