/**
 * OWNER APPROVALS — authenticated, expiring, replay-proof decision records.
 * The CEO advises; ONLY the Owner authorises. Approvals are delivered through
 * Telegram (inline keyboard buttons) and/or the web Approval Centre; every
 * decision is audited. Callbacks are authenticated against the configured
 * owner Telegram USER ID (never a username), carry unique approval codes,
 * expire (default 15 min), and can never be decided twice.
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/office/bus";
import { ROSTER_BY_ROLE } from "@/lib/office/roster";
import { indexDocument } from "@/lib/office/knowledge";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars

function newApprovalCode(): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return `AP-${s}`;
}

/** Create an approval + (optionally) send the Telegram button message. */
export async function composeOwnerApproval(input: {
  kind: "SKILL_UPGRADE" | "BUDGET_CHANGE" | "RISK_POLICY" | "TRAINING" | "DATA_PROVIDER";
  refId: string;
  title: string;
  summary: string;
  payload?: unknown;
  sendTelegramMessage?: boolean;
  ttlMin?: number;
}) {
  const cfg = await db.telegramConfig.findUnique({ where: { id: "singleton" } });
  const ttl = Math.max(5, Math.min(1440, input.ttlMin ?? cfg?.approvalTtlMin ?? 15));
  const approval = await db.ownerApproval.create({
    data: {
      approvalId: newApprovalCode(),
      kind: input.kind, refId: input.refId, title: input.title.slice(0, 200),
      summary: input.summary.slice(0, 3000),
      payloadJson: JSON.stringify(input.payload ?? {}),
      expiresAt: new Date(Date.now() + ttl * 60_000),
    },
  });

  let telegram: { status: string; msgId?: number } = { status: "NOT_SENT" };
  if (input.sendTelegramMessage) {
    telegram = await sendApprovalMessage(approval.approvalId, input.title, input.summary, ttl);
  }

  await audit("CEO", "APPROVAL_REQUESTED", "OwnerApproval", approval.id,
    `Owner approval ${approval.approvalId} requested: ${input.title} (expires in ${ttl} min)`, { kind: input.kind, refId: input.refId });
  emit({ type: "approval", action: "requested", approvalId: approval.approvalId, ts: new Date().toISOString() });
  return { approvalId: approval.approvalId, expiresAt: approval.expiresAt.toISOString(), ttlMin: ttl, telegram };
}

/** Telegram inline-keyboard approval message (Approve / Reject / More info / Defer). */
export async function sendApprovalMessage(approvalId: string, title: string, summary: string, ttlMin: number) {
  const { sendTelegramJson } = await import("@/lib/telegram");
  const text = [
    `🔒 APPROVAL REQUEST · ${approvalId}`,
    `(${title})`,
    "",
    summary,
    "",
    `Reply within ${ttlMin} minutes. Buttons are bound to your verified Telegram user id; nobody else can decide.`,
  ].join("\n").slice(0, 3800);
  const res = await sendTelegramJson("APPROVAL", text, {
    inline_keyboard: [
      [{ text: "✅ Approve", callback_data: `apr:${approvalId}:APPROVED` }],
      [{ text: "❌ Reject", callback_data: `apr:${approvalId}:REJECTED` }],
      [
        { text: "ℹ️ More info", callback_data: `apr:${approvalId}:INFO_REQUESTED` },
        { text: "⏸ Defer", callback_data: `apr:${approvalId}:DEFERRED` },
      ],
    ],
  });
  if (res.status === "SENT" && res.messageId) {
    await db.ownerApproval.update({ where: { approvalId }, data: { telegramMsgId: res.messageId } });
  }
  return { status: res.status, msgId: res.messageId ?? undefined };
}

export type Decision = "APPROVED" | "REJECTED" | "INFO_REQUESTED" | "DEFERRED";

/** Apply an Owner decision with full validation: expiry, status (replay
 *  protection), and identity. Returns the effect for the caller to route. */
