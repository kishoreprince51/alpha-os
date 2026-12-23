/**
 * SKILLS DEVELOPMENT & ENABLEMENT MANAGER — Dr. Nandini (SKILLS_LAB).
 *
 * Continuous-improvement engine for the whole workforce (prompt §5–§7):
 *   daily     → workforce health check (broken evidence, critical-gap alerts)
 *   weekly    → GitHub discovery cycle (delegates to the existing lifecycle)
 *   monthly   → full workforce audit (registry rebuild + snapshot)
 *   quarterly → capability review report
 *   on demand → owner/CEO-requested audit or employee upgrade proposal
 *
 * Every entry point enforces the Skills Manager permission boundary in code
 * (src/lib/skills/permissions.ts) — trading, secrets, risk limits and
 * self-permission changes are structurally impossible, not just forbidden.
 * Duplicate work is prevented with unique dedupe keys (IST day / ISO week /
 * month / quarter); failed runs are recorded honestly and notified.
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sendTelegram } from "@/lib/telegram";
import { assertAllowed, SKILLS_MANAGER_ROLE } from "./permissions";
import { buildRegistry, type RegistryEmployee } from "./registry";
import { ROSTER } from "@/lib/office/roster";
import { runSdDiscovery, sdStatus, type SdDiscoveryResult } from "./sd/discovery";
import { quotaStatus } from "./sd/quota";

export type AuditKind = "DAILY_HEALTH" | "WEEKLY_DISCOVERY" | "MONTHLY_AUDIT" | "QUARTERLY_REVIEW" | "ON_DEMAND";

const MIN_INTERVAL_MINUTES: Record<AuditKind, number> = {
  DAILY_HEALTH: 20 * 60,
  WEEKLY_DISCOVERY: 6 * 24 * 60,
  MONTHLY_AUDIT: 27 * 24 * 60,
  QUARTERLY_REVIEW: 85 * 24 * 60,
  ON_DEMAND: 10 * 60, // on-demand audits dedupe within a 10-minute bucket
};

/* ── IST day/week/month/quarter keys (dedupe) ─────────────────────────────── */

function istParts(d: Date): { date: string; week: string; month: string; quarter: string } {
  const ist = new Date(d.getTime() + 5.5 * 3600_000);
  const y = ist.getUTCFullYear();
  const m = `${ist.getUTCMonth() + 1}`.padStart(2, "0");
  const day = `${ist.getUTCDate()}`.padStart(2, "0");
  const jan1 = Date.UTC(y, 0, 1);
  const weekNo = Math.min(53, Math.ceil(((ist.getTime() - jan1) / 86400_000 + new Date(Date.UTC(y, 0, 1)).getUTCDay() + 1) / 7));
  return {
    date: `${y}-${m}-${day}`,
    week: `${y}-W${`${weekNo}`.padStart(2, "0")}`,
    month: `${y}-${m}`,
    quarter: `${y}-Q${Math.floor(ist.getUTCMonth() / 3) + 1}`,
  };
}

export function dedupeKeyFor(kind: AuditKind, d = new Date()): string {
  const p = istParts(d);
  switch (kind) {
    case "DAILY_HEALTH": return `SKILLS_HEALTH:${p.date}`;
    case "WEEKLY_DISCOVERY": return `SKILLS_DISCOVERY:${p.week}`;
    case "MONTHLY_AUDIT": return `SKILLS_AUDIT:${p.month}`;
    case "QUARTERLY_REVIEW": return `SKILLS_REVIEW:${p.quarter}`;
    case "ON_DEMAND": {
      // bucket to 10 minutes so rapid double-invocations dedupe
      const bucket = Math.floor(d.getTime() / (10 * 60_000)) * 10 * 60_000;
      return `SKILLS_ON_DEMAND:${new Date(bucket).toISOString()}`;
    }
  }
}

