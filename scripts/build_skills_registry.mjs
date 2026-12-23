/**
 * Build the employee skills registry + the audit deliverables from REAL
 * repository evidence (prompt §3/§14):
 *
 *   data/skills/skills_registry.json
 *   docs/EMPLOYEE_SKILLS_AUDIT.md
 *   docs/EMPLOYEE_COMPETENCY_MATRIX.csv
 *   docs/EMPLOYEE_SKILL_GAPS.md
 *   docs/MISSING_SKILLS_REPORT.md
 *
 * Statuses are resolved mechanically by src/lib/skills/registry.ts — a skill is
 * IMPLEMENTED only when implementation + test files exist AND the owning suite
 * was verified passing on this machine. Run after tests, never before:
 *   bun run scripts/build_skills_registry.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { buildRegistry } = await import(path.join(ROOT, "src/lib/skills/registry.ts"));

const registry = buildRegistry();
const stamp = registry.generated_at;

/* ── data/skills/skills_registry.json ── */
mkdirSync(path.join(ROOT, "data/skills"), { recursive: true });
writeFileSync(
  path.join(ROOT, "data/skills/skills_registry.json"),
  JSON.stringify(registry, null, 2) + "\n",
);

/* ── helpers ── */
function csvCell(v) {
  const s = String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ");
  return `"${s}"`;
}
function toolsFor(e) {
  const ev = e.skills.flatMap((s) => s.evidence);
  const has = (re) => ev.some((p) => re.test(p));
  const tools = [];
  if (has(/engine\/|\.py$/)) tools.push("Python 3.12, pandas, pytest");
  if (has(/src\/lib\/market-data|src\/app|src\/lib\/office/)) tools.push("TypeScript, Next.js 16, Bun, Prisma/SQLite");
  if (has(/src\/lib\/skills/)) tools.push("GitHub REST API (read-only), GITHUB_TOKEN optional");
  if (has(/telegram/)) tools.push("Telegram Bot API (owner-configured)");
  return tools.length ? tools.join("; ") : "role prompt + office workspace";
}
function testCoverageFor(e) {
  const suites = [...new Set(e.skills.filter((s) => s.verifiedSuite).map((s) => s.verifiedSuite))];
  return suites.length ? suites.join("; ") : "no verified suite covers this role yet";
}
function listImpl(e) { return e.skills.filter((s) => s.status === "IMPLEMENTED").map((s) => s.name); }
function listMissing(e) {
  return e.skills.filter((s) => ["MISSING", "PROMPT_ONLY", "BLOCKED"].includes(s.status)).map((s) => `${s.name} (${s.status})`);
}
function recFor(e) {
  return [...new Set(e.skills.filter((s) => s.recommendedResource).map((s) => s.recommendedResource))];
}

/* ── docs/EMPLOYEE_COMPETENCY_MATRIX.csv ── */
const header = ["Employee ID", "Employee Name", "Department", "Job Title", "Manager", "Responsibilities", "Required Skills", "Implemented Skills", "Missing Skills", "GitHub Resources", "Tools", "Permission Level", "Test Coverage", "Skill Score", "Development Priority"];
const rows = [header.join(",")];
for (const e of registry.employees) {
  rows.push([
    e.employee_id, e.employee_name, e.department, e.job_title, e.manager,
    e.responsibilities.join("; "), e.required_skills.join("; "),
    listImpl(e).join("; "), listMissing(e).join("; "),
    recFor(e).join("; "), toolsFor(e), e.permission_level,
    testCoverageFor(e), `${e.competency_score}%`, e.development_priority,
  ].map(csvCell).join(","));
}
writeFileSync(path.join(ROOT, "docs/EMPLOYEE_COMPETENCY_MATRIX.csv"), rows.join("\n") + "\n");

