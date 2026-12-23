/**
 * SKILLSDIRECTORY DISCOVERY — the Skills Development & Enablement Manager's
 * gap-driven research cycle over the SkillsDirectory free-tier APIs.
 *
 * Workflow (addendum §8): discover → compare against an employee's missing
 * competencies → retrieve the original repository → inspect → verify licence
 * and compatibility → security review → RECOMMENDATION ONLY. Nothing is
 * installed, activated or assigned here — that requires the approval workflow
 * in lifecycle.ts and an explicit Owner decision.
 *
 * Budget discipline (addendum §2): every HTTP call to SkillsDirectory goes
 * through sdRequest() → the shared 80/day ceiling. A scheduled cycle spends
 * at most SD_MAX_REQUESTS_PER_CYCLE requests (well inside the ceiling, leave
 * the rest for on-demand work and other employees).
 *
 * Security gate (addendum §7) — a grade is an input, never a guarantee:
 *   A → ELIGIBLE_FOR_REVIEW        B → MANUAL_REVIEW_REQUIRED
 *   C → REJECT_DEFAULT (owner exception required)
 *   D/F → REJECT                   missing → UNVERIFIED_INSPECT_SOURCE
 * Grades C/D/F are auto-rejected at discovery. Unverified candidates are
 * stored PENDING_EVALUATION for static source inspection — never executed.
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sendTelegram } from "@/lib/telegram";
import { assertAllowed, SKILLS_MANAGER_ROLE } from "../permissions";
import { SKILL_CATEGORIES, CATEGORY_BY_KEY } from "../taxonomy";
import { fetchRepo } from "../github";
import {
  registrySearch, registrySkill, searchSkills, getSkill, hasApiKey, clientStatus,
  type SdRegistryItem, type SdSkillListItem,
} from "./client";
import { quotaStatus } from "./quota";

const SOURCE = "SKILLSDIRECTORY";
const SD_MAX_REQUESTS_PER_CYCLE = 11; // ≤4 searches + ≤6 details + 1 stats headroom

/** Security-gate verdict for a SkillsDirectory grade (addendum §7 policy). */
export type GateStatus = "ELIGIBLE_FOR_REVIEW" | "MANUAL_REVIEW_REQUIRED" | "REJECT_DEFAULT" | "REJECT" | "UNVERIFIED_INSPECT_SOURCE";

export function securityGate(grade: string | null | undefined): { status: GateStatus; autoReject: boolean; note: string } {
  const g = (grade ?? "").trim().toUpperCase();
  switch (g) {
    case "A": return { status: "ELIGIBLE_FOR_REVIEW", autoReject: false, note: "Grade A (90-100): eligible for further review — never auto-approved." };
    case "B": return { status: "MANUAL_REVIEW_REQUIRED", autoReject: false, note: "Grade B (75-89): manual security review required before any proposal." };
    case "C": return { status: "REJECT_DEFAULT", autoReject: true, note: "Grade C (60-74): rejected by default; exception requires explicit Owner approval." };
    case "D":
    case "F": return { status: "REJECT", autoReject: true, note: `Grade ${g}: rejected (critical/significant security concerns).` };
    default: return { status: "UNVERIFIED_INSPECT_SOURCE", autoReject: false, note: "No security grade available (free-tier field or unlisted): treated as unverified — independent static source inspection required before any proposal." };
  }
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
}

function authorName(a: SdRegistryItem["author"]): string {
  if (!a) return "unknown";
  if (typeof a === "string") return a;
  return a.name ?? "unknown";
}

/* ── search-plan construction (gap-driven, employee-mapped) ──────────────── */

export interface SdSearchPlanItem {
  query: string;
  categoryKey: string; // taxonomy key
  reason: string; // which gap/department motivated it
}

/** Build a small, prioritised search plan from open skill gaps + weak spots
 *  in the required-skills taxonomy. Missing/weak competencies first (§2). */
