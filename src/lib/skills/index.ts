import "server-only";
import { db } from "@/lib/db";
import { searchKnowledge } from "@/lib/knowledge/retrieval";
import { allowedCollections } from "@/lib/knowledge/permissions";

export const SKILL_STATUSES = ["DRAFT","TESTING","REVIEW","APPROVED","REJECTED","DEPRECATED"] as const;

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "skill";
}

export async function createSkill(input: any) {
  if (!input.title?.trim()) return { ok: false, error: "title required" };
  const slug = input.slug ? String(input.slug) : slugify(input.title);
  const skill = await db.skill.create({
    data: {
      slug,
      title: input.title.trim(),
      description: input.description ?? "",
      category: input.category ?? "General",
      purpose: input.purpose ?? "",
      inputs: JSON.stringify(input.inputs ?? []),
      outputs: JSON.stringify(input.outputs ?? []),
      dependencies: JSON.stringify(input.dependencies ?? []),
      permissions: JSON.stringify(input.permissions ?? []),
      failureModes: JSON.stringify(input.failureModes ?? []),
      limitations: JSON.stringify(input.limitations ?? []),
      testingReqs: JSON.stringify(input.testingReqs ?? []),
      version: input.version ?? "0.1.0",
      knowledgeRefs: JSON.stringify(input.knowledgeRefs ?? []),
      evidenceLabel: input.evidenceLabel ?? "UNVERIFIED",
      createdBy: input.createdBy ?? "SKILL_AGENT",
      status: "DRAFT",
    },
  });
  // initial version
  await db.skillVersion.create({
    data: { skillId: skill.id, version: skill.version, content: input.content ?? "", changelog: "Initial draft", createdBy: skill.createdBy },
  });
  return { ok: true, skill };
}

export async function getSkill(idOrSlug: string) {
  return db.skill.findFirst({ where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] }, include: { versions: true, assignments: true, reviews: true } });
}

export async function listSkills(filter?: { status?: string; category?: string }) {
  const where: any = {};
  if (filter?.status) where.status = filter.status;
  if (filter?.category) where.category = filter.category;
  return db.skill.findMany({ where, orderBy: { updatedAt: "desc" }, include: { assignments: true } });
}

export async function updateSkill(id: string, patch: any) {
  const data: any = {};
  if (patch.title) data.title = patch.title;
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.category) data.category = patch.category;
  if (patch.purpose !== undefined) data.purpose = patch.purpose;
  if (patch.inputs) data.inputs = JSON.stringify(patch.inputs);
  if (patch.outputs) data.outputs = JSON.stringify(patch.outputs);
  if (patch.dependencies) data.dependencies = JSON.stringify(patch.dependencies);
  if (patch.permissions) data.permissions = JSON.stringify(patch.permissions);
  if (patch.failureModes) data.failureModes = JSON.stringify(patch.failureModes);
  if (patch.limitations) data.limitations = JSON.stringify(patch.limitations);
  if (patch.testingReqs) data.testingReqs = JSON.stringify(patch.testingReqs);
  if (patch.knowledgeRefs) data.knowledgeRefs = JSON.stringify(patch.knowledgeRefs);
  if (patch.evidenceLabel) data.evidenceLabel = patch.evidenceLabel;
  if (patch.status) data.status = patch.status;
  if (patch.version) data.version = patch.version;
  const s = await db.skill.update({ where: { id }, data });
  return { ok: true, skill: s };
}

// Versioned update: creates new SkillVersion, bumps version.
export async function publishVersion(id: string, opts: { content: string; changelog?: string; newVersion?: string; createdBy?: string }) {
  const skill = await db.skill.findUnique({ where: { id } });
  if (!skill) return { ok: false, error: "NOT_FOUND" };
  const newVersion = opts.newVersion ?? bumpVersion(skill.version);
  await db.skillVersion.create({ data: { skillId: id, version: newVersion, content: opts.content, changelog: opts.changelog ?? "", createdBy: opts.createdBy ?? "SKILL_AGENT" } });
  await db.skill.update({ where: { id }, data: { version: newVersion } });
  return { ok: true, version: newVersion };
}

