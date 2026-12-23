/**
 * PROCEDURAL MEMORY — versioned trading skills.
 *
 * The catalog lives in `trading-memory/` (human-readable markdown) and is
 * seeded into TradingSkill + TradingSkillVersion. Hermes-inspired rule: prefer
 * updating an existing skill over creating many tiny duplicates.
 *
 * Safety boundary:
 *   • agent-generated changes are DRAFT versions — never active;
 *   • activation requires the OWNER (web/telegram), for risk-related skills
 *     additionally an explicit confirmation token;
 *   • rollback restores a previous version and is audited;
 *   • a skill is procedural KNOWLEDGE. It cannot change the risk engine, a
 *     stop level, position size, capital or live-trading configuration. Those
 *     remain deterministic, protected code paths.
 */
import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sanitizeLessonText } from "./labels";

export type SkillSeed = {
  slug: string; name: string; category: string; purpose: string; riskRelated: boolean;
  whenToApply: string; requiredInputs: string[]; procedure: string[]; riskConditions: string[];
};

export const SKILL_CATALOG: SkillSeed[] = [
  {
    slug: "market-regime-analysis", name: "Market Regime Analysis", category: "REGIME", riskRelated: false,
    purpose: "Classify the prevailing market regime from point-in-time data before any setup is considered.",
    whenToApply: "At the start of every trade decision and before any strategy-specific rule.",
    requiredInputs: ["index bars (daily)", "volatility proxy (ATR%, VIX when available)", "breadth when computable"],
    procedure: [
      "Load index bars up to the decision timestamp only.",
      "Run the deterministic regime classifier; record regime + confidence + source.",
      "If regime is transition/unknown, mark setup quality lower — never assume a trend.",
      "Never reconstruct regime later with data that did not exist at decision time.",
    ],
    riskConditions: ["Stale index data ⇒ NO_TRADE", "Unknown regime ⇒ no regime-specific claims"],
  },
  {
    slug: "breakout-trading", name: "Breakout Trading", category: "SETUP", riskRelated: false,
    purpose: "Evaluate breakout candidates with volume, breadth and follow-through evidence.",
    whenToApply: "Price closes beyond a defined range with a confirmation attempt.",
    requiredInputs: ["range high/low", "volume ratio", "ATR", "breadth", "spread/ADV"],
    procedure: [
      "Confirm the breakout level and the confirmation bar.",
      "Require volume expansion; record the actual ratio.",
      "Check breadth participation; low breadth ⇒ lower quality, not automatic entry.",
      "Define invalidation (back inside range) before sizing.",
    ],
    riskConditions: ["Low liquidity breakout ⇒ refuse", "No confirmation ⇒ observe only"],
  },
  {
    slug: "mean-reversion", name: "Mean Reversion", category: "SETUP", riskRelated: false,
    purpose: "Assess stretched moves for reversion without fighting a structural trend.",
    whenToApply: "Extreme RSI/%-B with a defined reference mean and no strong trend.",
    requiredInputs: ["RSI", "Bollinger %B", "trend (EMA alignment)", "ATR%"],
    procedure: [
      "Verify the stretch against a reference mean.",
      "Reject when trend strength (ADX/EMA alignment) contradicts reversion.",
      "Define mean target and structural invalidation.",
    ],
    riskConditions: ["Trending regime ⇒ reversion quality downgraded", "Gap risk ⇒ no overnight assumption"],
  },
  {
    slug: "stop-loss-management", name: "Stop-Loss Management", category: "RISK", riskRelated: true,
    purpose: "Keep protective stops on the losing side, never widened, and sized to volatility.",
    whenToApply: "At entry and on every stop modification.",
    requiredInputs: ["entry", "initial stop", "ATR", "tick size", "current stop"],
    procedure: [
      "Initial stop must be beyond structural invalidation and outside noise.",
      "Stops may tighten, never widen (engine rule R2).",
      "Record every modification with actor and reason.",
      "ML/research suggestions cannot override or widen the protective stop.",
    ],
    riskConditions: ["Widening request ⇒ refused by engine", "Missing stop ⇒ no position"],
  },
  {
    slug: "take-profit-management", name: "Take-Profit & Exit Management", category: "EXIT", riskRelated: true,
    purpose: "Choose exits from evidence: fixed targets, partials, trailing stops, time exits.",
    whenToApply: "When a target plan is created or an exit rule is proposed.",
    requiredInputs: ["target plan", "MFE/MAE history", "regime", "holding window"],
    procedure: [
      "State the exit rule before entry; no improvised exits without recording discretion.",
      "Compare exit styles only under identical cost assumptions.",
      "Treat a discretionary exit as a process event, not automatically a mistake.",
    ],
    riskConditions: ["Mandatory exits (stop/risk/kill switch) outrank every profit-taking rule"],
  },
  {
    slug: "position-sizing", name: "Position Sizing", category: "RISK", riskRelated: true,
    purpose: "Size from fixed-fractional risk with cost, liquidity and exposure caps.",
    whenToApply: "Before every entry.",
    requiredInputs: ["equity", "risk fraction", "entry", "stop", "ADV", "lot size", "exposure"],
    procedure: [
      "Risk per trade = equity × configured fraction; qty rounds DOWN.",
      "Deduct expected costs; cap by participation and concentration.",
      "Research on sizing informs the fraction; the deterministic engine enforces it.",
    ],
    riskConditions: ["Sized to zero ⇒ no trade", "Never increase size to recover a loss"],
  },
  {
    slug: "options-risk-management", name: "Options Risk Management", category: "RISK", riskRelated: true,
    purpose: "Keep option structures defined-risk and honestly labelled when data is insufficient.",
    whenToApply: "Any F&O proposal.",
    requiredInputs: ["legs", "spot", "IV", "expiry", "lot size"],
    procedure: [
      "Validate every leg and compute payoff/breakevens.",
      "Flag undefined-risk structures explicitly.",
      "Withhold IV rank below the sample floor instead of inventing it.",
    ],
    riskConditions: ["Undefined risk ⇒ owner review", "No chain data ⇒ research-only"],
  },
  {
    slug: "liquidity-analysis", name: "Liquidity Analysis", category: "EXECUTION", riskRelated: false,
    purpose: "Fail closed when ADV, spread or depth cannot support the intended size.",
    whenToApply: "Before entry and when reviewing execution quality.",
    requiredInputs: ["ADV value/volume", "spread bps", "recent volume", "trading status"],
    procedure: [
      "Compute participation from real volume; missing ⇒ ADV unverifiable ⇒ refuse.",
      "Record planned versus realised spread cost.",
      "Downgrade setups that require more liquidity than exists.",
    ],
    riskConditions: ["Suspended instrument ⇒ no trade", "Stale ADV ⇒ no claim"],
  },
  {
    slug: "execution-quality", name: "Execution Quality", category: "EXECUTION", riskRelated: false,
    purpose: "Measure slippage and cost drag against the plan and a declared policy.",
    whenToApply: "After every fill and in post-trade review.",
    requiredInputs: ["ref price", "fill price", "qty", "charges", "policy threshold"],
    procedure: [
      "Compute slippage in bps and currency.",
      "Compare with the strategy's declared tolerance.",
      "Flag excessive slippage; never silently accept it.",
    ],
    riskConditions: ["Costs above policy ⇒ strategy suitability review"],
  },
  {
    slug: "portfolio-risk", name: "Portfolio Risk", category: "RISK", riskRelated: true,
    purpose: "Keep exposure, correlation and drawdown inside deterministic limits.",
    whenToApply: "Before every entry and on every risk review.",
    requiredInputs: ["positions", "equity", "sector/correlation groups", "risk config"],
    procedure: [
      "Check gross/net exposure, sector concentration and correlated positions.",
      "Check daily/weekly loss budgets and consecutive-loss halts.",
      "Do not add risk while a halt is active.",
    ],
    riskConditions: ["Any limit breach ⇒ block entry", "Kill switch ⇒ all new risk blocked"],
  },
  {
    slug: "post-trade-review", name: "Post-Trade Review", category: "LEARNING", riskRelated: false,
    purpose: "Turn every closed trade into evidence without confusing outcome with process.",
    whenToApply: "After every fully reconciled close.",
    requiredInputs: ["trade record", "plan", "execution events", "outcome", "labels"],
    procedure: [
      "Answer the 15 review questions from recorded evidence only.",
      "Separate financial outcome from process quality.",
      "Record facts and hypotheses separately; propose lessons only with evidence.",
      "Never rewrite the original snapshot; corrections are append-only.",
    ],
    riskConditions: ["Missing evidence is reported as missing, never invented"],
  },
];