/** Next scheduled run per kind (pure — unit-tested). */
export function nextScheduledAudit(now = new Date()): Record<string, string> {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  const hour = Number(process.env.SKILLS_HEALTH_HOUR_IST ?? 7);
  const nextDaily = new Date(ist);
  nextDaily.setUTCHours(hour, 30, 0, 0);
  if (nextDaily.getTime() <= ist.getTime()) nextDaily.setUTCDate(nextDaily.getUTCDate() + 1);
  const nextWeek = new Date(nextDaily);
  nextWeek.setUTCDate(nextWeek.getUTCDate() + ((7 - nextWeek.getUTCDay()) % 7 || 7)); // next Monday
  const nextMonth = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1, hour, 30));
  const q = Math.floor(ist.getUTCMonth() / 3);
  const nextQuarter = new Date(Date.UTC(ist.getUTCFullYear(), q * 3 + 3, 1, hour, 30));
  const toIso = (d: Date) => new Date(d.getTime() - 5.5 * 3600_000).toISOString();
  return {
    DAILY_HEALTH: toIso(nextDaily),
    WEEKLY_DISCOVERY: toIso(nextWeek),
    MONTHLY_AUDIT: toIso(nextMonth),
    QUARTERLY_REVIEW: toIso(nextQuarter),
  };
}

/* ── audit execution ──────────────────────────────────────────────────────── */

export interface AuditResult {
  runId: string;
  kind: AuditKind;
  dedupeKey: string;
  skipped: boolean;
  status: "COMPLETED" | "FAILED" | "SKIPPED";
  summary?: Record<string, number>;
  criticalGaps?: number;
  notified?: boolean;
  error?: string;
}

async function persistRun(
  kind: AuditKind,
  dedupeKey: string,
  patch: Partial<{
    status: string; finishedAt: Date; employees: number; implemented: number; partial: number;
    missing: number; blocked: number; unverified: number; promptOnly: number; criticalGaps: number;
    notified: boolean; error: string; summaryJson: string;
  }>,
): Promise<void> {
  await db.workforceAuditRun.updateMany({ where: { dedupeKey, kind }, data: patch });
}

/** Core workforce audit: rebuild the evidence registry and store a snapshot. */
export async function runWorkforceAudit(kind: AuditKind = "ON_DEMAND", opts: { notify?: boolean } = {}): Promise<AuditResult> {
  assertAllowed("read_skill_registry");
  const dedupeKey = dedupeKeyFor(kind);

  const recent = await db.workforceAuditRun.findUnique({ where: { dedupeKey } });
  if (recent && recent.status === "COMPLETED" && Date.now() - recent.startedAt.getTime() < MIN_INTERVAL_MINUTES[kind] * 60_000) {
    return { runId: recent.id, kind, dedupeKey, skipped: true, status: "SKIPPED", summary: { employees: recent.employees } };
  }

  const run = recent ?? await db.workforceAuditRun.create({ data: { kind, dedupeKey } });

  try {
    const registry = buildRegistry();
    const summary = registry.summary;
    const critical = registry.employees.filter(
      (e: RegistryEmployee) => e.development_priority === "Critical" || (e.development_priority === "High" && e.counts.MISSING > 0),
    );
    const criticalGaps = critical.length;
    const summaryJson = JSON.stringify({
      generated_at: registry.generated_at,
      verified_suites: registry.verified_suites,
      criticalEmployees: critical.slice(0, 12).map((e) => ({ id: e.employee_id, name: e.employee_name, score: e.competency_score, missing: e.counts.MISSING, blocked: e.counts.BLOCKED })),
    }).slice(0, 120_000);

    await persistRun(kind, dedupeKey, {
      status: "COMPLETED",
      finishedAt: new Date(),
      employees: summary.employees,
      implemented: summary.IMPLEMENTED,
      partial: summary.PARTIAL,
      missing: summary.MISSING,
      blocked: summary.BLOCKED,
      unverified: summary.UNVERIFIED,
      promptOnly: summary.PROMPT_ONLY,
      criticalGaps,
      summaryJson,
    });

    let notified = false;
    if (opts.notify !== false && criticalGaps > 0) {
      assertAllowed("notify_ceo_or_owner");
      const lines = critical.slice(0, 8).map((e) => `• ${e.employee_name} (${e.job_title}): score ${e.competency_score}%, missing ${e.counts.MISSING}${e.counts.BLOCKED ? `, blocked ${e.counts.BLOCKED}` : ""}`);
      try {
        const delivery = await sendTelegram("SKILLS", `🧠 Skills workforce audit (${kind}): ${criticalGaps} employee(s) need development.\n${lines.join("\n")}\nFull matrix: docs/EMPLOYEE_COMPETENCY_MATRIX.csv`);
        notified = delivery.status === "SENT"; // honest: NOT_CONFIGURED is not a notification
      } catch {
        notified = false; // Telegram not configured — recorded, never faked
      }
      await persistRun(kind, dedupeKey, { notified });
    }

    await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "WORKFORCE_AUDIT_COMPLETED", "WorkforceAuditRun", run.id,
      `${kind}: ${summary.employees} employees audited, ${criticalGaps} critical gap(s)`, { summary: { ...summary }, dedupeKey });

    return { runId: run.id, kind, dedupeKey, skipped: false, status: "COMPLETED", summary, criticalGaps, notified };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 400);
    await persistRun(kind, dedupeKey, { status: "FAILED", finishedAt: new Date(), error: msg });
    await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "WORKFORCE_AUDIT_FAILED", "WorkforceAuditRun", run.id, `${kind} failed: ${msg}`, {});
    return { runId: run.id, kind, dedupeKey, skipped: false, status: "FAILED", error: msg };
  }
}

