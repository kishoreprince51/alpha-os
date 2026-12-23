/**
 * SKILLS LAB REPORT GENERATOR — produces the required DB-driven reports
 * (addendum §10). Research reports (skillsdirectory_research_report.md,
 * github_marketplace_research_report.md) are maintained as researched
 * documents; everything that must reflect live system state is generated
 * here from real rows only — no invented numbers, ever.
 *
 * Generated on demand (owner/CEO) and refreshed by the monthly audit.
 */
import { db } from "@/lib/db";
import { buildRegistry } from "../registry";
import { DEPT_REQUIRED_SKILLS, CATEGORY_BY_KEY } from "../taxonomy";
import { DEPARTMENTS } from "@/lib/office/roster";
import { quotaStatus, quotaHistory, SD_DOCUMENTED_DAILY_LIMIT, SD_INTERNAL_CEILING, SD_RESERVED_UNUSED, SD_PURPOSE_BUDGETS } from "./quota";
import { cacheStats, clearExpiredCache, clientStatus } from "./client";
import { writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const DOCS_DIR = path.resolve(process.cwd(), "docs");

function j<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

function write(report: string, content: string): string {
  const p = path.join(DOCS_DIR, report);
  writeFileSync(p, content, "utf8");
  return p;
}

function deptLabel(key: string): string {
  return DEPARTMENTS[key as keyof typeof DEPARTMENTS]?.label ?? key;
}

/* ── 3. employee_skill_gap_matrix.md ─────────────────────────────────────── */

export async function generateGapMatrixReport(): Promise<string> {
  const registry = buildRegistry();
  const gaps = await db.skillGap.findMany({ orderBy: [{ status: "asc" }, { severity: "desc" }, { createdAt: "desc" }] });
  const open = gaps.filter((g) => g.status === "OPEN" || g.status === "TRAINING");

  const lines: string[] = [];
  lines.push(`# Employee Skill Gap Matrix`);
  lines.push("");
  lines.push(`_Generated ${new Date().toISOString()} by the Skills Development & Enablement Manager (Dr. Nandini) from the evidence-based workforce registry and the SkillGap ledger. Every status below is backed by verifiable evidence paths — statuses are never asserted from prompts alone._`);
  lines.push("");
  lines.push(`## Summary`);
  lines.push("");
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---:|`);
  lines.push(`| Employees audited | ${registry.summary.employees} |`);
  lines.push(`| Departments | ${registry.summary.departments} |`);
  lines.push(`| IMPLEMENTED skills (verified suites) | ${registry.summary.IMPLEMENTED} |`);
  lines.push(`| PARTIAL | ${registry.summary.PARTIAL} |`);
  lines.push(`| MISSING | ${registry.summary.MISSING} |`);
  lines.push(`| BLOCKED | ${registry.summary.BLOCKED} |`);
  lines.push(`| UNVERIFIED | ${registry.summary.UNVERIFIED} |`);
  lines.push(`| PROMPT_ONLY | ${registry.summary.PROMPT_ONLY} |`);
  lines.push(`| Open gaps (ledger) | ${open.length} |`);
  lines.push("");
  lines.push(`## Per-employee competency matrix`);
  lines.push("");
  lines.push(`| Employee | Dept | Title | Score | Impl | Partial | Missing | Blocked | Unverified | Prompt-only | Priority |`);
  lines.push(`|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|`);
  for (const e of registry.employees) {
    const c = e.counts;
    lines.push(`| ${e.employee_name} | ${deptLabel(e.department_key)} | ${e.job_title} | ${e.competency_score} | ${c.IMPLEMENTED} | ${c.PARTIAL} | ${c.MISSING} | ${c.BLOCKED} | ${c.UNVERIFIED} | ${c.PROMPT_ONLY} | ${e.development_priority} |`);
  }
  lines.push("");
  if (open.length) {
    lines.push(`## Open gap ledger`);
    lines.push("");
    lines.push(`| Gap | Department | Employee/role | Capability | Severity | Status | Evidence/next step |`);
    lines.push(`|---|---|---|---|---|---|---|`);
    for (const g of open) {
      lines.push(`| ${g.id} | ${deptLabel(g.deptKey)} | ${g.agentRole ?? "—"} | ${g.capability} | ${g.severity} | ${g.status} | ${g.evidence.slice(0, 120)} |`);
    }
    lines.push("");
  }
  lines.push(`## Department capability coverage (required vs discovered)`);
  lines.push("");
  lines.push(`| Department | Required capability | Discovered candidates | Integrated | Gap |`);
  lines.push(`|---|---|---:|---:|---|`);
  for (const [deptKey, catKeys] of Object.entries(DEPT_REQUIRED_SKILLS)) {
    for (const catKey of catKeys) {
      const cat = CATEGORY_BY_KEY[catKey];
      const discovered = await db.skillRecord.count({ where: { category: catKey, status: { in: ["PENDING_EVALUATION", "TESTED_PENDING_APPROVAL"] } } });
      const integrated = await db.skillRecord.count({ where: { category: catKey, status: "INTEGRATED" } });
      lines.push(`| ${deptLabel(deptKey)} | ${catKey} (${cat?.label ?? ""}) | ${discovered} | ${integrated} | ${integrated === 0 ? (discovered > 0 ? "candidates awaiting evaluation" : "OPEN — no candidate yet") : "covered" } |`);
    }
  }
  lines.push("");
  return write("employee_skill_gap_matrix.md", lines.join("\n"));
}

/* ── 4. recommended_skills_by_employee.md ────────────────────────────────── */

export async function generateRecommendationsReport(): Promise<string> {
  const registry = buildRegistry();
  const lines: string[] = [];
  lines.push(`# Recommended Skills by Employee`);
  lines.push("");
  lines.push(`_Generated ${new Date().toISOString()}. Recommendations come from two real sources: (a) the employee's verified capability gaps in the workforce registry, and (b) candidate skills recorded by discovery cycles (GitHub + SkillsDirectory). Every recommendation is a RESEARCH SUGGESTION — nothing is installed or assigned until the evaluation gate, controlled testing and an explicit Owner approval (prompt §8) are complete._`);
  lines.push("");
  for (const e of registry.employees) {
    const dept = e.department_key;
    const required = DEPT_REQUIRED_SKILLS[dept] ?? [];
    const weak = e.skills.filter((s) => ["MISSING", "BLOCKED", "OUTDATED", "PARTIAL", "PROMPT_ONLY", "UNVERIFIED"].includes(s.status));
    if (weak.length === 0 && required.length === 0) continue;
    const recs: Array<{ name: string; category: string; status: string; gate: string | null; url: string | null }> = [];
    for (const catKey of required) {
      const candidates = await db.skillRecord.findMany({
        where: { category: catKey, status: { in: ["PENDING_EVALUATION", "TESTED_PENDING_APPROVAL"] } },
        orderBy: { discoveredAt: "desc" }, take: 3,
      });
      for (const c of candidates) recs.push({ name: c.name, category: catKey, status: c.status, gate: c.gateStatus, url: c.sourceUrl });
    }
    if (weak.length === 0 && recs.length === 0) continue;
    lines.push(`## ${e.employee_name} — ${e.job_title} (${deptLabel(dept)}, ${e.employee_id})`);
    lines.push("");
    lines.push(`- Competency score: **${e.competency_score}/100** (priority: ${e.development_priority}); manager: ${e.manager ?? "—"}`);
    if (weak.length) {
      lines.push(`- Verified weak/missing capabilities: ${weak.map((w) => `${w.name} [${w.status}]`).join("; ")}`);
    }
    if (recs.length) {
      lines.push(`- Candidate skills discovered for this role (research only, awaiting evaluation):`);
      for (const r of recs) {
        lines.push(`  - ${r.name} — category ${r.category}, status ${r.status}, security gate ${r.gate ?? "ungraded"}${r.url ? `, source ${r.url}` : ""}`);
      }
    } else {
      lines.push(`- No matching candidate skill discovered yet — the next discovery cycle will prioritise ${required.join(", ")}.`);
    }
    lines.push("");
  }
  if (lines.length <= 5) {
    lines.push(`_No employee currently has a weak capability without at least one discovered candidate — nothing to recommend this cycle._`);
    lines.push("");
  }
  return write("recommended_skills_by_employee.md", lines.join("\n"));
}

/* ── 5. skill_security_review.md ─────────────────────────────────────────── */

export async function generateSecurityReviewReport(): Promise<string> {
  const [records, evaluations] = await Promise.all([
    db.skillRecord.findMany({ orderBy: { discoveredAt: "desc" }, take: 300 }),
    db.skillEvaluation.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
  ]);
  const evalBySkill = new Map(evaluations.map((e) => [e.skillId, e]));
  const gateCounts = new Map<string, number>();
  for (const r of records) {
    const k = r.gateStatus ?? (r.sourceProvider === "GITHUB" ? "GITHUB_REVIEW_PIPELINE" : "UNGRADED");
    gateCounts.set(k, (gateCounts.get(k) ?? 0) + 1);
  }
  const lines: string[] = [];
  lines.push(`# Skill Security Review`);
  lines.push("");
  lines.push(`_Generated ${new Date().toISOString()}. Documents the security posture of every candidate skill in the registry. Policy (addendum §7): grade A → eligible for review; B → manual review required; C → rejected by default (owner exception required); D/F → rejected; missing grade → unverified, independent static inspection required. A security grade is an INPUT to the decision, never a guarantee. No skill is activated, executed or installed without Owner approval._`);
  lines.push("");
  lines.push(`## Gate distribution`);
  lines.push("");
  lines.push(`| Gate / pipeline | Count |`);
  lines.push(`|---|---:|`);
  for (const [k, v] of [...gateCounts.entries()].sort()) lines.push(`| ${k} | ${v} |`);
  lines.push("");
  lines.push(`## Candidate-by-candidate review`);
  lines.push("");
  lines.push(`| Skill | Provider | Grade | Gate | Status | Licence | Source | Evaluation verdict |`);
  lines.push(`|---|---|---|---|---|---|---|---|`);
  for (const r of records.slice(0, 120)) {
    const ev = evalBySkill.get(r.id);
    lines.push(`| ${r.name} | ${r.sourceProvider} | ${r.securityGrade ?? "—"} | ${r.gateStatus ?? "—"} | ${r.status} | ${r.licence ?? "unverified"} | ${r.sourceUrl ?? "—"} | ${ev ? `${ev.verdict} (${ev.total}/100)` : "not evaluated yet"} |`);
  }
  lines.push("");
  lines.push(`## Rejected candidates and reasons`);
  lines.push("");
  const rejected = records.filter((r) => r.status === "REJECTED");
  if (rejected.length === 0) lines.push(`_None recorded yet._`);
  for (const r of rejected) {
    lines.push(`- **${r.name}** (${r.slug}) — ${r.rejectReason ?? "no reason recorded"}`);
  }
  lines.push("");
  lines.push(`## Standing rules (enforced in code)`);
  lines.push("");
  lines.push(`- The Skills Manager has no trading, broker-secret, risk-limit or authentication powers (\`src/lib/skills/permissions.ts\`, fail closed).`);
  lines.push(`- Untrusted skill code is never executed to inspect it; inspection is static, in isolated review.`);
  lines.push(`- SkillsDirectory paid endpoints (semantic search, /api/v1/scan, MCP) are structurally blocked (\`SD_PRO_BLOCKED_PATHS\`).`);
  lines.push(`- Deployment requires the full lifecycle: evaluation ≥75/100 → controlled training/testing → Manager review → CEO recommendation → Owner approval → versioned deploy with rollback anchor.`);
  lines.push("");
  return write("skill_security_review.md", lines.join("\n"));
}

/* ── 6. api_usage_and_quota_report.md ────────────────────────────────────── */

export async function generateQuotaReport(): Promise<string> {
  const [today, history, cache] = await Promise.all([
    quotaStatus(),
    quotaHistory(14),
    cacheStats(),
  ]);
  await clearExpiredCache().catch(() => undefined);
  const lines: string[] = [];
  lines.push(`# SkillsDirectory API Usage & Quota Report`);
  lines.push("");
  lines.push(`_Generated ${new Date().toISOString()}. This report reflects the shared, system-wide quota ledger (\`SdQuotaDay\`) — every SkillsDirectory request made by any Project Alpha employee is counted here, including searches, detail lookups, pagination, usage-stat calls and retries._`);
  lines.push("");
  lines.push(`## Configuration`);
  lines.push("");
  lines.push(`| Setting | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| API plan | Free ($0) — Pro/Enterprise upgrade NOT permitted without owner approval |`);
  lines.push(`| Documented daily allowance | ${SD_DOCUMENTED_DAILY_LIMIT} requests (reset midnight UTC) |`);
  lines.push(`| Project Alpha internal ceiling | **${SD_INTERNAL_CEILING} requests/day, system-wide** |`);
  lines.push(`| Reserved unused capacity | ${SD_RESERVED_UNUSED} requests/day |`);
  lines.push(`| API key configured | ${clientStatus().hasKey ? "yes (masked: " + clientStatus().keyMasked + ")" : "no — authenticated /api/v1 unavailable; public /api/registry fallback in use"} |`);
  lines.push(`| Active mode | ${clientStatus().mode} |`);
  lines.push(`| Paid endpoints | structurally blocked: ${clientStatus().proBlockedPaths.join(", ")} |`);
  lines.push("");
  lines.push(`## Today (${today.date}, UTC)`);
  lines.push("");
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---:|`);
  lines.push(`| Requests consumed (shared) | ${today.used} |`);
  lines.push(`| Remaining under internal ceiling | ${today.remainingToCeiling} |`);
  lines.push(`| Cache hits (zero-quota responses) | ${today.cacheHits} |`);
  lines.push(`| Failed requests | ${today.errors} |`);
  lines.push(`| HTTP 429 events | ${today.rate429s} |`);
  lines.push(`| Paused | ${today.pausedUntil ? `YES until ${today.pausedUntil.toISOString()}` : "no"} |`);
  lines.push(`| Next documented reset | ${today.resetAt} |`);
  lines.push("");
  lines.push(`### Purpose allocation (planning budget vs actual)`);
  lines.push("");
  lines.push(`| Purpose | Planning budget | Used today |`);
  lines.push(`|---|---:|---:|`);
  for (const [k, v] of Object.entries(SD_PURPOSE_BUDGETS)) lines.push(`| ${k} | ${v} | ${today.byPurpose[k] ?? 0} |`);
  lines.push("");
  lines.push(`### Endpoint usage today`);
  lines.push("");
  const eps = Object.entries(today.byEndpoint);
  if (eps.length === 0) lines.push(`_No endpoint calls recorded today._`);
  lines.push(`| Endpoint | Calls |`);
  lines.push(`|---|---:|`);
  for (const [k, v] of eps) lines.push(`| ${k} | ${v} |`);
  lines.push("");
  lines.push(`### Requesting employees today`);
  lines.push("");
  const emps = Object.entries(today.byEmployee);
  if (emps.length === 0) lines.push(`_No requests by any employee today._`);
  lines.push(`| Employee | Requests |`);
  lines.push(`|---|---:|`);
  for (const [k, v] of emps) lines.push(`| ${k} | ${v} |`);
  lines.push("");
  if (Object.keys(today.lastHeaders).length) {
    lines.push(`### Last observed rate-limit headers`);
    lines.push("");
    for (const [k, v] of Object.entries(today.lastHeaders)) lines.push(`- \`${k}: ${v}\``);
    lines.push("");
  }
  lines.push(`## Last 14 days (per-UTC-day ledger)`);
  lines.push("");
  lines.push(`| Date (UTC) | Used | Cache hits | Errors | 429s | Ceiling |`);
  lines.push(`|---|---:|---:|---:|---:|---:|`);
  for (const h of history) lines.push(`| ${h.date} | ${h.used} | ${h.cacheHits} | ${h.errors} | ${h.rate429s} | ${h.ceiling} |`);
  lines.push("");
  lines.push(`## Response cache`);
  lines.push("");
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---:|`);
  lines.push(`| Cached response entries | ${cache.entries} |`);
  lines.push(`| Lifetime cache hits | ${cache.hits} |`);
  lines.push("");
  lines.push(`_Cache TTLs: search 6h, detail 24h, categories 24h, registry 6h, stats 1min. An identical GET answered from cache consumes zero API quota._`);
  lines.push("");
  return write("api_usage_and_quota_report.md", lines.join("\n"));
}

/* ── 7. monthly_employee_skill_development_report.md ─────────────────────── */

export async function generateMonthlyReport(): Promise<string> {
  const registry = buildRegistry();
  const [runs, gapsOpen, gapsClosed, proposals, assignments, sdRuns, quota] = await Promise.all([
    db.workforceAuditRun.findMany({ orderBy: { startedAt: "desc" }, take: 12 }),
    db.skillGap.count({ where: { status: { in: ["OPEN", "TRAINING"] } } }),
    db.skillGap.count({ where: { status: "CLOSED" } }),
    db.upgradeProposal.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    db.skillAssignment.findMany({ take: 200 }),
    db.discoveryRun.findMany({ orderBy: { startedAt: "desc" }, take: 10 }),
    quotaStatus(),
  ]);
  const period = new Date().toISOString().slice(0, 7);
  const approved = proposals.filter((p) => p.decision === "APPROVED").length;
  const deployed = proposals.filter((p) => p.stage === "DEPLOYED").length;
  const rolledBack = proposals.filter((p) => p.stage === "ROLLED_BACK").length;
  const active = assignments.filter((a) => a.status === "ACTIVE").length;
  const lines: string[] = [];
  lines.push(`# Monthly Employee Skill Development Report — ${period}`);
  lines.push("");
  lines.push(`_Generated ${new Date().toISOString()} by the Skills Development & Enablement Manager. Sources: workforce registry, WorkforceAuditRun history, SkillGap ledger, upgrade-proposal lifecycle, discovery runs and the shared SkillsDirectory quota ledger. Only verifiable facts are reported._`);
  lines.push("");
  lines.push(`## Workforce coverage snapshot`);
  lines.push("");
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---:|`);
  lines.push(`| Employees | ${registry.summary.employees} |`);
  lines.push(`| Departments | ${registry.summary.departments} |`);
  lines.push(`| IMPLEMENTED / PARTIAL / MISSING | ${registry.summary.IMPLEMENTED} / ${registry.summary.PARTIAL} / ${registry.summary.MISSING} |`);
  lines.push(`| BLOCKED / UNVERIFIED / PROMPT_ONLY | ${registry.summary.BLOCKED} / ${registry.summary.UNVERIFIED} / ${registry.summary.PROMPT_ONLY} |`);
  lines.push(`| Open skill gaps | ${gapsOpen} |`);
  lines.push(`| Gaps closed (all time) | ${gapsClosed} |`);
  lines.push(`| Active skill assignments | ${active} |`);
  lines.push("");
  lines.push(`## Discovery activity (recent runs)`);
  lines.push("");
  lines.push(`| Started | Mode | Status | Inspected | New | Capabilities found |`);
  lines.push(`|---|---|---|---:|---:|---:|`);
  for (const r of sdRuns) {
    lines.push(`| ${r.startedAt.toISOString().slice(0, 16)} | ${r.mode} | ${r.status} | ${r.reposInspected} | ${r.newRepos} | ${r.skillsFound} |`);
  }
  if (sdRuns.length === 0) lines.push(`_No discovery runs recorded yet._`);
  lines.push("");
  lines.push(`## Upgrade pipeline`);
  lines.push("");
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---:|`);
  lines.push(`| Owner approvals granted | ${approved} |`);
  lines.push(`| Proposals deployed | ${deployed} |`);
  lines.push(`| Rollbacks executed | ${rolledBack} |`);
  lines.push(`| Pending owner decisions | ${proposals.filter((p) => !p.decidedAt && p.stage === "OWNER_APPROVAL").length} |`);
  lines.push("");
  lines.push(`## Recent workforce audits`);
  lines.push("");
  lines.push(`| Started | Kind | Status | Employees | Critical gaps | Notified |`);
  lines.push(`|---|---|---|---:|---:|---|`);
  for (const r of runs.slice(0, 8)) {
    lines.push(`| ${r.startedAt.toISOString().slice(0, 16)} | ${r.kind} | ${r.status} | ${r.employees} | ${r.criticalGaps} | ${r.notified ? "yes" : "no"} |`);
  }
  if (runs.length === 0) lines.push(`_No workforce audits recorded yet._`);
  lines.push("");
  lines.push(`## SkillsDirectory budget consumption`);
  lines.push("");
  lines.push(`Today (${quota.date} UTC): ${quota.used}/${quota.ceiling} used, ${quota.cacheHits} cache hits, ${quota.errors} errors, ${quota.rate429s} rate-limit events. Reserved capacity kept unused: ${SD_RESERVED_UNUSED}. Detail: \`api_usage_and_quota_report.md\`.`);
  lines.push("");
  lines.push(`## Priorities for next month`);
  lines.push("");
  const critical = registry.employees.filter((e) => e.development_priority === "Critical").slice(0, 8);
  if (critical.length) {
    for (const e of critical) lines.push(`- ${e.employee_name} (${e.job_title}): score ${e.competency_score}, missing ${e.counts.MISSING}, blocked ${e.counts.BLOCKED}`);
  } else {
    lines.push(`- No Critical-priority employees this period; next cycle continues weekly discovery within the 80/day shared ceiling.`);
  }
  lines.push("");
  return write("monthly_employee_skill_development_report.md", lines.join("\n"));
}

/** Generate all DB-driven reports (used on demand + by the monthly audit). */
export async function generateAllSdReports(): Promise<{ files: string[] }> {
  const files = [
    await generateGapMatrixReport(),
    await generateRecommendationsReport(),
    await generateSecurityReviewReport(),
    await generateQuotaReport(),
    await generateMonthlyReport(),
  ];
  return { files };
}

/** True when the two researched reports exist (honest status for dashboards). */
export function researchReportsPresent(): { file: string; exists: boolean }[] {
  return ["skillsdirectory_research_report.md", "github_marketplace_research_report.md"].map((f) => ({ file: f, exists: existsSync(path.join(DOCS_DIR, f)) }));
}