/** Idempotent seed: creates skills and version 1, never overwrites a version. */
export async function seedSkills() {
  let created = 0, existing = 0;
  for (const s of SKILL_CATALOG) {
    const row = await db.tradingSkill.upsert({
      where: { slug: s.slug },
      create: { slug: s.slug, name: s.name, purpose: s.purpose, category: s.category,
                riskRelated: s.riskRelated, status: "ACTIVE", currentVersion: 1 },
      update: { name: s.name, purpose: s.purpose, category: s.category, riskRelated: s.riskRelated },
    });
    const v = await db.tradingSkillVersion.findUnique({ where: { skillId_version: { skillId: row.id, version: 1 } } });
    if (!v) {
      await db.tradingSkillVersion.create({
        data: {
          skillId: row.id, version: 1, whenToApply: s.whenToApply,
          requiredInputsJson: JSON.stringify(s.requiredInputs),
          procedureJson: JSON.stringify(s.procedure),
          riskConditionsJson: JSON.stringify(s.riskConditions),
          evidenceJson: JSON.stringify([{ source: "trading-memory/" + s.slug + "/SKILL.md", kind: "INITIAL_CATALOG" }]),
          limitations: "Initial catalog version — no performance claim; subject to periodic review.",
          validationStatus: "VALIDATED", changeSummary: "Initial version seeded from the skill catalog.",
          approvedBy: "SYSTEM_SEED", approvedAt: new Date(),
        },
      });
      created++;
    } else existing++;
  }
  return { skills: SKILL_CATALOG.length, versionsCreated: created, existing };
}