/** Weekly discovery — GitHub lifecycle + SkillsDirectory free-tier cycle.
 *  Both providers share the same discipline: budgeted, cached, honest.
 *  SkillsDirectory failures never crash the weekly cycle (logged + recorded). */
export async function runWeeklyDiscovery(): Promise<AuditResult & { discovery?: { reposInspected: number; newRepos: number; skillsFound: number }; skillsDirectory?: SdDiscoveryResult }> {
  assertAllowed("search_public_github");
  const dedupeKey = dedupeKeyFor("WEEKLY_DISCOVERY");
  const recent = await db.workforceAuditRun.findUnique({ where: { dedupeKey } });
  if (recent && recent.status === "COMPLETED" && Date.now() - recent.startedAt.getTime() < MIN_INTERVAL_MINUTES.WEEKLY_DISCOVERY * 60_000) {
    return { runId: recent.id, kind: "WEEKLY_DISCOVERY", dedupeKey, skipped: true, status: "SKIPPED" };
  }
  const run = recent ?? await db.workforceAuditRun.create({ data: { kind: "WEEKLY_DISCOVERY", dedupeKey } });
  try {
    const { runDiscovery } = await import("./lifecycle");
    const result = await runDiscovery("SCHEDULED");

    // SkillsDirectory cycle (shared 80/day ceiling; failures recorded, never fatal)
    let sd: SdDiscoveryResult | undefined;
    try {
      sd = await runSdDiscovery("SD_SCHEDULED");
      await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "SD_DISCOVERY_WEEKLY", "DiscoveryRun", sd.runId,
        `SkillsDirectory weekly cycle: ${sd.status}, stored ${sd.candidatesStored}, gate-rejected ${sd.candidatesRejected}`, { quotaUsed: sd.quota.used });
    } catch (sdErr) {
      await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "SD_DISCOVERY_WEEKLY_FAILED", "DiscoveryRun", null,
        `SkillsDirectory cycle failed (weekly discovery continues): ${String((sdErr as Error)?.message ?? sdErr).slice(0, 300)}`, {});
    }

    await persistRun("WEEKLY_DISCOVERY", dedupeKey, {
      status: "COMPLETED",
      finishedAt: new Date(),
      summaryJson: JSON.stringify({ result: result ?? {}, skillsDirectory: sd ?? null }).slice(0, 60_000),
    });
    await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "SKILLS_DISCOVERY_COMPLETED", "WorkforceAuditRun", run.id, "weekly discovery cycle", { result: result ?? {} });
    return { runId: run.id, kind: "WEEKLY_DISCOVERY", dedupeKey, skipped: false, status: "COMPLETED", discovery: result as any, skillsDirectory: sd };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 400);
    await persistRun("WEEKLY_DISCOVERY", dedupeKey, { status: "FAILED", finishedAt: new Date(), error: msg });
    return { runId: run.id, kind: "WEEKLY_DISCOVERY", dedupeKey, skipped: false, status: "FAILED", error: msg };
  }
}

