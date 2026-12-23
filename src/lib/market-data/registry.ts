/**
 * PROVIDER REGISTRY — the department's adapter catalogue.
 *
 * Single source of truth for capability metadata (mirrored into the
 * MarketDataSource table by the migration script) and the dispatch surface
 * used by the central engine. Adding a provider = one capability + one
 * dispatch entry; nothing else changes.
 */
import type { AdapterCapability } from "./types";
import { loadMdConfig, resolveEnabled } from "./config";
import { NSE_MCP_CM_CAPABILITY, NSE_MCP_BH_CAPABILITY, nseMcpTest } from "./adapters/nse-mcp";
import { TEJHQ_CAPABILITY, tejhqTest } from "./adapters/tejhq";
import { YAHOO_CAPABILITY, yahooTest } from "./adapters/yahoo";
import { JUGAAD_DATA_CAPABILITY, NSEPYTHON_CAPABILITY, BSE_PUBLIC_CAPABILITY, jugaadTest, nsepythonTest, bsePublicTest } from "./adapters/restricted";
import { TRUEDATA_CAPABILITY, GFDL_CAPABILITY, MARKET_DEPTH_CAPABILITY, vendorTest } from "./adapters/paid";

export const ALL_CAPABILITIES: AdapterCapability[] = [
  NSE_MCP_CM_CAPABILITY,
  NSE_MCP_BH_CAPABILITY,
  TEJHQ_CAPABILITY,
  YAHOO_CAPABILITY,
  JUGAAD_DATA_CAPABILITY,
  NSEPYTHON_CAPABILITY,
  BSE_PUBLIC_CAPABILITY,
  TRUEDATA_CAPABILITY,
  GFDL_CAPABILITY,
  MARKET_DEPTH_CAPABILITY,
];

export function capabilityById(id: string): AdapterCapability | undefined {
  return ALL_CAPABILITIES.find((c) => c.id === id);
}

export interface ConnectionTestResult {
  ok: boolean;
  detail: string;
  latencyMs: number;
}

/** Honest connection test per provider. Disabled/paid providers report their
 * real state; blocked endpoints are probed once, politely. */
export async function testProviderConnection(id: string): Promise<ConnectionTestResult> {
  switch (id) {
    case "NSE_MCP_CM": return nseMcpTest("NSE_MCP_CM");
    case "NSE_MCP_BH": return nseMcpTest("NSE_MCP_BH");
    case "TEJHQ": return tejhqTest();
    case "YAHOO": return yahooTest();
    case "JUGAAD_DATA": return jugaadTest();
    case "NSEPYTHON": return nsepythonTest();
    case "BSE_PUBLIC": return bsePublicTest();
    case "TRUEDATA": return vendorTest("TRUEDATA");
    case "GFDL": return vendorTest("GFDL");
    case "MARKET_DEPTH": return vendorTest("MARKET_DEPTH");
    default: return { ok: false, detail: `unknown provider ${id}`, latencyMs: 0 };
  }
}

/** Runtime enablement snapshot for every provider (env policy + credentials). */
export function providerEnablement(): Array<{ id: string; enabled: boolean; reason: string; authStatus: string }> {
  const cfg = loadMdConfig();
  return ALL_CAPABILITIES.map((c) => {
    const r = resolveEnabled(c.id, cfg);
    return { id: c.id, enabled: r.enabled, reason: r.reason, authStatus: r.authStatus };
  });
}

/** Source-quality ranking used by the selection rules (higher = better).
 * freshness rank first, then permission strength, then health score. */
export function sourceQualityRank(cap: AdapterCapability): number {
  const latencyRank: Record<string, number> = {
    NEAR_REAL_TIME_DELAYED: 4, DELAYED: 3, EOD: 2, INDICATIVE: 1, NONE: 0,
  };
  return latencyRank[cap.latencyClass] ?? 0;
}