export async function buildSearchPlan(maxQueries = 4): Promise<SdSearchPlanItem[]> {
  const plan: SdSearchPlanItem[] = [];
  const seen = new Set<string>();

  // 1. open employee gaps (highest severity first)
  const gaps = await db.skillGap.findMany({
    where: { status: { in: ["OPEN", "TRAINING"] } },
    orderBy: [{ severity: "desc" }, { createdAt: "desc" }],
    take: 24,
  });
  for (const g of gaps) {
    const term = g.capability.replace(/[_-]+/g, " ").trim().toLowerCase();
    if (!term || seen.has(term)) continue;
    seen.add(term);
    plan.push({
      query: term.slice(0, 80),
      categoryKey: CATEGORY_BY_KEY[g.deptKey] ? g.deptKey : nearestCategory(g.capability),
      reason: `open gap ${g.id} — ${g.agentRole ?? g.deptKey} lacks "${g.capability}" (${g.severity})`,
    });
    if (plan.length >= maxQueries) return plan;
  }

  // 2. departments with required-but-absent skills (taxonomy)
  // NOTE: the live Registry API matches ALL query words (verified 2026-11-29:
  // multi-word queries like "market data yahoo finance" return 0 results), so
  // discovery uses ONE keyword per query (≤2 words) — verified non-empty.
  for (const cat of SKILL_CATEGORIES) {
    if (plan.length >= maxQueries) break;
    const have = await db.skillRecord.count({ where: { category: cat.key, status: { notIn: ["REJECTED", "DUPLICATE", "INCOMPATIBLE"] } } });
    if (have > 0) continue;
    const term = (cat.keywords.find((k) => k.split(" ").length <= 2) ?? cat.label.split(" ")[0]).toLowerCase();
    if (!term || seen.has(term)) continue;
    seen.add(term);
    plan.push({ query: term.slice(0, 80), categoryKey: cat.key, reason: `no candidate skill yet for required capability ${cat.key} (${cat.departments.join("/")})` });
  }
  return plan;
}

/** Map a free-text capability to the closest taxonomy key (deterministic). */
function nearestCategory(capability: string): string {
  const c = capability.toLowerCase();
  let best = SKILL_CATEGORIES[0];
  let score = 0;
  for (const cat of SKILL_CATEGORIES) {
    let s = 0;
    for (const kw of cat.keywords) if (c.includes(kw.toLowerCase().split(" ")[0])) s += 1;
    if (c.includes(cat.label.toLowerCase().split(" ")[0])) s += 2;
    if (s > score) { score = s; best = cat; }
  }
  return best.key;
}

/* ── candidate persistence (research records — never installation) ───────── */

interface CandidateOutcome {
  slug: string;
  name: string;
  repository: string | null;
  gate: GateStatus;
  action: "STORED_FOR_REVIEW" | "STORED_UNVERIFIED" | "REJECTED" | "DUPLICATE" | "SKIPPED_NO_REPO";
}