/* ── license policy (prompt §6 step 7 / §12) ─────────────────────────────── */

const LICENSE_ALLOW = new Set(["MIT", "Apache-2.0", "BSD-3-Clause", "BSD-2-Clause", "ISC", "BSL-1.0", "Unlicense"]);
const LICENSE_REVIEW = new Set(["MPL-2.0", "Apache-2.0 WITH Commons Clause", "CC-BY-4.0", "EUPL-1.2"]);
const LICENSE_DENY = new Set(["GPL-2.0", "GPL-3.0", "AGPL-3.0", "AGPL-3.0-only", "AGPL-3.0-or-later", "SSPL-1.0", "LGPL-2.1", "LGPL-3.0"]);

export type LicenseVerdict = "ALLOWED" | "REVIEW" | "DENIED" | "UNKNOWN";

/** Verdict for an SPDX id found on a candidate repository. Copyleft licences
 *  are denied for integration (reference/reading is fine); anything unknown
 *  must be resolved by the evaluation agent before a proposal. */
export function licenseVerdict(spdx: string | null | undefined): LicenseVerdict {
  if (!spdx || !spdx.trim()) return "UNKNOWN";
  const id = spdx.trim();
  if (LICENSE_DENY.has(id)) return "DENIED";
  if (LICENSE_ALLOW.has(id)) return "ALLOWED";
  if (LICENSE_REVIEW.has(id)) return "REVIEW";
  return "UNKNOWN";
}

/* ── employee upgrade proposals (deduplicated, evidence-gated) ───────────── */

export interface EmployeeUpgradeProposal {
  gapId: string;
  employeeId: string;
  employeeName: string;
  capability: string;
  recommendedResource: string | null;
  duplicate: boolean;
  proposalId: string | null;
}

/** Record a missing capability for one employee and (when a matching skill
 *  record exists) open a draft upgrade proposal. Duplicate gaps are detected,
 *  never re-created (prompt §7). */