export async function listSkills() {
  const skills = await db.tradingSkill.findMany({
    include: { versions: { orderBy: { version: "desc" } } },
    orderBy: { category: "asc" },
  });
  return skills.map((s) => ({
    ...s,
    versions: s.versions.map((v) => ({
      ...v, requiredInputs: safeJson(v.requiredInputsJson, []), procedure: safeJson(v.procedureJson, []),
      riskConditions: safeJson(v.riskConditionsJson, []), evidence: safeJson(v.evidenceJson, []),
      sourceLessonIds: safeJson(v.sourceLessonIdsJson, []),
    })),
  }));
}

function safeJson<T>(s: string, fb: T): T { try { return JSON.parse(s) as T; } catch { return fb; } }

export type SkillUpdateInput = {
  slug: string;
  changeSummary: string;
  procedure?: string[];
  whenToApply?: string;
  riskConditions?: string[];
  limitations?: string;
  sourceLessonIds?: string[];
  evidence?: unknown[];
  actor?: string;
};

/**
 * Propose a NEW DRAFT version. Agents may call this; only the owner can
 * activate. A proposal without evidence is refused (no invented procedures).
 */
export async function proposeSkillUpdate(input: SkillUpdateInput) {
  const skill = await db.tradingSkill.findUnique({ where: { slug: input.slug }, include: { versions: { orderBy: { version: "desc" } } } });
  if (!skill) return { ok: false as const, error: "SKILL_NOT_FOUND" };
  if (!(input.sourceLessonIds?.length || input.evidence?.length)) {
    return { ok: false as const, error: "NO_EVIDENCE", detail: "a skill change must cite lessons or experiment evidence" };
  }
  const summary = sanitizeLessonText(input.changeSummary, 300);
  if (!summary.ok) return { ok: false as const, error: summary.reason ?? "INVALID_SUMMARY" };
  const latest = skill.versions[0];
  const nextVersion = (skill.currentVersion ?? 1) + 1;
  const exists = skill.versions.find((v) => v.version === nextVersion);
  if (exists) return { ok: false as const, error: "VERSION_EXISTS", detail: `v${nextVersion} already exists` };

  const draft = await db.tradingSkillVersion.create({
    data: {
      skillId: skill.id, version: nextVersion,
      whenToApply: input.whenToApply ?? latest?.whenToApply ?? "",
      requiredInputsJson: latest?.requiredInputsJson ?? "[]",
      procedureJson: JSON.stringify(input.procedure ?? safeJson(latest?.procedureJson ?? "[]", [])),
      riskConditionsJson: JSON.stringify(input.riskConditions ?? safeJson(latest?.riskConditionsJson ?? "[]", [])),
      evidenceJson: JSON.stringify(input.evidence ?? []),
      limitations: input.limitations ?? latest?.limitations ?? null,
      validationStatus: "DRAFT",
      changeSummary: summary.text,
      sourceLessonIdsJson: JSON.stringify(input.sourceLessonIds ?? []),
    },
  });
  await audit(input.actor ?? "AGENT:SKILLS_CURATOR", "TRADING_SKILL_PROPOSED", "TradingSkillVersion", draft.id,
    `${skill.slug} v${nextVersion} proposed: ${summary.text}`, { sourceLessonIds: input.sourceLessonIds ?? [] });
  return { ok: true as const, version: draft, requiresOwnerApproval: true };
}