async function normaliseRepoFull(repository: string | undefined | null): Promise<string | null> {
  if (!repository || typeof repository !== "string") return null;
  const m = repository.trim().match(/^([\w.-]+)\/([\w.-]+)$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Store one SkillsDirectory candidate behind the security gate. */
export async function storeCandidate(
  item: SdRegistryItem,
  ctx: { categoryKey: string; reason: string; grade?: string | null; provider?: string },
): Promise<CandidateOutcome> {
  const name = (item.name ?? item.slug ?? "unnamed").slice(0, 120);
  const slugRaw = item.slug ?? slugify(name);
  const slug = slugify(slugRaw);
  if (!slug) return { slug: slugRaw, name, repository: null, gate: "REJECT", action: "SKIPPED_NO_REPO" };

  const repoFull = await normaliseRepoFull(item.repository);
  const gate = securityGate(ctx.grade ?? null);

  // duplicate detection — by slug, or by the repository a prior row came from
  const existing = await db.skillRecord.findUnique({ where: { slug } }).catch(() => null);
  if (existing) {
    return { slug, name, repository: repoFull, gate: gate.status, action: "DUPLICATE" };
  }
  if (repoFull) {
    const repo = await db.skillSourceRepo.findUnique({ where: { url: `https://github.com/${repoFull}` } }).catch(() => null);
    if (repo) {
      const dup = await db.skillRecord.findFirst({ where: { sourceRepoId: repo.id } });
      if (dup) return { slug, name, repository: repoFull, gate: gate.status, action: "DUPLICATE" };
    }
  }

  // rejected by the gate → record the honest verdict once, nothing else
  if (gate.autoReject) {
    await db.skillRecord.create({
      data: {
        name,
        slug,
        category: ctx.categoryKey,
        kind: "INSTALLABLE_SKILL",
        description: (item.description ?? "").slice(0, 500) || "(no description)",
        sourceUrl: repoFull ? `https://github.com/${repoFull}` : null,
        sourceProvider: ctx.provider ?? SOURCE,
        securityGrade: (ctx.grade ?? null) as string | null,
        gateStatus: gate.status,
        licence: item.github?.license ?? null,
        status: "REJECTED",
        rejectReason: gate.note.slice(0, 400),
        agentRoles: JSON.stringify([]),
      },
    }).catch(() => null);
    return { slug, name, repository: repoFull, gate: gate.status, action: "REJECTED" };
  }

  // ensure the source repo row exists (research provenance)
  let repoId: string | null = null;
  if (repoFull) {
    const url = `https://github.com/${repoFull}`;
    const repo = await db.skillSourceRepo.upsert({
      where: { url },
      create: {
        url, fullName: repoFull,
        description: (item.description ?? "").slice(0, 500),
        stars: typeof item.stars === "number" ? item.stars : (item.github?.stars ?? 0),
        licence: item.github?.license ?? null,
        classification: "CANDIDATE",
        notes: `SkillsDirectory candidate (${ctx.provider ?? SOURCE}); slug=${slug}; ${ctx.reason.slice(0, 180)}`,
      },
      update: {},
    });
    repoId = repo.id;
  }

  await db.skillRecord.create({
    data: {
      name,
      slug,
      sourceRepoId: repoId,
      sourceUrl: repoFull ? `https://github.com/${repoFull}` : null,
      category: ctx.categoryKey,
      kind: "INSTALLABLE_SKILL",
      description: ((item.description ?? "") + (gate.note ? ` — ${gate.note}` : "")).slice(0, 500) || "(no description)",
      sourceProvider: ctx.provider ?? SOURCE,
      securityGrade: (ctx.grade ?? null) as string | null,
      gateStatus: gate.status,
      licence: item.github?.license ?? null,
      status: "PENDING_EVALUATION",
      agentRoles: JSON.stringify([]),
    },
  }).catch(() => null);

  return {
    slug, name, repository: repoFull,
    gate: gate.status,
    action: gate.status === "UNVERIFIED_INSPECT_SOURCE" ? "STORED_UNVERIFIED" : "STORED_FOR_REVIEW",
  };
}

/* ── GitHub cross-check (VERIFY purpose: prove the repo exists/healthy) ──── */

async function crossCheckGitHub(repoFull: string | null): Promise<{ verified: boolean; stars?: number; licence?: string | null; pushedAt?: string; note: string } | null> {
  if (!repoFull) return null;
  try {
    const { data, remaining } = await fetchRepo(repoFull);
    return {
      verified: true,
      stars: data.stargazers_count,
      licence: data.license?.spdx_id ?? null,
      pushedAt: data.pushed_at ?? undefined,
      note: remaining != null && remaining < 5 ? "GitHub quota nearly exhausted — cross-checks stop soon" : "repository verified via GitHub API",
    };
  } catch (e) {
    return { verified: false, note: `GitHub cross-check failed: ${String((e as Error)?.message ?? e).slice(0, 140)}` };
  }
}

/* ── the discovery cycle ─────────────────────────────────────────────────── */

export interface SdDiscoveryResult {
  runId: string;
  status: "COMPLETED" | "FAILED" | "SKIPPED";
  mode: string;
  searchesPlanned: number;
  searchesExecuted: number;
  detailsFetched: number;
  candidatesStored: number;
  candidatesRejected: number;
  duplicates: number;
  unverified: number;
  githubCrossChecks: number;
  quota: { used: number; ceiling: number; remaining: number; cacheHits: number };
  v1Available: boolean;
  log: string[];
  error?: string;
}

/**
 * One SkillsDirectory discovery cycle. Fails HONESTLY: any unexpected error
 * is recorded on the run row and returned as FAILED — registry/API problems
 * never crash the caller (test requirement §11).
 */
export async function runSdDiscovery(mode: "SD_SCHEDULED" | "SD_MANUAL" = "SD_MANUAL", opts: { maxQueries?: number; maxDetails?: number; notify?: boolean } = {}): Promise<SdDiscoveryResult> {
  assertAllowed("search_skill_directory");
  assertAllowed("read_skill_registry");

  // min-interval guard for manual runs (30 min) to protect the shared budget
  const last = await db.discoveryRun.findFirst({ where: { mode: { in: ["SD_SCHEDULED", "SD_MANUAL"] }, status: "COMPLETED" }, orderBy: { startedAt: "desc" } });
  if (mode === "SD_MANUAL" && last && Date.now() - last.startedAt.getTime() < 30 * 60_000) {
    const q = await quotaStatus();
    return {
      runId: last.id, status: "SKIPPED", mode,
      searchesPlanned: 0, searchesExecuted: 0, detailsFetched: 0, candidatesStored: 0, candidatesRejected: 0,
      duplicates: 0, unverified: 0, githubCrossChecks: 0,
      quota: { used: q.used, ceiling: q.ceiling, remaining: q.remainingToCeiling, cacheHits: q.cacheHits },
      v1Available: hasApiKey(),
      log: [`skipped: last SkillsDirectory discovery completed ${last.startedAt.toISOString()} (<30 min ago)`],
    };
  }

  const run = await db.discoveryRun.create({ data: { mode } });
  const log: string[] = [];
  const plan = await buildSearchPlan(opts.maxQueries ?? 4);
  const maxDetails = opts.maxDetails ?? 6;
  let searchesExecuted = 0, detailsFetched = 0, candidatesStored = 0, candidatesRejected = 0, duplicates = 0, unverified = 0, githubCrossChecks = 0;
  const perCandidate: Array<{ name: string; gate: string; action: string }> = [];

  try {
    const status = clientStatus();
    log.push(`mode=${mode} provider=SkillsDirectory v1=${status.hasKey ? "configured" : "NOT_CONFIGURED (registry fallback)"} ceiling budget=${SD_MAX_REQUESTS_PER_CYCLE}/cycle`);

    for (const item of plan) {
      if (searchesExecuted >= 4) { log.push("search budget for this cycle reached (4)"); break; }
      try {
        let found = 0;
        // Prefer the authenticated v1 search when configured (verified filter);
        // always also search the public registry (extra source, §1 cross-check).
        if (hasApiKey()) {
          try {
            const v1 = await searchSkills({ q: item.query, verified: true, sort: "stars", limit: 10 }, { requester: SKILLS_MANAGER_ROLE });
            searchesExecuted += v1.requestsUsed;
            for (const s of (v1.data.data ?? []).slice(0, 10)) found += await consider(s, item, log, () => getSkill(String(s.slug ?? ""), { requester: SKILLS_MANAGER_ROLE }), (n) => detailsFetched += n);
          } catch (e) {
            log.push(`v1 search "${item.query}" failed: ${String((e as Error)?.message ?? e).slice(0, 140)}`);
          }
        }
        // public registry search (works with or without a key)
        const reg = await registrySearch({ q: item.query, sort: "votes", limit: 10 }, { requester: SKILLS_MANAGER_ROLE });
        searchesExecuted += reg.requestsUsed;
        for (const s of (reg.data.skills ?? []).slice(0, 10)) found += await consider(s, item, log, () => registrySkill(String(s.slug ?? ""), { requester: SKILLS_MANAGER_ROLE }), (n) => detailsFetched += n);

        log.push(`search "${item.query}" (${item.categoryKey}): ${found} candidate(s) → ${item.reason}`);
        if (searchesExecuted + detailsFetched >= SD_MAX_REQUESTS_PER_CYCLE - 1) { log.push("cycle budget reached — stopping cleanly"); break; }
      } catch (e) {
        log.push(`search "${item.query}" failed: ${String((e as Error)?.message ?? e).slice(0, 140)}`);
        if ((e as Error)?.name === "SdQuotaExhaustedError" || (e as Error)?.name === "SdRateLimitError") break;
      }
    }

    await db.discoveryRun.update({
      where: { id: run.id },
      data: {
        status: "COMPLETED", finishedAt: new Date(),
        reposInspected: searchesExecuted + detailsFetched,
        newRepos: candidatesStored + candidatesRejected,
        skillsFound: candidatesStored,
        logJson: JSON.stringify({ log: log.slice(0, 100), candidates: perCandidate.slice(0, 60), v1: hasApiKey() }).slice(0, 100_000),
      },
    });

    const q = await quotaStatus();
    await audit(`AGENT:${SKILLS_MANAGER_ROLE}`, "SD_DISCOVERY_COMPLETED", "DiscoveryRun", run.id,
      `SkillsDirectory discovery (${mode}): ${searchesExecuted} search/detail calls, ${candidatesStored} stored, ${candidatesRejected} gate-rejected`,
      { quotaUsed: q.used, v1: hasApiKey() });

    if (opts.notify !== false && (candidatesStored > 0 || candidatesRejected > 0)) {
      try {
        await sendTelegram("SKILLS",
          `🔎 SkillsDirectory discovery (${mode}): ${candidatesStored} candidate(s) stored for review, ${candidatesRejected} rejected by security gate, ${duplicates} duplicates. Quota ${q.used}/${q.ceiling} today. Nothing installed — approval required.`);
      } catch { /* Telegram not configured — honest */ }
    }

    return {
      runId: run.id, status: "COMPLETED", mode,
      searchesPlanned: plan.length, searchesExecuted, detailsFetched,
      candidatesStored, candidatesRejected, duplicates, unverified, githubCrossChecks,
      quota: { used: q.used, ceiling: q.ceiling, remaining: q.remainingToCeiling, cacheHits: q.cacheHits },
      v1Available: hasApiKey(), log,
    };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 400);
    await db.discoveryRun.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date(), logJson: JSON.stringify({ log: log.slice(0, 100), error: msg }).slice(0, 100_000) },
    }).catch(() => undefined);
    log.push(`FAILED: ${msg}`);
    return {
      runId: run.id, status: "FAILED", mode,
      searchesPlanned: plan.length, searchesExecuted, detailsFetched,
      candidatesStored, candidatesRejected, duplicates, unverified, githubCrossChecks,
      quota: await quotaStatus().then((q) => ({ used: q.used, ceiling: q.ceiling, remaining: q.remainingToCeiling, cacheHits: q.cacheHits })),
      v1Available: hasApiKey(), log, error: msg,
    };
  }

  /** evaluate one result item; optionally fetch detail; store behind the gate */
  async function consider(item: SdRegistryItem | SdSkillListItem, planItem: SdSearchPlanItem, log: string[], fetchDetail: () => Promise<{ requestsUsed: number; data: any }>, countDetail: (n: number) => void): Promise<number> {
    const slug = String(item.slug ?? "");
    if (!slug) return 0;
    let detail: any = item;
    if (detailsFetched < maxDetails && searchesExecuted + detailsFetched < SD_MAX_REQUESTS_PER_CYCLE - 1) {
      try {
        const d = await fetchDetail();
        countDetail(d.requestsUsed);
        if (d.data) detail = d.data.skill ?? d.data.data ?? d.data;
      } catch (e) {
        log.push(`detail ${slug} failed: ${String((e as Error)?.message ?? e).slice(0, 120)}`);
      }
    }
    const repoFull = await normaliseRepoFull((detail as SdRegistryItem).repository);
    let cross: Awaited<ReturnType<typeof crossCheckGitHub>> = null;
    if (repoFull && githubCrossChecks < 3) {
      cross = await crossCheckGitHub(repoFull);
      if (cross) githubCrossChecks += 1;
    }
    const grade = (detail as any).securityGrade ?? null;
    const outcome = await storeCandidate(detail as SdRegistryItem, {
      categoryKey: planItem.categoryKey,
      reason: `${planItem.reason}${cross ? `; GitHub cross-check: ${cross.verified ? `verified, ${cross.stars ?? 0} stars, licence ${cross.licence ?? "none"}` : cross.note}` : ""}`,
      grade,
    });
    perCandidate.push({ name: outcome.name, gate: outcome.gate, action: outcome.action });
    switch (outcome.action) {
      case "STORED_FOR_REVIEW": candidatesStored += 1; return 1;
      case "STORED_UNVERIFIED": unverified += 1; candidatesStored += 1; return 1;
      case "REJECTED": candidatesRejected += 1; return 0;
      case "DUPLICATE": duplicates += 1; return 0;
      default: return 0;
    }
  }
}

