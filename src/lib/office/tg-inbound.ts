/**
 * TELEGRAM INBOUND WORKER — Owner ↔ CEO two-way channel (prompt §3).
 *
 * Long-polls getUpdates with a persisted offset (replay protection), verifies
 * EVERY sender against the configured owner Telegram USER ID (never a
 * username), routes natural-language messages through the deterministic
 * intent router (falling back to the record-grounded CEO chat), and handles
 * authenticated approval callbacks with expiry + replay protection. Telegram
 * and the web CEO chat share one OfficeChat history (channel=TELEGRAM).
 */
import { db } from "@/lib/db";
import { tgApi, sendTelegramJson } from "@/lib/telegram";
import { askCeo } from "@/lib/office/ceo";
import { budgetStatus } from "@/lib/budget";
import { decideOwnerApproval } from "@/lib/approvals";
import { istDayKey } from "@/lib/office/state";
import { audit } from "@/lib/audit";
import { startTask, endTask } from "@/lib/office/store";

const POLL_TIMEOUT_S = 25;
const G = globalThis as unknown as { __alphaTgPoller?: { running: boolean; timer: NodeJS.Timeout | null } };

export function tgPollerStatus() {
  return { running: !!(G.__alphaTgPoller?.running) };
}

/** Start the poll loop (called from instrumentation; guarded against stacking). */
export function startTelegramPoller() {
  if (G.__alphaTgPoller?.running) return;
  G.__alphaTgPoller = { running: true, timer: null };
  console.log("[telegram] inbound poller started");
  loop().catch((e) => console.error("[telegram] poller crashed:", e?.message));
}

export function stopTelegramPoller() {
  if (G.__alphaTgPoller?.timer) clearTimeout(G.__alphaTgPoller.timer);
  if (G.__alphaTgPoller) G.__alphaTgPoller.running = false;
}