export async function proposeEmployeeUpgrade(employeeId: string, capability: string, opts: { recommendedResource?: string; severity?: "LOW" | "MEDIUM" | "HIGH"; justification?: string } = {}): Promise<EmployeeUpgradeProposal> {
  assertAllowed("create_draft_upgrade_proposal");
  const employee = ROSTER.find((a) => a.role.toLowerCase() === employeeId.toLowerCase());
  if (!employee) throw new Error(`UNKNOWN_EMPLOYEE: ${employeeId}`);

  const existing = await db.skillGap.findFirst({
    where: { agentRole: employee.role, capability, status: { in: ["OPEN", "TRAINING"] } },
  });
  if (existing) {
    return {
      gapId: existing.id, employeeId: employee.role.toLowerCase(), employeeName: employee.name,
      capability, recommendedResource: existing.evidence, duplicate: true, proposalId: null,
    };
  }

  const gap = await db.skillGap.create({
    data: {
      deptKey: employee.dept ?? "EXEC",
      agentRole: employee.role,
      capability,
      severity: opts.severity ?? "MEDIUM",
      status: "OPEN",
      evidence: (opts.recommendedResource ?? opts.justification ?? "identified by workforce audit").slice(0, 500),
    },
  });

  // A draft proposal is only possible when a SkillRecord for this capability
  // already passed evaluation — otherwise there is nothing to deploy yet.
  let proposalId: string | null = null;
  const slug = capability.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  const skill = await db.skillRecord.findUnique({ where: { slug } }).catch(() => null);
  if (skill) {
    const proposal = await db.upgradeProposal.create({
      data: { skillId: skill.id, stage: "DISCOVERED", ceoBriefJson: JSON.stringify({ employee: employee.name, role: employee.role, capability, recommended: opts.recommendedResource ?? null }) },
    });
    proposalId = proposal.id;
  }

  await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "EMPLOYEE_SKILL_GAP_RECORDED", "SkillGap", gap.id,
    `${employee.name} (${employee.role}) lacks ${capability}`, { recommended: opts.recommendedResource ?? null, proposalId });

  return {
    gapId: gap.id, employeeId: employee.role.toLowerCase(), employeeName: employee.name,
    capability, recommendedResource: opts.recommendedResource ?? null, duplicate: false, proposalId,
  };
}

/* ── dashboard (prompt §13) ──────────────────────────────────────────────── */

