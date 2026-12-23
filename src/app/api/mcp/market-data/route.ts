/**
 * UNIVERSAL MARKET DATA MCP SERVER — read-only JSON tool surface.
 *
 * GET  → tool catalogue (name + description, all read-only)
 * POST → { tool: "get_quote", args: { symbol: "RELIANCE" } } → provenance-tagged result
 *
 * Every department (CEO, research desks, committee, risk, paper trading)
 * consumes market data ONLY through these tools, so provenance, freshness
 * and honest-unavailable semantics are enforced in one place.
 */
import { ok, fail, handleError, readJson } from "@/lib/api";
import { invokeMcpTool, toolCatalogue } from "@/lib/market-data/mcp";
import { mcpAuthorized } from "@/lib/auth";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const access = await mcpAuthorized(req);
    if (!access.ok) return fail("UNAUTHORIZED", access.reason, 401);
    return ok({
      server: "universal-market-data-mcp",
      version: "1.0.0",
      read_only: true,
      tools: toolCatalogue(),
      guarantees: [
        "Every result carries provenance (source, exchange + received timestamps, freshness, label).",
        "Unavailable data returns an explicit UNAVAILABLE error — never fabricated data.",
        "Insufficient data for a trading decision carries NO_TRADE.",
        "Read-only: collection runs in the Market Data department pipeline, consumption here.",
      ],
      labels: ["OFFICIAL", "AUTHORIZED", "UNOFFICIAL", "EXPERIMENTAL", "DELAYED", "HISTORICAL", "STALE", "MOCK", "UNVERIFIED", "RESTRICTED"],
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const access = await mcpAuthorized(req);
    if (!access.ok) return fail("UNAUTHORIZED", access.reason, 401);
    const body = await readJson(req);
    const tool = String(body.tool || "");
    if (!tool) return fail("BAD_REQUEST", "need { tool, args }");
    const result = await invokeMcpTool(tool, (body.args ?? {}) as Record<string, unknown>);
    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