async function loop() {
  for (;;) {
    const cfg = await db.telegramConfig.findUnique({ where: { id: "singleton" } });
    if (!cfg?.pollEnabled || !cfg?.botToken || !cfg?.ownerUserId) {
      await sleep(15_000);
      continue;
    }
    try {
      const res = await tgApi("getUpdates", {
        offset: (cfg.lastUpdateId ?? 0) + 1,
        timeout: POLL_TIMEOUT_S,
        allowed_updates: ["message", "callback_query"],
      });
      const updates = res?.result ?? [];
      for (const upd of updates) await handleUpdate(upd);
      if (!updates.length) await sleep(2000); // no hot-loop against instant-answering mocks/proxies
    } catch (e: any) {
      if (!/TELEGRAM_NOT_CONFIGURED/.test(String(e?.message))) {
        console.error("[telegram] poll error:", String(e?.message ?? e).slice(0, 200));
      }
      await sleep(10_000);
    }
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

type TgUpdate = {
  update_id: number;
  message?: { message_id: number; chat: { id: number }; from?: { id: number; first_name?: string; username?: string }; text?: string };
  callback_query?: { id: string; from: { id: number; first_name?: string; username?: string }; data?: string; message?: { message_id: number; chat: { id: number } } };
};

async function handleUpdate(upd: TgUpdate) {
  const cfg = await db.telegramConfig.findUnique({ where: { id: "singleton" } });
  if (!cfg) return;
  // advance the offset FIRST — a failing handler must not cause reprocessing
  if (upd.update_id > (cfg.lastUpdateId ?? 0)) {
    await db.telegramConfig.update({ where: { id: "singleton" }, data: { lastUpdateId: upd.update_id } });
  }

  // EXACTLY-ONCE claim: Next dev runs instrumentation in several render
  // workers, so multiple poller instances may receive the same update. The
  // TelegramInbound row's UNIQUE id makes creation an atomic claim — a
  // conflict means another worker already owns this update.
  const claim = async (data: Record<string, unknown>) => {
    try {
      await db.telegramInbound.create({ data: { updateId: upd.update_id, ...data } as any });
      return true;
    } catch (e: any) {
      if (String(e?.code) === "P2002") return false; // claimed by another worker
      throw e;
    }
  };

  if (upd.callback_query) {
    const cb = upd.callback_query;
    const fromId = String(cb.from?.id ?? "");
    if (!(await claim({
      fromUserId: fromId, fromName: cb.from?.first_name ?? cb.from?.username ?? "",
      chatId: String(cb.message?.chat.id ?? cfg.chatId ?? ""), kind: "CALLBACK",
      text: null, callbackData: cb.data ?? null,
    }))) return;
    // authentication: ONLY the configured owner user id may decide
    if (!cfg.ownerUserId || fromId !== cfg.ownerUserId) {
      await tgApi("answerCallbackQuery", { callback_query_id: cb.id, text: "Not authorised: only the Owner's Telegram account can decide." }).catch(() => {});
      await audit("OWNER", "TG_CALLBACK_DENIED", "TelegramInbound", String(upd.update_id), `Unauthorised callback from user ${fromId} (data ${cb.data})`, {});
      await db.telegramInbound.update({ where: { updateId: upd.update_id }, data: { routed: "DENIED", handled: true, response: "not authorised" } }).catch(() => {});
      return;
    }
    const routed = await handleApprovalCallback(cb.id, cb.data ?? "", fromId);
    await db.telegramInbound.update({ where: { updateId: upd.update_id }, data: { routed, handled: true } }).catch(() => {});
    return;
  }

  const msg = upd.message;
  if (!msg?.text) return;
  const fromId = String(msg.from?.id ?? "");
  const fromName = msg.from?.first_name ?? msg.from?.username ?? "unknown";
  if (!(await claim({
    fromUserId: fromId, fromName, chatId: String(msg.chat.id), kind: "MESSAGE",
    text: msg.text.slice(0, 2000),
  }))) return;
  // authentication: ONLY the configured owner user id may talk to the CEO
  if (!cfg.ownerUserId || fromId !== cfg.ownerUserId) {
    await sendTelegramJson("INBOUND_DENIED",
      "This bot is the private line of the Project Alpha CEO office. Your user id is not authorised; the message was logged for security review and no action was taken.").catch(() => {});
    await audit("OWNER", "TG_MESSAGE_DENIED", "TelegramInbound", String(upd.update_id), `Unauthorised message from ${fromName} (${fromId})`, { text: msg.text.slice(0, 200) });
    await db.telegramInbound.update({ where: { updateId: upd.update_id }, data: { routed: "DENIED", handled: true, response: "not authorised" } }).catch(() => {});
    return;
  }

  const task = await startTask("MASTER_MANAGER", "TELEGRAM", `Owner message via Telegram: "${msg.text.slice(0, 60)}"`);
  try {
    const reply = await routeOwnerMessage(msg.text, fromName);
    const sent = await sendTelegramJson("CEO_REPLY", reply.text);
    await db.telegramInbound.update({
      where: { updateId: upd.update_id },
      data: { routed: reply.intent, handled: true, response: reply.text.slice(0, 2000) },
    }).catch(() => {});
    await endTask(task.id, "COMPLETED", { intent: reply.intent, delivery: sent.status });
  } catch (e: any) {
    await sendTelegramJson("CEO_REPLY", `I could not process that request (${String(e?.message ?? e).slice(0, 120)}). Nothing was changed.`).catch(() => {});
    await endTask(task.id, "FAILED", { error: String(e?.message ?? e).slice(0, 200) });
    await db.telegramInbound.update({ where: { updateId: upd.update_id }, data: { routed: "ERROR", handled: true, response: String(e?.message ?? e).slice(0, 300) } }).catch(() => {});
  }
}

/** Deterministic intent router — no LLM needed for commands; the CEO chat
 *  (records-grounded) answers everything else. */
export async function routeOwnerMessage(text: string, fromName: string): Promise<{ intent: string; text: string }> {
  const t = text.trim();
  const lower = t.toLowerCase();

  // approval text commands (button fallback): "approve AP-XXXX"
  const apMatch = lower.match(/^(approve|reject|defer|more info on|info on)\s+(ap-[a-z0-9]+)$/);
  if (apMatch) {
    const decision = apMatch[1] === "approve" ? "APPROVED" : apMatch[1] === "reject" ? "REJECTED" : "INFO_REQUESTED";
    const r = await decideOwnerApproval(apMatch[2].toUpperCase(), decision as any, `OWNER_TELEGRAM`);
    if (!r.ok) {
      const msg = r.code === "NOT_FOUND" ? "I cannot find that approval code." : r.code === "EXPIRED" ? "That approval expired before a decision was recorded." : "That approval was already decided — no double decisions.";
      return { intent: `APPROVAL_${r.code}`, text: msg };
    }
    return { intent: "APPROVAL_DECIDED", text: `Recorded: ${decision} on ${apMatch[2].toUpperCase()} (${r.approval.title}). ${decision === "APPROVED" ? "The controlled rollout will proceed and is fully audited." : "No rollout will happen."} The web Approval Centre shows the full record.` };
  }

  // ── Investment Office v4: owner capital commands (finance check-in answers) ──
  // must run BEFORE the generic budget/capital query below.
  const capSet = lower.match(/^capital\s+([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:inr|rs|rupees|₹)?$/)
    ?? lower.match(/^(?:set|update|change)\s+(?:my\s+)?capital\s+(?:to\s+)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/);
  if (capSet) {
    const amount = Number(capSet[1].replace(/,/g, ""));
    try {
      const { updateFinanceProfile } = await import("@/lib/finance");
      const p = await updateFinanceProfile({ totalCapital: amount }, "TELEGRAM", { confirmCapital: true });
      return {
        intent: "CAPITAL_SET",
        text: [
          `Recorded: your investment capital is now ₹${amount.toLocaleString("en-IN")} (confirmed just now via Telegram).`,
          `Allocated to open paper positions: ₹${p.allocatedCapital.toLocaleString("en-IN")} (SIMULATED, valued at cost) — so roughly ₹${(p.availableCapital ?? 0).toLocaleString("en-IN")} unallocated.`,
          "All budget and risk gates now plan against this figure. Paper-trading balances stay separate from your real capital.",
          "The trading budget (Capital Constitution) is separate and can only be allocated or changed by Boss in the web Capital Management dashboard. Telegram cannot place orders or change the trading budget.",
        ].join("\n"),
      };
    } catch (e: any) {
      return { intent: "CAPITAL_SET_FAILED", text: `I could not record that amount (${String(e?.message ?? e).slice(0, 120)}). The capital figure must be between ₹100 and ₹10,00,00,00,000. Nothing was changed.` };
    }
  }
  if (/^(confirmed|confirm|same amount|no change|unchanged)$/.test(lower)) {
    const { confirmCapital } = await import("@/lib/finance");
    const p = await confirmCapital("TELEGRAM");
    return {
      intent: "CAPITAL_CONFIRMED",
      text: p.totalCapital == null
        ? "Thank you — but I do not have a capital figure on record yet. Reply \"capital <amount>\" (e.g. \"capital 50000\") so the office can plan properly."
        : `Thank you — the capital figure stays ₹${p.totalCapital.toLocaleString("en-IN")} (confirmed just now via Telegram). Allocated to open paper positions: ₹${p.allocatedCapital.toLocaleString("en-IN")}.`,
    };
  }

  // ── CAPITAL CONSTITUTION §18: Telegram can never place trades, allocate the
  // trading budget, or override/bypass the capital enforcement engine. ──
  const tradeCommand = /^(buy|sell|short|cover|place|execute|order|cancel|exit|close|square)\b/.test(lower)
    || /\b(place|submit|execute|cancel|modify)\s+(an?\s+)?(order|trade)\b/.test(lower)
    || /\b(buy|sell|short|cover)\s+\d+/.test(lower)
    || /\b(override|bypass)\b/.test(lower)
    || /\b(allocate|allocation|increase|decrease|raise|lower|change|set)\b.*\b(budget|allocation|limit|capital)\b/.test(lower)
    || /\b(unlock|disable)\b.*\b(lock|limit|capital|budget)\b/.test(lower)
    || /\b(leverage|margin|f&o|futures?|options?)\b.*\b(trade|order|buy|sell|position)\b/.test(lower);
  if (tradeCommand) {
    await audit("OWNER", "TELEGRAM_TRADING_DENIED", "TelegramInbound", null,
      `Telegram trading/override command denied: ${t.slice(0, 160)}`, {}).catch(() => {});
    return {
      intent: "TRADING_NOT_ALLOWED",
      text: "Trading orders, budget overrides and trading-capital allocation changes cannot be executed from Telegram. Every order must pass the backend Capital Enforcement Engine. Boss can allocate, decrease or lock the trading budget only in the web Capital Management dashboard.",
    };
  }

  // budget / capital queries
  if (/\b(budget|capital|balance|how much.*(left|available)|spend)\b/.test(lower)) {
    const b = await budgetStatus();
    return {
      intent: "BUDGET_STATUS",
      text: [
        `Budget for ${b.day} (Owner-configured, paper-trading only):`,
        `• Daily deployable: ₹${b.config.dailyDeployable} (cap ${b.config.maxUtilisationPct}% = ₹${b.deployableCap})`,
        `• Remaining today: ₹${b.remainingToday}`,
        `• Max risk/position: ₹${b.config.maxRiskPerPosition} · max daily loss: ₹${b.config.maxDailyLoss} (₹${b.dailyLossRemaining} remaining)`,
        `• Open positions: ${b.openPositions}/${b.config.maxConcurrentPositions} · realised PnL today: ₹${b.realisedPnlToday}`,
        b.rejections ? `• Gate rejections today: ${b.rejections} (limits enforced)` : "",
        "A budget is research permission on paper — never a spend authorisation.",
      ].filter(Boolean).join("\n"),
    };
  }

  // pause / resume research
  if (/\b(pause|halt|stop)\b.*\b(research|operations|activities)\b/.test(lower) || lower === "pause") {
    await db.setting.upsert({ where: { key: "research_paused" }, create: { key: "research_paused", value: "true" }, update: { value: "true" } });
    await audit("OWNER", "RESEARCH_PAUSED", "Setting", "research_paused", "Owner paused autonomous research via Telegram", {});
    return { intent: "RESEARCH_PAUSED", text: "All autonomous research is paused. Scheduled cycles (briefings, monitors, meetings) will not run. The risk engine and kill switch remain armed. Say \"resume research\" to continue." };
  }
  if (/\b(resume|continue|restart)\b.*\b(research|operations)\b/.test(lower) || lower === "resume") {
    await db.setting.upsert({ where: { key: "research_paused" }, create: { key: "research_paused", value: "false" }, update: { value: "false" } });
    await audit("OWNER", "RESEARCH_RESUMED", "Setting", "research_paused", "Owner resumed autonomous research via Telegram", {});
    return { intent: "RESEARCH_RESUMED", text: "Autonomous research resumed. The next scheduler tick will continue the normal market-aware cadence." };
  }
  if (/\b(paused|status)\b/.test(lower) && /research/.test(lower)) {
    const s = await db.setting.findUnique({ where: { key: "research_paused" } });
    return { intent: "RESEARCH_STATUS", text: `Autonomous research is currently ${s?.value === "true" ? "PAUSED (by your instruction)" : "ACTIVE"}. The kill switch is a separate risk control.` };
  }

  // EOD / performance report
  if (/\b(eod|end.of.day|report|performance|how did we do|summary)\b/.test(lower)) {
    const b = await budgetStatus();
    const recs = await db.recommendation.findMany({ where: { createdAt: { gte: new Date(istDayKey() + "T00:00:00+05:30") } }, include: { instrument: true } });
    const meetings = await db.committeeSession.count({ where: { startedAt: { gte: new Date(istDayKey() + "T00:00:00+05:30") } } });
    return {
      intent: "EOD_REPORT",
      text: [
        `Company report — ${istDayKey()} (all data SIMULATED/UNOFFICIAL, paper trading only):`,
        `• Meetings held: ${meetings} · recommendations issued: ${recs.length}`,
        recs.length ? `• Latest: ${recs.slice(0, 3).map((r) => `${r.instrument.symbol} ${r.recommendation} (${r.status})`).join("; ")}` : "• No recommendations today — the committee preferred NO TRADE where evidence was thin.",
        `• Budget: ₹${b.remainingToday} of ₹${b.deployableCap} deployable remaining; realised PnL ₹${b.realisedPnlToday}; ${b.rejections} gate rejection(s).`,
        "Detailed research, evidence and audit trails are in the app (Reports section). This message summarises records — it does not promise performance.",
      ].join("\n"),
    };
  }

  // skills / training / github queries
  if (/\b(skill|training|github|capabilit)\b/.test(lower)) {
    const [repos, skills, gaps, pending] = await Promise.all([
      db.skillSourceRepo.count(),
      db.skillRecord.count(),
      db.skillGap.count({ where: { status: "OPEN" } }),
      db.ownerApproval.count({ where: { status: "PENDING" } }),
    ]);
    const latest = await db.discoveryRun.findFirst({ orderBy: { startedAt: "desc" } });
    return {
      intent: "SKILLS_STATUS",
      text: [
        "Skills Intelligence department status:",
        `• Repositories under watch: ${repos} (15 initial + discovered)`,
        `• Skills in the registry: ${skills} · open skill gaps: ${gaps}`,
        latest ? `• Last discovery: ${latest.status.toLowerCase()} ${new Date(latest.startedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST — ${latest.reposInspected} inspected, ${latest.newRepos} new, ${latest.skillsFound} capabilities found` : "• No discovery run yet",
        `• Approvals awaiting your decision: ${pending}`,
        "Nothing is ever deployed without your approval; every upgrade is reversible.",
      ].join("\n"),
    };
  }

  // kill switch query
  if (/\b(kill switch|emergency)\b/.test(lower)) {
    const rc = await db.riskConfig.findUnique({ where: { id: "default" } });
    return { intent: "KILL_SWITCH_STATUS", text: rc?.killSwitch ? `The kill switch is ENGAGED (${rc.killSwitchReason ?? "no reason recorded"}). All research is halted; only you can lift it from the Risk panel.` : "The kill switch is not engaged. The risk engine is active and enforces all limits deterministically." };
  }

  // default: the CEO answers from records (shared history with the web chat)
  const ceo = await askCeo(t, { channel: "TELEGRAM" });
  return { intent: "CEO_CHAT", text: ceo.text };
}

/** Authenticated approval callback (inline keyboard buttons). */
async function handleApprovalCallback(callbackQueryId: string, data: string, fromId: string): Promise<string> {
  // format: apr:AP-XXXX:DECISION
  const m = data.match(/^apr:(AP-[A-Z0-9]+):(APPROVED|REJECTED|INFO_REQUESTED|DEFERRED)$/);
  if (!m) {
    await tgApi("answerCallbackQuery", { callback_query_id: callbackQueryId, text: "Unrecognised action." }).catch(() => {});
    return "BAD_CALLBACK";
  }
  const [, approvalId, decision] = m;
  const r = await decideOwnerApproval(approvalId, decision as any, `OWNER_TELEGRAM:${fromId}`);
  if (!r.ok) {
    const msg = r.code === "NOT_FOUND" ? "Approval not found." : r.code === "EXPIRED" ? "Expired — a fresh approval request is needed." : "Already decided.";
    await tgApi("answerCallbackQuery", { callback_query_id: callbackQueryId, text: msg }).catch(() => {});
    return `APPROVAL_${r.code}`;
  }
  // route the decision to the affected workflow (skill upgrades deploy here)
  const { decideUpgradeProposal } = await import("@/lib/skills/lifecycle");
  await decideUpgradeProposal(approvalId, decision as any, `OWNER_TELEGRAM:${fromId}`);
  await tgApi("answerCallbackQuery", { callback_query_id: callbackQueryId, text: `Recorded: ${decision}` }).catch(() => {});
  await sendTelegramJson("APPROVAL_RESULT", `Decision recorded — ${decision} on ${approvalId} (${r.approval.title}). ${decision === "APPROVED" ? "Controlled rollout proceeding; rollback version retained." : "No rollout will occur."} Full audit trail in the app.`).catch(() => {});
  return `APPROVAL_${decision}`;
}