/** Status block for the dashboard / API (addendum §10 widget fields). */
export async function sdStatus() {
  const [quota, lastRuns, candidates, pendingApprovals, security] = await Promise.all([
    quotaStatus(),
    db.discoveryRun.findMany({ where: { mode: { in: ["SD_SCHEDULED", "SD_MANUAL"] } }, orderBy: { startedAt: "desc" }, take: 5 }),
    db.skillRecord.findMany({ where: { sourceProvider: SOURCE }, orderBy: { discoveredAt: "desc" }, take: 100 }),
    db.ownerApproval.count({ where: { status: "PENDING" } }),
    db.skillRecord.groupBy({ by: ["gateStatus"], where: { sourceProvider: SOURCE }, _count: { _all: true } }),
  ]);
  const lastDiscovery = lastRuns.find((r) => r.status === "COMPLETED") ?? null;
  return {
    client: clientStatus(),
    quota,
    lastDiscovery: lastDiscovery ? { startedAt: lastDiscovery.startedAt, finishedAt: lastDiscovery.finishedAt, skillsFound: lastDiscovery.skillsFound, log: (() => { try { return JSON.parse(lastDiscovery.logJson).log?.slice?.(0, 5) ?? []; } catch { return []; } })() } : null,
    recentRuns: lastRuns.map((r) => ({ id: r.id, mode: r.mode, status: r.status, startedAt: r.startedAt, finishedAt: r.finishedAt, skillsFound: r.skillsFound })),
    candidates: {
      total: candidates.length,
      pendingEvaluation: candidates.filter((c) => c.status === "PENDING_EVALUATION").length,
      rejected: candidates.filter((c) => c.status === "REJECTED").length,
      byGate: Object.fromEntries(security.map((g) => [g.gateStatus ?? "UNGRADED", g._count._all])),
      recent: candidates.slice(0, 10).map((c) => ({ slug: c.slug, name: c.name, gate: c.gateStatus, grade: c.securityGrade, status: c.status, licence: c.licence, sourceUrl: c.sourceUrl, discoveredAt: c.discoveredAt })),
    },
    pendingApprovals,
  };
}