export async function managerDashboard() {
  assertAllowed("read_skill_registry");
  const [runs, openGaps, proposals, discovery] = await Promise.all([
    db.workforceAuditRun.findMany({ orderBy: { startedAt: "desc" }, take: 12 }),
    db.skillGap.findMany({ where: { status: { in: ["OPEN", "TRAINING"] } }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.upgradeProposal.findMany({ orderBy: { id: "desc" }, take: 50 }),
    db.discoveryRun.findFirst({ where: { status: "COMPLETED" }, orderBy: { startedAt: "desc" } }),
  ]);
  const count = (stage: string) => proposals.filter((p) => p.stage === stage).length;
  return {
    manager: { role: SKILLS_MANAGER_ROLE, name: "Dr. Nandini", department: "Skills Intelligence and Agent Development" },
    latestRuns: runs.map((r) => ({
      id: r.id, kind: r.kind, status: r.status, startedAt: r.startedAt, finishedAt: r.finishedAt,
      employees: r.employees, criticalGaps: r.criticalGaps, notified: r.notified, error: r.error,
    })),
    gaps: { open: openGaps.length, items: openGaps.slice(0, 20).map((g) => ({ id: g.id, dept: g.deptKey, role: g.agentRole, capability: g.capability, severity: g.severity, status: g.status })) },
    proposals: {
      pendingApproval: count("OWNER_APPROVAL"),
      approved: proposals.filter((p) => p.decision === "APPROVED").length,
      rejected: proposals.filter((p) => p.decision === "REJECTED").length,
      deployed: count("DEPLOYED"),
      rolledBack: count("ROLLED_BACK"),
    },
    discovery: discovery ? { startedAt: discovery.startedAt, reposInspected: discovery.reposInspected, newRepos: discovery.newRepos, skillsFound: discovery.skillsFound } : null,
    skillsDirectory: await sdStatus(),
    nextAudit: nextScheduledAudit(),
    permissionBoundary: {
      trading: "NONE — enforced in code (src/lib/skills/permissions.ts)",
      secrets: "NONE — no broker credentials, no user credentials",
      riskLimits: "READ_ONLY — the manager cannot modify risk configuration",
    },
  };
}

/* ── continuous scheduler (prompt §7) ────────────────────────────────────── */

const G = globalThis as unknown as { __skillsScheduler?: { stop: () => void } };

/** Start the in-process workforce scheduler. Idempotent per process. */
export function startWorkforceScheduler(): { stop: () => void } {
  if (G.__skillsScheduler) return G.__skillsScheduler;
  const TICK = 15 * 60_000; // every 15 min: cheap checks against dedupe keys
  let stopped = false;
  let consecutiveFailures = 0;

  const tick = async () => {
    if (stopped) return;
    try {
      const now = new Date();
      const daily = dedupeKeyFor("DAILY_HEALTH", now);
      const dailyHour = Number(process.env.SKILLS_HEALTH_HOUR_IST ?? 7);
      const istHour = new Date(now.getTime() + 5.5 * 3600_000).getUTCHours();
      const dailyDone = await db.workforceAuditRun.findUnique({ where: { dedupeKey: daily } });
      if (istHour >= dailyHour && (!dailyDone || dailyDone.status === "FAILED")) {
        const res = await runWorkforceAudit("DAILY_HEALTH");
        if (res.status === "FAILED") throw new Error(res.error ?? "daily health failed");
      }
      const weekly = dedupeKeyFor("WEEKLY_DISCOVERY", now);
      const weeklyDone = await db.workforceAuditRun.findUnique({ where: { dedupeKey: weekly } });
      const istDay = new Date(now.getTime() + 5.5 * 3600_000).getUTCDay(); // 1 = Monday
      if (istDay === 1 && istHour >= dailyHour && (!weeklyDone || weeklyDone.status === "FAILED")) {
        const res = await runWeeklyDiscovery();
        if (res.status === "FAILED") throw new Error(res.error ?? "weekly discovery failed");
      }
      // monthly report refresh (first tick after the 1st of the month)
      const istDate = new Date(now.getTime() + 5.5 * 3600_000).getUTCDate();
      const monthKey = `SKILLS_MONTHLY_REPORTS:${istParts(now).month}`;
      const reportDone = await db.workforceAuditRun.findUnique({ where: { dedupeKey: monthKey } });
      if (istDate <= 3 && istHour >= dailyHour && (!reportDone || reportDone.status === "FAILED")) {
        const row = reportDone ?? await db.workforceAuditRun.create({ data: { kind: "MONTHLY_REPORTS", dedupeKey: monthKey } });
        try {
          const { generateAllSdReports } = await import("./sd/reports");
          const files = await generateAllSdReports();
          await db.workforceAuditRun.update({ where: { id: row.id }, data: { status: "COMPLETED", finishedAt: new Date(), summaryJson: JSON.stringify({ files: files.files }).slice(0, 8000) } });
          await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "SD_MONTHLY_REPORTS", "WorkforceAuditRun", row.id, `monthly skill reports regenerated (${files.files.length} files)`, { files: files.files });
        } catch (repErr) {
          await db.workforceAuditRun.update({ where: { id: row.id }, data: { status: "FAILED", finishedAt: new Date(), error: String((repErr as Error)?.message ?? repErr).slice(0, 300) } });
          throw repErr;
        }
      }
      consecutiveFailures = 0;
    } catch (e) {
      consecutiveFailures += 1;
      const msg = String((e as Error)?.message ?? e).slice(0, 300);
      console.error("[skills-scheduler] tick failed:", msg);
      await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "SKILLS_SCHEDULER_TICK_FAILED", "WorkforceAuditRun", null, msg, { consecutiveFailures }).catch(() => {});
      if (consecutiveFailures <= 2) {
        try {
          await sendTelegram("SKILLS", `⚠️ Skills scheduler failed (${consecutiveFailures}): ${msg}`);
        } catch { /* Telegram not configured */ }
      }
    }
  };

  const timer = setInterval(() => { void tick(); }, TICK);
  timer.unref?.();
  // first due-check shortly after boot (doesn't block startup)
  setTimeout(() => { void tick(); }, 45_000).unref?.();

  G.__skillsScheduler = {
    stop: () => { stopped = true; clearInterval(timer); },
  };
  return G.__skillsScheduler;
}

export function stopWorkforceScheduler(): void {
  G.__skillsScheduler?.stop();
  G.__skillsScheduler = undefined;
}
