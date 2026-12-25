/**
 * BOSS FINANCIAL CONTROLS — authenticated owner pause / resume switches.
 *
 * Controls never bypass the risk gateway or capital constitution: pausing only
 * blocks new entries (exits are always allowed). Controls are stored in
 * BossControl (unique scope+target), audited, and recorded as CONTROL_CHANGE
 * events in the financial event log.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { appendFinancialEvent } from "@/lib/boss/financial-ledger";

export const CONTROL_SCOPES = ["TRADING", "AGENT", "STRATEGY", "DEPARTMENT"] as const;
export type ControlScope = (typeof CONTROL_SCOPES)[number];

export type BossGateInput = {
  strategy?: string | null;
  agents?: Array<string | null | undefined>;
  departments?: Array<string | null | undefined>;
};

function normAgent(a: string): string {
  return a.trim().toUpperCase().replace(/^AGENT:/, "");
}

export async function listControls() {
  const rows = await db.bossControl.findMany({ orderBy: [{ scope: "asc" }, { target: "asc" }] });
  const active = rows.filter((r) => r.paused);
  return {
    controls: rows.map((r) => ({
      id: r.id, scope: r.scope, target: r.target, paused: r.paused, reason: r.reason,
      updatedBy: r.updatedBy, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
    })),
    paused: {
      trading: active.some((r) => r.scope === "TRADING"),
      agents: active.filter((r) => r.scope === "AGENT").map((r) => r.target),
      strategies: active.filter((r) => r.scope === "STRATEGY").map((r) => r.target),
      departments: active.filter((r) => r.scope === "DEPARTMENT").map((r) => r.target),
    },
    note: "Pausing blocks NEW entry orders only. Exits, stop-losses and risk actions are never blocked. The risk gateway and capital constitution stay authoritative.",
  };
}

/** Create or update a pause control. Owner-authenticated at the route layer. */
export async function setBossControl(input: {
  scope: string; target?: string; paused: boolean; reason?: string; actor?: string;
}) {
  const scope = String(input.scope || "").toUpperCase() as ControlScope;
  if (!CONTROL_SCOPES.includes(scope)) throw new Error("INVALID_CONTROL_SCOPE");
  let target = String(input.target ?? "").trim().slice(0, 80).toUpperCase();
  if (scope === "TRADING") target = "ALL";
  if (!target) throw new Error("CONTROL_TARGET_REQUIRED");
  const paused = !!input.paused;
  const reason = (input.reason ?? "").trim().slice(0, 300) || null;
  const actor = input.actor ?? "OWNER_WEB";

  const row = await db.bossControl.upsert({
    where: { scope_target: { scope, target } },
    create: { scope, target, paused, reason, updatedBy: actor },
    update: { paused, reason, updatedBy: actor },
  });
  const label = `${scope}:${target}`;
  await audit("USER", paused ? "BOSS_CONTROL_PAUSED" : "BOSS_CONTROL_RESUMED", "BossControl", row.id,
    `${label} ${paused ? "PAUSED" : "RESUMED"}${reason ? ` — ${reason}` : ""}`, { scope, target, paused, reason, updatedBy: actor });
  await appendFinancialEvent({
    idemKey: `control:${row.id}:${Date.now()}:${randomUUID().slice(0, 8)}`,
    env: "PAPER", eventType: "CONTROL_CHANGE", amount: 0, actor, refType: "BossControl", refId: row.id,
    reason: `${label} ${paused ? "paused" : "resumed"}${reason ? `: ${reason}` : ""}`,
    metadata: { scope, target, paused, reason },
  });
  try {
    const { sendTelegram } = await import("@/lib/telegram");
    await sendTelegram("BOSS_CONTROL", `${paused ? "⏸️" : "▶️"} Boss control ${label} ${paused ? "PAUSED" : "RESUMED"}${reason ? ` — ${reason}` : ""}\nRisk gateway and capital constitution are unchanged.`);
  } catch { /* delivery is best effort and logged by telegram lib */ }
  return {
    control: { id: row.id, scope: row.scope, target: row.target, paused: row.paused, reason: row.reason, updatedBy: row.updatedBy, updatedAt: row.updatedAt.toISOString() },
  };
}

/** Gate used by order / approval paths. Returns allowed:false when a pause matches. */
export async function checkBossTradingGate(input: BossGateInput = {}): Promise<{
  allowed: boolean; code?: string; detail?: string;
}> {
  const paused = await db.bossControl.findMany({ where: { paused: true } });
  if (!paused.length) return { allowed: true };
  const trading = paused.find((r) => r.scope === "TRADING");
  if (trading) {
    return { allowed: false, code: "BOSS_TRADING_PAUSED", detail: `all new trading is paused by the owner${trading.reason ? `: ${trading.reason}` : ""}` };
  }
  const agents = (input.agents ?? []).filter(Boolean).map((a) => normAgent(String(a)));
  const agentPaused = paused.find((r) => r.scope === "AGENT" && agents.includes(normAgent(r.target)));
  if (agentPaused) {
    return { allowed: false, code: "BOSS_AGENT_PAUSED", detail: `agent ${agentPaused.target} is paused by the owner${agentPaused.reason ? `: ${agentPaused.reason}` : ""}` };
  }
  const strategy = (input.strategy ?? "").trim().toUpperCase();
  if (strategy) {
    const stratPaused = paused.find((r) => r.scope === "STRATEGY" && r.target.toUpperCase() === strategy);
    if (stratPaused) {
      return { allowed: false, code: "BOSS_STRATEGY_PAUSED", detail: `strategy ${stratPaused.target} is paused by the owner${stratPaused.reason ? `: ${stratPaused.reason}` : ""}` };
    }
  }
  const depts = (input.departments ?? []).filter(Boolean).map((d) => String(d).trim().toUpperCase());
  const deptPaused = paused.find((r) => r.scope === "DEPARTMENT" && depts.includes(r.target.toUpperCase()));
  if (deptPaused) {
    return { allowed: false, code: "BOSS_DEPARTMENT_PAUSED", detail: `department ${deptPaused.target} is paused by the owner${deptPaused.reason ? `: ${deptPaused.reason}` : ""}` };
  }
  return { allowed: true };
}

/** Cancel eligible pending paper orders (OPEN / PARTIAL / PENDING_FILL / PENDING_APPROVAL). */
export async function cancelEligiblePendingOrders(reason = "Owner cancelled eligible pending paper orders", actor = "OWNER_WEB") {
  const { cancelAllOpenOrders } = await import("@/lib/paper-orders");
  const res = await cancelAllOpenOrders(reason);
  await audit("USER", "BOSS_CANCELLED_PENDING_ORDERS", "PaperOrder", null,
    `${reason}: cancelled ${res.cancelled.length}, failed ${res.failed.length}`, { cancelled: res.cancelled, failed: res.failed, actor });
  await appendFinancialEvent({
    idemKey: `cancel-pending:${Date.now()}:${randomUUID().slice(0, 8)}`,
    env: "PAPER", eventType: "CONTROL_CHANGE", amount: 0, actor, refType: "PaperOrder", refId: null,
    reason: `pending orders cancelled: ${res.cancelled.length} cancelled, ${res.failed.length} failed`,
    metadata: { action: "CANCEL_PENDING", cancelled: res.cancelled.length, failed: res.failed.length },
  });
  return { ...res, note: "Only eligible pending paper orders were cancelled. Filled orders, trades and history are never changed." };
}