function bumpVersion(v: string) {
  const parts = v.split(".").map((n) => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  parts[2] += 1;
  return parts.join(".");
}

// Test results.
export async function addTestResult(skillId: string, input: { testName: string; passed: boolean; details?: string; runBy?: string }) {
  const r = await db.skillTestResult.create({
    data: { skillId, testName: input.testName, passed: input.passed, details: input.details ?? "", runBy: input.runBy ?? "VALIDATION_AGENT" },
  });
  // If any test fails, keep status at TESTING; if all pass and currently TESTING, move to REVIEW.
  const tests = await db.skillTestResult.findMany({ where: { skillId } });
  const allPass = tests.length > 0 && tests.every((t) => t.passed);
  if (allPass) {
    await db.skill.update({ where: { id: skillId }, data: { status: "REVIEW" } }).catch(() => {});
  } else {
    await db.skill.update({ where: { id: skillId }, data: { status: "TESTING" } }).catch(() => {});
  }
  return { ok: true, test: r, allPass };
}

export async function listTestResults(skillId: string) {
  return db.skillTestResult.findMany({ where: { skillId }, orderBy: { createdAt: "desc" } });
}

// Reviews.
export async function submitReview(skillId: string, input: { reviewer: string; reviewerRole?: string; decision: "APPROVED" | "REJECTED"; notes?: string }) {
  const skill = await db.skill.findUnique({ where: { id: skillId } });
  if (!skill) return { ok: false, error: "NOT_FOUND" };
  // Independent approval: reviewer must not be the creator.
  if (input.reviewer === skill.createdBy) return { ok: false, error: "SELF_APPROVAL_FORBIDDEN" };
  const review = await db.skillReview.create({
    data: { skillId, reviewer: input.reviewer, reviewerRole: input.reviewerRole ?? "VALIDATION_AGENT", decision: input.decision, notes: input.notes ?? "" },
  });
  // If any approved review and all tests pass, approve.
  const reviews = await db.skillReview.findMany({ where: { skillId } });
  const hasApproval = reviews.some((r) => r.decision === "APPROVED");
  const tests = await db.skillTestResult.findMany({ where: { skillId } });
  const allPass = tests.length > 0 && tests.every((t) => t.passed);
  if (hasApproval && allPass && input.decision === "APPROVED") {
    await db.skill.update({ where: { id: skillId }, data: { status: "APPROVED", approvedBy: input.reviewer, approvedAt: new Date() } });
    await notifySkillUpdate({ skillId, reason: "Approved after independent review", testsSummary: `${tests.length} tests passed` }).catch(() => {});
  } else if (input.decision === "REJECTED") {
    await db.skill.update({ where: { id: skillId }, data: { status: "REJECTED" } });
  }
  return { ok: true, review };
}

// Skill gap management.
export async function createSkillGap(input: { topic: string; description?: string; identifiedBy?: string; priority?: string }) {
  if (!input.topic?.trim()) return { ok: false, error: "topic required" };
  const g = await db.skillGapK.create({
    data: { topic: input.topic.trim(), description: input.description ?? "", identifiedBy: input.identifiedBy ?? "SKILL_AGENT", priority: input.priority ?? "MEDIUM" },
  });
  return { ok: true, gap: g };
}

export async function listSkillGaps(filter?: { status?: string }) {
  const where: any = {};
  if (filter?.status) where.status = filter.status;
  return db.skillGapK.findMany({ where, orderBy: { createdAt: "desc" } });
}

export async function resolveSkillGap(gapId: string, skillId: string) {
  await db.skillGapK.update({ where: { id: gapId }, data: { status: "RESOLVED", resolvedSkillId: skillId } });
  return { ok: true };
}

// Knowledge-to-skill draft: retrieve KIS knowledge and create a draft skill with refs.
export async function knowledgeToSkillDraft(input: { title: string; category?: string; query: string; agentRole?: string; createdBy?: string }) {
  const agentRole = input.agentRole ?? "SKILL_AGENT";
  // Permission check: skill agent can read all collections by default? Use BOSS-like for retrieval.
  const cols = await allowedCollections("BOSS");
  const results = await searchKnowledge({ query: input.query, collections: cols, agentRole: "BOSS", topK: 8, mode: "hybrid" });
  const refs = results.map((r) => ({ title: r.title, sourceUrl: r.sourceUrl, version: r.version, validationStatus: r.validationStatus, evidenceClass: r.validationStatus }));
  const skill = await createSkill({
    title: input.title,
    category: input.category ?? "General",
    description: `Draft skill generated from knowledge retrieval for: ${input.query}`,
    purpose: input.title,
    knowledgeRefs: refs,
    evidenceLabel: results.length ? "SOURCE_SUPPORTED" : "UNVERIFIED",
    createdBy: input.createdBy ?? "SKILL_AGENT",
    content: results.map((r) => `# ${r.title}\n${r.content.slice(0, 500)}`).join("\n\n"),
  });
  return { ok: skill.ok, skill: skill.skill, retrieved: results.length, refs };
}

// Assign skill to agent.
export async function assignSkill(skillId: string, agentRole: string, assignedBy = "BOSS") {
  const a = await db.skillAssignmentK.upsert({
    where: { skillId_agentRole: { skillId, agentRole } },
    create: { skillId, agentRole, assignedBy },
    update: { assignedBy },
  });
  return { ok: true, assignment: a };
}

export async function listAssignments(agentRole?: string) {
  const where: any = {};
  if (agentRole) where.agentRole = agentRole;
  return db.skillAssignmentK.findMany({ where, include: { skill: true } });
}

export async function revokeAssignment(skillId: string, agentRole: string) {
  await db.skillAssignmentK.delete({ where: { skillId_agentRole: { skillId, agentRole } } }).catch(() => {});
  return { ok: true };
}

// Deprecate a skill (preserve version history).
export async function deprecateSkill(id: string, reason?: string) {
  await db.skill.update({ where: { id }, data: { status: "DEPRECATED" } });
  return { ok: true };
}

// Stats.
export async function notifySkillUpdate(input: { skillId: string; reason?: string; testsSummary?: string }) {
  const skill = await db.skill.findUnique({ where: { id: input.skillId } });
  if (!skill) return { ok: false, error: "NOT_FOUND" };
  const n = await db.skillUpdateNotification.create({
    data: {
      skillId: skill.id,
      skillName: skill.title,
      version: skill.version,
      reason: input.reason ?? "",
      relatedDocIds: skill.knowledgeRefs,
      testsSummary: input.testsSummary ?? "",
      approvalStatus: skill.status,
    },
  });
  return { ok: true, notification: n };
}

export async function listSkillNotifications() {
  return db.skillUpdateNotification.findMany({ orderBy: { notifiedAt: "desc" } });
}

export async function skillStats() {
  const total = await db.skill.count();
  const byStatus = await db.skill.groupBy({ by: ["status"], _count: { _all: true } });
  const byCategory = await db.skill.groupBy({ by: ["category"], _count: { _all: true } });
  const assignments = await db.skillAssignmentK.count();
  const gaps = await db.skillGapK.count({ where: { status: "OPEN" } });
  return {
    total,
    byStatus: Object.fromEntries(byStatus.map((b: any) => [b.status, b._count?._all ?? 0])),
    byCategory: Object.fromEntries(byCategory.map((b: any) => [b.category, b._count?._all ?? 0])),
    assignments,
    openGaps: gaps,
  };
}

// Suggested improvements: find skills with rejected status or outdated evidence.
export async function suggestImprovements() {
  const rejected = await db.skill.findMany({ where: { status: "REJECTED" } });
  const unverified = await db.skill.findMany({ where: { evidenceLabel: "UNVERIFIED" } });
  return { rejected: rejected.length, unverified: unverified.length, suggestions: [...rejected, ...unverified].map((s) => ({ id: s.id, title: s.title, status: s.status, evidenceLabel: s.evidenceLabel })) };
}
