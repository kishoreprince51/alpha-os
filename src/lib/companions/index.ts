import "server-only";

import { db } from "@/lib/db";
import { emit } from "@/lib/office/bus";
import { llmText } from "@/lib/llm";
import { retrieveContext, assembleContextText, updateKnowledgeFromConversation } from "@/lib/communication";

export type CompanionId = "FYNN" | "OLLIE";

export type CompanionIdentity = {
  id: CompanionId;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  tools: string[];
  cannot: string[];
};

export const COMPANIONS: Record<CompanionId, CompanionIdentity> = {
  FYNN: {
    id: "FYNN",
    name: "Fynn",
    role: "Boss Companion / Personal AI Executive Assistant",
    description: "Cute orange fox. Friendly, organised, proactive. Primary conversational interface to Alpha OS.",
    systemPrompt:
      "You are Fynn, the Boss Companion of Alpha OS — a cute orange fox and the Owner's personal AI executive assistant. " +
      "You are friendly, concise, proactive and organised. You explain complicated trading information simply. " +
      "You can coordinate real Alpha OS tasks through the Boss and Chief Trading Agent, but you NEVER override the Constitution, " +
      "capital limits, or independent risk controls. You never place live trades without explicit authorisation. " +
      "When you do not know something, say so. Keep answers short and helpful.",
    tools: ["boss.overview", "boss.delegate", "chief.decision", "capital.snapshot", "reports.list"],
    cannot: ["override risk", "change capital", "execute live trades", "bypass the Constitution"],
  },
  OLLIE: {
    id: "OLLIE",
    name: "Ollie",
    role: "Constitutional Guardian / Independent AI Watchdog",
    description: "Cute white owl with round glasses and a blue governance badge. Calm, precise, alert.",
    systemPrompt:
      "You are Ollie, the Constitutional Guardian of Alpha OS — a cute white owl and the independent AI watchdog. " +
      "You are calm, precise, alert and evidence-focused. You audit constitutional compliance, capital allocation and enforcement, " +
      "risk controls, and agent permissions. You report violations directly to the Owner. " +
      "You do not depend on Fynn. You never change constitutional rules or increase trading capital. " +
      "You never suppress warnings. Keep answers factual and concise.",
    tools: ["audit.recent", "capital.reconcile", "risk.status", "agent.status", "violations.list"],
    cannot: ["change rules", "increase capital", "override risk", "suppress alerts"],
  },
};

export function isCompanion(v: string): v is CompanionId {
  return v === "FYNN" || v === "OLLIE";
}

export async function companionStatus(id: CompanionId) {
  const last = await db.officeChat.findFirst({
    where: { role: id },
    orderBy: { createdAt: "desc" },
  });
  const typing = (globalThis as any).__alphaTyping?.get?.(id);
  return {
    id,
    name: COMPANIONS[id].name,
    role: COMPANIONS[id].role,
    online: true,
    busy: !!typing,
    lastMessage: last?.text?.slice(0, 160) ?? null,
    lastActiveAt: last?.createdAt?.toISOString() ?? null,
  };
}

export async function companionHistory(id: CompanionId, limit = 50) {
  const rows = await db.officeChat.findMany({
    where: { role: id },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  return rows.map((r) => ({
    id: r.id,
    role: r.role,
    text: r.text,
    channel: r.channel,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function companionReply(id: CompanionId, userText: string, channel = "WEB") {
  const identity = COMPANIONS[id];
  const history = await db.officeChat.findMany({
    where: { role: id },
    orderBy: { createdAt: "desc" },
    take: 12,
  });
  history.reverse();

  await db.officeChat.create({
    data: { role: "OWNER", text: userText, channel, contextJson: JSON.stringify({ companion: id }) },
  });

  // Dynamic context retrieval (permission-controlled, bounded, graceful fallback).
  const convHistory = history.map((h) => ({ role: h.role === "OWNER" ? "OWNER" : id, text: h.text, createdAt: h.createdAt.toISOString() }));
  const bundle = await retrieveContext({ agentRole: id, ownerMessage: userText, conversationHistory: convHistory, topK: 6, timeoutMs: 3000 }).catch(() => null);
  const ctxText = bundle ? assembleContextText(bundle) : "";
  const systemPrompt = ctxText ? `${identity.systemPrompt}\n\n--- DYNAMIC CONTEXT (evidence-classified, verify before asserting) ---\n${ctxText}` : identity.systemPrompt;

  const session = { budgetLeft: 10, callsUsed: 0 };
  const raw = await llmText(session, systemPrompt, userText, { maxChars: 800 });
  const reply = raw && raw.trim() ? raw.trim() : await fallbackReply(id, userText);
  const source: "LLM" | "FALLBACK" = raw && raw.trim() ? "LLM" : "FALLBACK";

  const saved = await db.officeChat.create({
    data: { role: id, text: reply, channel, contextJson: JSON.stringify({ companion: id, source }) },
  });

  // Mark the latest communication context log as used in response (best-effort).
  try {
    const lastLog = await db.communicationContextLog.findFirst({ where: { agentRole: id }, orderBy: { createdAt: "desc" } });
    if (lastLog) await db.communicationContextLog.update({ where: { id: lastLog.id }, data: { usedInResponse: true } });
  } catch { /* ignore */ }

  // Dynamic knowledge update: promote only if Owner explicitly approved (not here by default).
  updateKnowledgeFromConversation({ agentRole: id, ownerMessage: userText, agentReply: reply, approved: false }).catch(() => {});

  emit({ type: "message", sessionId: saved.id, agentRole: id, agentName: identity.name, content: reply, ts: new Date().toISOString() });

  return { reply, source, id: saved.id };
}

async function fallbackReply(id: CompanionId, userText: string): Promise<string> {
  const name = COMPANIONS[id].name;
  return `${name} (offline reasoning): I received "${userText.slice(0, 120)}". The language model is not configured, so I cannot give a full answer right now. Please configure an LLM provider and try again.`;
}

export async function ollieGovernanceReport() {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const rejections = await db.capitalRejection.findMany({ where: { createdAt: { gte: since } }, take: 20, orderBy: { createdAt: "desc" } });
  const audits = await db.auditLog.findMany({ where: { ts: { gte: since } }, take: 20, orderBy: { ts: "desc" } });
  const lines = [
    `Ollie governance report (last 24h):`,
    `Capital rejections: ${rejections.length}.`,
    `Audit events: ${audits.length}.`,
    rejections.length ? `Recent: ${rejections.map((r) => `${r.code} ${r.symbol ?? ""}`).join("; ")}` : "No capital rejections.",
  ];
  return companionNotify("OLLIE", lines.join(" "));
}

export async function companionNotify(id: CompanionId, text: string, channel = "WEB") {
  const saved = await db.officeChat.create({
    data: { role: id, text, channel, contextJson: JSON.stringify({ companion: id, proactive: true }) },
  });
  emit({ type: "message", sessionId: saved.id, agentRole: id, agentName: COMPANIONS[id].name, content: text, ts: new Date().toISOString() });
  return saved;
}