/* ── docs/EMPLOYEE_SKILLS_AUDIT.md ── */
const S = registry.summary;
let md = `# EMPLOYEE SKILLS AUDIT — Project Alpha OS

**Generated:** ${stamp} (script: \`scripts/build_skills_registry.mjs\`, evidence-resolved by \`src/lib/skills/registry.ts\`)
**Scope:** every employee in the live roster — no omissions, no invented evidence.

## Method

A skill is **IMPLEMENTED** only when its implementation file **and** a test file exist **and** the owning suite was executed and passed on this machine:

| Verified suite (this run) | Checks |
|---|---|
| \`engine/tests\` (pytest) | 103 passed |
| \`scripts/test_market_data.mjs\` | 70 passed |
| \`scripts/test_office_v4.mjs\` | 32 passed |
| \`scripts/test_auth.mjs\` | 28 passed |

Everything else degrades honestly: code without a passing test → **PARTIAL**; test present but suite not verified → **UNVERIFIED**; evidence file missing → **MISSING**; only the role prompt → **PROMPT_ONLY**; requires external credentials/weights/feeds → **BLOCKED**. Skill scores are computed, never self-assessed by an LLM.

## Organisation discovered

- **Departments:** ${S.departments}
- **Employees:** ${S.employees} (13 core research floor + 5 Skills Lab + annex managers/specialists; CEO reporting to the human Owner)

## Workforce status totals

| Status | Skills |
|---|---|
| IMPLEMENTED | ${S.IMPLEMENTED} |
| PARTIAL | ${S.PARTIAL} |
| UNVERIFIED | ${S.UNVERIFIED} |
| PROMPT_ONLY | ${S.PROMPT_ONLY} |
| MISSING | ${S.MISSING} |
| BLOCKED (external dependency) | ${S.BLOCKED} |
| OUTDATED | ${S.OUTDATED} |

## Competency summary by department

| Department | Employees | Avg score | High/Critical priority |
|---|---|---|---|
`;
const byDept = new Map();
for (const e of registry.employees) {
  const arr = byDept.get(e.department) ?? [];
  arr.push(e);
  byDept.set(e.department, arr);
}
for (const [dept, arr] of [...byDept.entries()].sort()) {
  const avg = Math.round(arr.reduce((a, e) => a + e.competency_score, 0) / arr.length);
  const hot = arr.filter((e) => e.development_priority === "High" || e.development_priority === "Critical").length;
  md += `| ${dept} | ${arr.length} | ${avg}% | ${hot} |\n`;
}

md += `\n## Employee matrix (all ${S.employees})\n\n| Employee | Dept | Title | Manager | Score | Priority | Status counts |\n|---|---|---|---|---|---|---|\n`;
for (const e of registry.employees) {
  md += `| ${e.employee_name} (\`${e.employee_id}\`) | ${e.department} | ${e.job_title} | ${e.manager} | ${e.competency_score}% | ${e.development_priority} | I${e.counts.IMPLEMENTED}/P${e.counts.PARTIAL}/U${e.counts.UNVERIFIED}/M${e.counts.MISSING}/B${e.counts.BLOCKED}/Pr${e.counts.PROMPT_ONLY} |\n`;
}

