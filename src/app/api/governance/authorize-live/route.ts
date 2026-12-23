import { NextResponse } from "next/server";
import { z } from "zod";
import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { authorizeLiveOrder } from "@/lib/governance/authorization-gateway";
import { audit } from "@/lib/audit";

const LiveAuthSchema = z.object({
  strategyId: z.string().min(1).max(128),
  symbol: z.string().min(1).max(32),
  quantity: z.number().finite().positive().max(1_000_000),
  side: z.enum(["BUY", "SELL"]),
  indicatorIds: z.array(z.string().min(1).max(128)).max(64).optional(),
  // Legacy caller-supplied approval flags are explicitly rejected if present:
  riskApproved: z.never().optional(),
  capitalApproved: z.never().optional(),
  brokerAvailable: z.never().optional(),
  ownerLiveAuthorized: z.never().optional(),
}).strict();

export const runtime = "nodejs";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("BAD_REQUEST", "Invalid JSON body", 400);
  }

  const parsed = LiveAuthSchema.safeParse(body);
  if (!parsed.success) {
    await audit("AUTHORIZATION_GATEWAY", "LIVE_ORDER_AUTH_REJECTED", "Strategy", "n/a", "Malformed or forged authorization request", {
      issues: parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message),
    }).catch(() => {});
    return fail("VALIDATION_ERROR", parsed.error.issues.map((i) => i.message).join("; "), 400);
  }

  // requestedBy is derived server-side from the authenticated owner session,
  // never from the request body.
  const result = await authorizeLiveOrder({
    strategyId: parsed.data.strategyId,
    symbol: parsed.data.symbol,
    quantity: parsed.data.quantity,
    side: parsed.data.side,
    indicatorIds: parsed.data.indicatorIds,
    requestedBy: "OWNER",
  });

  if (!result.authorized) {
    return NextResponse.json(
      { ok: false, error: "NOT_AUTHORIZED", detail: result.reason, checks: result.checks },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }
  return ok(result);
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  return fail("METHOD_NOT_ALLOWED", "Use POST", 405);
}