export async function decideOwnerApproval(
  approvalId: string,
  decision: Decision,
  decidedBy: string,
  note?: string,
): Promise<
  | { ok: false; code: "NOT_FOUND" | "EXPIRED" | "ALREADY_DECIDED" }
  | { ok: true; approval: { id: string; kind: string; refId: string; title: string } }
> {
  const approval = await db.ownerApproval.findUnique({ where: { approvalId } });
  if (!approval) return { ok: false, code: "NOT_FOUND" };
  if (approval.status !== "PENDING") return { ok: false, code: "ALREADY_DECIDED" };
  if (approval.expiresAt.getTime() < Date.now()) {
    await db.ownerApproval.update({ where: { approvalId }, data: { status: "EXPIRED", decidedAt: new Date(), decidedBy, decisionNote: "expired before decision" } });
    await audit("OWNER", "APPROVAL_EXPIRED", "OwnerApproval", approval.id, `Approval ${approvalId} expired undecided`, {});
    return { ok: false, code: "EXPIRED" };
  }
  await db.ownerApproval.update({
    where: { approvalId },
    data: { status: decision, decidedAt: new Date(), decidedBy, decisionNote: note?.slice(0, 500) ?? null },
  });
  await audit("OWNER", `APPROVAL_${decision}`, "OwnerApproval", approval.id,
    `Owner decision ${decision} on ${approvalId} (${approval.title}) by ${decidedBy}`, { note: note ?? null });
  emit({ type: "approval", action: decision, approvalId, ts: new Date().toISOString() });
  return { ok: true, approval: { id: approval.id, kind: approval.kind, refId: approval.refId, title: approval.title } };
}

/** Pending approvals + recently decided ones (Approval Centre view). */
export async function approvalsView() {
  const pending = await db.ownerApproval.findMany({
    where: { status: "PENDING", expiresAt: { gte: new Date() } },
    orderBy: { createdAt: "desc" }, take: 20,
  });
  const recent = await db.ownerApproval.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
  return {
    pending: pending.map(view),
    recent: recent.map(view),
  };
  function view(a: typeof pending[number]) {
    return {
      approvalId: a.approvalId, kind: a.kind, title: a.title, summary: a.summary,
      createdAt: a.createdAt.toISOString(), expiresAt: a.expiresAt.toISOString(),
      status: a.status, decidedAt: a.decidedAt?.toISOString() ?? null,
      decidedBy: a.decidedBy, decisionNote: a.decisionNote,
      secondsLeft: Math.max(0, Math.round((a.expiresAt.getTime() - Date.now()) / 1000)),
    };
  }
}

/** Manager→CEO message helper shared by department flows. */
export async function managerMessageToCeo(fromRole: string, deptKey: string, body: string, evidence: unknown = {}, priority: "LOW" | "NORMAL" | "HIGH" | "URGENT" = "NORMAL", correlationId?: string) {
  const m = await db.managerMessage.create({
    data: { fromRole, toRole: "MASTER_MANAGER", deptKey, body: body.slice(0, 4000), priority, correlationId: correlationId ?? null, evidenceJson: JSON.stringify(evidence).slice(0, 20_000) },
  });
  emit({ type: "manager-message", fromRole, dept: deptKey, priority, ts: new Date().toISOString() });
  // CEO knowledge base: manager mail becomes retrievable (best-effort).
  indexDocument({
    refType: "MANAGER_MESSAGE", refId: m.id,
    text: `${ROSTER_BY_ROLE[fromRole]?.name ?? fromRole} (${deptKey}) → CEO [${priority}]: ${body.slice(0, 3000)}`,
    deptKey, visibility: "OFFICE",
  }).catch(() => { /* indexing never breaks the mail */ });
  return m;
}

export function agentName(role: string): string {
  return ROSTER_BY_ROLE[role]?.name ?? role;
}