/** Owner-only activation. Risk-related skills need an explicit confirmation. */
export async function activateSkillVersion(skillId: string, version: number, actor: string, confirmToken?: string) {
  const skill = await db.tradingSkill.findUnique({ where: { id: skillId } });
  if (!skill) return { ok: false as const, error: "SKILL_NOT_FOUND" };
  if (!["OWNER_WEB", "OWNER_TELEGRAM"].includes(actor)) {
    return { ok: false as const, error: "HUMAN_APPROVAL_REQUIRED", detail: "only the owner may activate a skill version" };
  }
  const v = await db.tradingSkillVersion.findUnique({ where: { skillId_version: { skillId, version } } });
  if (!v) return { ok: false as const, error: "VERSION_NOT_FOUND" };
  if (v.validationStatus === "REJECTED") return { ok: false as const, error: "VERSION_REJECTED" };
  if (skill.riskRelated && confirmToken !== "APPROVE") {
    return { ok: false as const, error: "RISK_CONFIRMATION_REQUIRED",
             detail: "risk-related skill activation requires an explicit confirmation token" };
  }
  const updated = await db.tradingSkillVersion.update({
    where: { id: v.id },
    data: { validationStatus: "VALIDATED", approvedBy: actor, approvedAt: new Date() },
  });
  await db.tradingSkill.update({ where: { id: skillId }, data: { currentVersion: version, status: "ACTIVE" } });
  await audit(actor, "TRADING_SKILL_ACTIVATED", "TradingSkill", skillId,
    `${skill.slug} v${version} activated`, { previousVersion: skill.currentVersion });
  return { ok: true as const, skill: { ...skill, currentVersion: version }, version: updated,
           note: "activation changes procedural knowledge only; deterministic risk limits are untouched" };
}

export async function rollbackSkill(skillId: string, toVersion: number, actor: string) {
  const skill = await db.tradingSkill.findUnique({ where: { id: skillId } });
  if (!skill) return { ok: false as const, error: "SKILL_NOT_FOUND" };
  if (!["OWNER_WEB", "OWNER_TELEGRAM"].includes(actor)) return { ok: false as const, error: "HUMAN_APPROVAL_REQUIRED" };
  const v = await db.tradingSkillVersion.findUnique({ where: { skillId_version: { skillId, version: toVersion } } });
  if (!v) return { ok: false as const, error: "VERSION_NOT_FOUND" };
  if (toVersion === skill.currentVersion) return { ok: false as const, error: "ALREADY_CURRENT" };
  await db.tradingSkill.update({ where: { id: skillId }, data: { currentVersion: toVersion } });
  await audit(actor, "TRADING_SKILL_ROLLED_BACK", "TradingSkill", skillId,
    `${skill.slug} rolled back v${skill.currentVersion} → v${toVersion}`, { from: skill.currentVersion, to: toVersion });
  return { ok: true as const, currentVersion: toVersion };
}

/**
 * Curator pass: when VERIFIED lessons exist for a category and no draft cites
 * them yet, propose ONE consolidated draft update. Never activates anything.
 */
const LESSON_CATEGORY_HINT: Array<{ category: string; slug: string; match: RegExp }> = [
  { category: "SETUP", slug: "breakout-trading", match: /breakout/i },
  { category: "SETUP", slug: "mean-reversion", match: /reversion|pullback/i },
  { category: "RISK", slug: "stop-loss-management", match: /stop/i },
  { category: "EXIT", slug: "take-profit-management", match: /exit|target|trail/i },
  { category: "EXECUTION", slug: "execution-quality", match: /slippage|execution|cost/i },
  { category: "REGIME", slug: "market-regime-analysis", match: /regime|breadth/i },
  { category: "RISK", slug: "position-sizing", match: /sizing|position size/i },
];

export async function reviewLessonsForSkillUpdates(limit = 40) {
  const lessons = await db.learningLesson.findMany({
    where: { status: { in: ["VERIFIED", "ACTIVE"] }, confidence: { gte: 0.1 } },
    orderBy: { confidence: "desc" }, take: limit,
  });
  const proposals: any[] = [];
  const skipped: string[] = [];
  for (const l of lessons) {
    const hint = LESSON_CATEGORY_HINT.find((h) => h.match.test(`${l.title} ${l.statement}`));
    if (!hint) { skipped.push(`${l.title}: no category hint`); continue; }
    const skill = await db.tradingSkill.findUnique({ where: { slug: hint.slug } });
    if (!skill) { skipped.push(`${hint.slug}: missing skill`); continue; }
    const drafts = await db.tradingSkillVersion.findMany({ where: { skillId: skill.id, validationStatus: "DRAFT" } });
    const alreadyCited = drafts.some((d) => safeJson<string[]>(d.sourceLessonIdsJson, []).includes(l.id));
    if (alreadyCited) { skipped.push(`${hint.slug}: lesson already in a draft`); continue; }
    const res = await proposeSkillUpdate({
      slug: hint.slug,
      changeSummary: `Incorporate verified finding: ${l.statement}`,
      procedure: undefined,
      limitations: l.limitations ?? undefined,
      sourceLessonIds: [l.id],
      evidence: [{ lessonId: l.id, confidence: l.confidence, evidenceCount: l.evidenceCount, regime: l.regime }],
      actor: "AGENT:SKILLS_CURATOR",
    });
    if (res.ok) proposals.push({ slug: hint.slug, version: res.version.version, lessonId: l.id });
  }
  return { lessonsReviewed: lessons.length, proposals, skipped, note: "drafts only — owner approval required to activate" };
}