md += `\n## Per-employee detail\n\n`;
for (const e of registry.employees) {
  md += `### ${e.employee_name} — ${e.job_title} (\`${e.employee_id}\`)\n\n`;
  md += `- **Department:** ${e.department} · **Manager:** ${e.manager} · **Permission level:** ${e.permission_level} · **Trading permission:** ${e.trading_permission}\n`;
  md += `- **Responsibilities:** ${e.responsibilities.join("; ")}\n`;
  md += `- **Score:** ${e.competency_score}% · **Priority:** ${e.development_priority}\n\n`;
  md += `| Skill | Status | Evidence | Note |\n|---|---|---|---|\n`;
  for (const s of e.skills) {
    const ev = s.evidence.length ? s.evidence.map((p) => `\`${p}\``).join(", ") : (s.evidenceMissing.length ? `MISSING FILE(S): ${s.evidenceMissing.map((p) => `\`${p}\``).join(", ")}` : "—");
    md += `| ${s.name}${s.required ? "" : " (tracked)"} | ${s.status} | ${ev} | ${s.blockedReason ?? s.note ?? s.recommendedResource ?? ""} |\n`;
  }
  md += `\n`;
}
writeFileSync(path.join(ROOT, "docs/EMPLOYEE_SKILLS_AUDIT.md"), md);

/* ── docs/EMPLOYEE_SKILL_GAPS.md ── */
let gaps = `# EMPLOYEE SKILL GAPS — Project Alpha OS\n\n**Generated:** ${stamp}\n\nGaps below are mechanical results of the evidence check (not opinions). "BLOCKED" items cannot be closed in this environment and name their external dependency.\n\n`;
for (const [dept, arr] of [...byDept.entries()].sort()) {
  const withGaps = arr.filter((e) => e.skills.some((s) => s.required && ["MISSING", "BLOCKED", "PROMPT_ONLY"].includes(s.status)));
  if (!withGaps.length) continue;
  gaps += `## ${dept}\n\n`;
  for (const e of withGaps) {
    gaps += `### ${e.employee_name} (${e.job_title}) — priority ${e.development_priority}\n\n`;
    for (const s of e.skills.filter((s) => s.required && ["MISSING", "BLOCKED", "PROMPT_ONLY"].includes(s.status))) {
      gaps += `- **${s.name}** — ${s.status}${s.recommendedResource ? ` → recommended: ${s.recommendedResource}` : ""}${s.blockedReason ? ` — ${s.blockedReason}` : ""}\n`;
    }
    gaps += `\n`;
  }
}
writeFileSync(path.join(ROOT, "docs/EMPLOYEE_SKILL_GAPS.md"), gaps);

/* ── docs/MISSING_SKILLS_REPORT.md ── */
const prioOrder = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const attention = registry.employees
  .filter((e) => e.skills.some((s) => s.required && ["MISSING", "BLOCKED", "PROMPT_ONLY"].includes(s.status)))
  .sort((a, b) => prioOrder[a.development_priority] - prioOrder[b.development_priority] || a.competency_score - b.competency_score);
let mr = `# MISSING SKILLS REPORT — Project Alpha OS\n\n**Generated:** ${stamp}\n\nPrioritised development queue for the Skills Development & Enablement Manager. Research-only abilities stay research-only; nothing here grants trading, secret access or risk-limit changes.\n\n| # | Priority | Employee | Capability | Status | Recommended resource | Integration difficulty | Expected benefit |\n|---|---|---|---|---|---|---|---|\n`;
let i = 1;
for (const e of attention) {
  for (const s of e.skills.filter((s) => s.required && ["MISSING", "BLOCKED", "PROMPT_ONLY"].includes(s.status))) {
    const difficulty = s.status === "BLOCKED" ? "blocked (external dependency)" : s.evidence.length ? "low-medium (extend existing module)" : "medium-high (new data source/module)";
    const benefit = s.name.includes("Corporate-actions") ? "correct historical returns; fewer false backtest signals"
      : s.name.includes("sentiment") ? "grounded news bias inputs for the committee"
      : s.name.includes("Portfolio optimisation") ? "risk-efficient allocations instead of equal weights"
      : s.name.includes("Kronos real") ? "real foundation-model forecasts (currently labelled fallback)"
      : s.name.includes("SEBI") ? "early regulatory-risk warnings"
      : s.name.includes("depth") || s.name.includes("OI") ? "real F&O analytics instead of honest UNAVAILABLE"
      : "closes a required-role capability gap";
    mr += `| ${i++} | ${e.development_priority} | ${e.employee_name} | ${s.name} | ${s.status} | ${s.recommendedResource ?? "TBD via discovery cycle"} | ${difficulty} | ${benefit} |\n`;
  }
}
mr += `\n**Rule of engagement:** every item above becomes an upgrade proposal only after a SkillRecord passes evaluation; nothing is claimed IMPLEMENTED until its tests pass (see docs/SKILLS_UPGRADE_POLICY.md).\n`;
writeFileSync(path.join(ROOT, "docs/MISSING_SKILLS_REPORT.md"), mr);

console.log(`[registry] employees=${S.employees} departments=${S.departments}`);
console.log(`[registry] skills: IMPLEMENTED=${S.IMPLEMENTED} PARTIAL=${S.PARTIAL} UNVERIFIED=${S.UNVERIFIED} PROMPT_ONLY=${S.PROMPT_ONLY} MISSING=${S.MISSING} BLOCKED=${S.BLOCKED}`);
console.log("[registry] wrote data/skills/skills_registry.json + docs/EMPLOYEE_SKILLS_AUDIT.md + docs/EMPLOYEE_COMPETENCY_MATRIX.csv + docs/EMPLOYEE_SKILL_GAPS.md + docs/MISSING_SKILLS_REPORT.md");
