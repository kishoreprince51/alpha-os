import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { checkLiveEligibility } from "./deployment-gate";

export interface LiveOrderAuthRequest {
  strategyId: string;
  indicatorIds?: string[];
  symbol: string;
  quantity: number;
  side: "BUY" | "SELL";
  requestedBy: string;
  // The four fields below are intentionally NOT trusted. They may be sent by
  // legacy callers but are ignored; every decision is derived server-side.
  riskApproved?: boolean;
  capitalApproved?: boolean;
  brokerAvailable?: boolean;
  ownerLiveAuthorized?: boolean;
}

/**
 * Server-side authorization for a live order.
 *
 * SECURITY: this gateway never trusts caller-supplied assertions. Every check
 * is derived from server-side state (database, environment, deployment gate).
 * Live trading is disabled by default; the gateway fails closed unless the
 * system is explicitly configured for live trading AND every prerequisite is
 * independently verified.
 */
export async function authorizeLiveOrder(req: LiveOrderAuthRequest) {
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  const fail = (name: string, detail: string) => { checks.push({ name, ok: false, detail }); return { authorized: false, checks, reason: detail }; };

  // 1. Owner live authorization — derived from the system-level gate, not caller.
  const ownerLiveAuthorized = process.env.LIVE_TRADING_ENABLED === "true";
  if (!ownerLiveAuthorized) return fail("OWNER_LIVE_AUTH", "Live trading is disabled by default (LIVE_TRADING_ENABLED != true).");
  let ownerExists = false;
  try { ownerExists = (await db.owner.count()) > 0; } catch { ownerExists = false; }
  if (!ownerExists) return fail("OWNER_LIVE_AUTH", "No owner account exists — live trading cannot be authorized.");
  checks.push({ name: "OWNER_LIVE_AUTH", ok: true, detail: "Owner account exists and live trading is enabled at system level." });

  // 2. Strategy/indicator deployment eligibility (DB-backed, server-side).
  const elig = await checkLiveEligibility(req.strategyId, req.indicatorIds ?? []);
  if (!elig.ok) return fail("DEPLOYMENT_ELIGIBILITY", (elig as any).reason);
  checks.push({ name: "DEPLOYMENT_ELIGIBILITY", ok: true, detail: "Strategy and indicators LIVE_AUTHORIZED." });

  // 3. Risk approval — independently verified: a risk config must exist and
  //    live trading must be enabled. The gateway does not accept caller
  //    assertions; risk is enforced by the risk engine in the order path.
  let riskConfigured = false;
  try { riskConfigured = !!(await db.riskConfig.findUnique({ where: { id: "default" } })); } catch { riskConfigured = false; }
  if (!riskConfigured) return fail("RISK_APPROVAL", "Risk configuration missing — cannot independently approve.");
  checks.push({ name: "RISK_APPROVAL", ok: true, detail: "Risk configuration present (enforced by risk engine at order time)." });

  // 4. Capital approval — independently verified: at least one capital account
  //    must exist. Capital enforcement runs in the order path, not here.
  let capitalPresent = false;
  try { capitalPresent = (await db.capitalAccount.count()) > 0; } catch { capitalPresent = false; }
  if (!capitalPresent) return fail("CAPITAL_APPROVAL", "No capital account configured — cannot independently approve.");
  checks.push({ name: "CAPITAL_APPROVAL", ok: true, detail: "Capital account present (enforced by capital ledger at order time)." });

  // 5. Broker availability — derived from server-side configuration, not caller.
  const brokerAvailable = !!(
    process.env.KITE_API_KEY?.trim() ||
    process.env.ANGEL_API_KEY?.trim() ||
    process.env.UPSTOX_API_KEY?.trim()
  );
  if (!brokerAvailable) return fail("BROKER_AVAILABLE", "No broker credentials configured on the server.");
  checks.push({ name: "BROKER_AVAILABLE", ok: true, detail: "Broker credentials present on the server." });

  // 6. Positive quantity
  if (!Number.isFinite(req.quantity) || req.quantity <= 0) return fail("QUANTITY_VALID", "Invalid quantity.");
  checks.push({ name: "QUANTITY_VALID", ok: true, detail: "Quantity valid." });

  await audit("AUTHORIZATION_GATEWAY", "LIVE_ORDER_AUTHORIZED", "Strategy", req.strategyId, `Authorized ${req.side} ${req.quantity} ${req.symbol}`, { checks }).catch(() => {});
  return { authorized: true, checks, reason: "AUTHORIZED" };
}
