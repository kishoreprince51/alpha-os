/**
 * Alpha 3.0 migration — idempotent. Extends the office to the 19-department
 * company: seeds Department rows, AgentProfiles for every roster role,
 * BudgetConfig singleton, the 15 initial GitHub research repositories, and
 * the baseline capability skills (what is ACTUALLY integrated today — never
 * claimed beyond what exists). Run: bun run scripts/migrate_alpha3.ts
 */
import { db, dbBoot, withSqliteRetry } from "@/lib/db";
import { DEPARTMENTS, DEPT_SEQ, ROSTER } from "@/lib/office/roster";

const INITIAL_REPOS: Array<{ url: string; full: string; desc: string }> = [
  { url: "https://github.com/TauricResearch/TradingAgents", full: "TauricResearch/TradingAgents", desc: "Multi-agent LLM trading research framework" },
  { url: "https://github.com/OpenBB-finance/OpenBB", full: "OpenBB-finance/OpenBB", desc: "Open-source investment research platform" },
  { url: "https://github.com/AI4Finance-Foundation/FinRobot", full: "AI4Finance-Foundation/FinRobot", desc: "AI agent platform for financial applications" },
  { url: "https://github.com/AI4Finance-Foundation/FinGPT", full: "AI4Finance-Foundation/FinGPT", desc: "FinLLMs and RAG for finance" },
  { url: "https://github.com/microsoft/qlib", full: "microsoft/qlib", desc: "Quantitative investment platform" },
  { url: "https://github.com/polakowo/vectorbt", full: "polakowo/vectorbt", desc: "Vectorised backtesting" },
  { url: "https://github.com/kernc/backtesting.py", full: "kernc/backtesting.py", desc: "Backtesting library" },
  { url: "https://github.com/QuantConnect/Lean", full: "QuantConnect/Lean", desc: "Algorithmic trading engine" },
  { url: "https://github.com/nautechsystems/nautilus_trader", full: "nautechsystems/nautilus_trader", desc: "High-performance algorithmic trading platform" },
  { url: "https://github.com/lballabio/QuantLib", full: "lballabio/QuantLib", desc: "Quantitative finance library" },
  { url: "https://github.com/ranaroussi/yfinance", full: "ranaroussi/yfinance", desc: "Yahoo Finance market data downloader" },
  { url: "https://github.com/ranaroussi/quantstats", full: "ranaroussi/quantstats", desc: "Portfolio analytics library" },
  { url: "https://github.com/langfuse/langfuse", full: "langfuse/langfuse", desc: "LLM observability platform" },
  { url: "https://github.com/LLMQuant/skills", full: "LLMQuant/skills", desc: "Quant + LLM skill collection" },
  { url: "https://github.com/orangejustin/awesome-agentic-trading", full: "orangejustin/awesome-agentic-trading", desc: "Curated agentic trading resources" },
];

/** Baseline capabilities that are REALLY integrated in this codebase today.
 *  Each maps to real code, not aspirations — the skills registry starts honest. */
const BASELINE_SKILLS: Array<{
  slug: string; name: string; category: string; kind: string; description: string;
  deptKeys: string[]; agentRoles: string[]; sourceUrl: string | null;
}> = [
  { slug: "deterministic-indicators-suite", name: "Deterministic Indicators Suite", category: "TECHNICAL_INDICATORS", kind: "SOURCE_CODE", description: "RSI, MACD, EMA/SMA, VWAP, Bollinger, Supertrend, ADX, multi-timeframe confluence — computed by the local Python engine (engine/alpha/indicators.py).", deptKeys: ["TECH_RESEARCH"], agentRoles: ["TECHNICAL_ANALYST", "PRICE_ACTION_ANALYST"], sourceUrl: null },
  { slug: "statistical-ensemble-quant", name: "Statistical Ensemble Quant Models", category: "QUANT_MODELLING", kind: "SOURCE_CODE", description: "Logistic regression / random forest / GBM ensemble with walk-forward evaluation and honest NO_EDGE reporting (engine/alpha/quant.py).", deptKeys: ["QUANT_RESEARCH"], agentRoles: ["QUANT_ANALYST"], sourceUrl: null },
  { slug: "kronos-forecast-surrogate", name: "Kronos Forecasting (statistical surrogate)", category: "FORECASTING", kind: "SOURCE_CODE", description: "OHLCV scenario forecasting with uncertainty bands, validated against a random-walk baseline (engine/alpha/kronos.py).", deptKeys: ["QUANT_RESEARCH", "AI_RESEARCH"], agentRoles: ["KRONOS_SPECIALIST", "MODEL_DRIFT_ANALYST"], sourceUrl: null },
  { slug: "options-chain-analytics", name: "Options Chain Analytics", category: "OPTIONS_ANALYTICS", kind: "SOURCE_CODE", description: "Option chains, OI/change-OI, PCR, IV, Greeks, expiry/rollover, liquidity gates, payoff structures (engine/alpha/fno.py).", deptKeys: ["FNO_RESEARCH"], agentRoles: ["FNO_SPECIALIST"], sourceUrl: null },
  { slug: "risk-engine-position-sizing", name: "Risk Engine & Position Sizing", category: "POSITION_SIZING", kind: "SOURCE_CODE", description: "Deterministic position sizing, max-loss, exposure/concentration limits, consecutive-loss halts, kill switch (engine/alpha/risk.py).", deptKeys: ["RISK_MGMT"], agentRoles: ["RISK_MANAGER"], sourceUrl: null },
  { slug: "yahoo-unofficial-quotes", name: "Yahoo Unofficial Quotes Adapter", category: "MARKET_DATA", kind: "SOURCE_CODE", description: "Unofficial Yahoo Finance daily-quote adapter, always labelled UNOFFICIAL, with rate-limit handling (engine/alpha/yahoo.py).", deptKeys: ["DATA_ENG", "MARKET_INTEL"], agentRoles: ["API_INTEGRATION_AGENT", "MARKET_ANALYST"], sourceUrl: "https://github.com/ranaroussi/yfinance" },
  { slug: "durable-workflow-engine", name: "Durable Workflow Engine", category: "AGENT_ORCHESTRATION", kind: "SOURCE_CODE", description: "SQLite-backed durable workflows: checkpointed steps, leases, retries, idempotency keys, dead-lettering (src/lib/workflow/engine.ts).", deptKeys: ["EXEC", "KNOWLEDGE_QA"], agentRoles: ["OPERATIONS_MANAGER", "QA_AGENT"], sourceUrl: null },
  { slug: "llm-committee-debate", name: "LLM Committee Debate Layer", category: "AGENT_ORCHESTRATION", kind: "SOURCE_CODE", description: "Grounded LLM debate narratives for bull/bear/red-team/master roles with strict JSON + evidence grounding and template fallback (src/lib/llm.ts, src/lib/orchestrator.ts).", deptKeys: ["PORTFOLIO", "KNOWLEDGE_QA"], agentRoles: ["BULL_RESEARCHER", "BEAR_RESEARCHER", "RED_TEAM", "MASTER_MANAGER"], sourceUrl: null },
  { slug: "paper-trading-simulator", name: "Paper Trading Simulator", category: "BACKTESTING", kind: "SOURCE_CODE", description: "Simulated orders/positions with transaction-cost and slippage modelling, forensic trade journal (engine/alpha/paper.py).", deptKeys: ["BACKTESTING"], agentRoles: ["BACKTEST_ENGINEER", "SIMULATION_MANAGER"], sourceUrl: null },
  { slug: "data-validation-gates", name: "Data Validation & Freshness Gates", category: "DATA_VALIDATION", kind: "SOURCE_CODE", description: "Shared validation: bar freshness, provider status, stale-data veto, LIVE/DELAYED/MOCK/STALE/UNAVAILABLE labelling (shared across departments).", deptKeys: ["DATA_ENG", "QUANT_RESEARCH", "BACKTESTING"], agentRoles: ["DATA_VALIDATION_AGENT", "QUANT_ANALYST", "BACKTEST_ENGINEER"], sourceUrl: null },
];

async function main() {
  // Single controlled init: PRAGMAs + WAL + FTS before any migration write.
  await dbBoot().catch((e) => { console.error("[migrate] dbBoot failed:", e?.message ?? e); process.exit(1); });
  // 1. Departments (19) — idempotent upserts
  for (const { key, manager } of DEPT_SEQ) {
    const d = DEPARTMENTS[key];
    await db.department.upsert({
      where: { id: key },
      create: { id: key, seq: DEPT_SEQ.findIndex((x) => x.key === key) + 1, label: d.label, sign: d.sign, managerRole: manager, blurb: d.blurb, room: d.room },
      update: { label: d.label, sign: d.sign, managerRole: manager, blurb: d.blurb, room: d.room },
    });
  }
  console.log(`Departments: ${DEPT_SEQ.length} ensured`);

  // 2. Agent profiles for every roster role (existing rows untouched).
  //    The legacy seed's SKEPTIC_AUDITOR role is absorbed into RED_TEAM
  //    (same grounding-audit charter, one seat) — its profile row is removed
  //    so the leaderboard reflects the real roster exactly.
  for (const r of ROSTER) {
    await db.agentProfile.upsert({
      where: { role: r.role },
      create: {
        role: r.role, name: `${r.name} — ${r.title}`,
        description: `${r.title} in ${DEPARTMENTS[r.dept].label}. ${DEPARTMENTS[r.dept].blurb} Reports to the CEO; activity is always derived from real backend tasks.`,
        weight: 1,
      },
      update: {},
    });
  }
  const absorbed = await db.agentProfile.deleteMany({ where: { role: "SKEPTIC_AUDITOR" } });
  if (absorbed.count) console.log(`Legacy SKEPTIC_AUDITOR profile absorbed into RED_TEAM (${absorbed.count} row removed)`);
  console.log(`Agent profiles: ${await db.agentProfile.count()} (${ROSTER.length} roster roles)`);

  // 3. Budget singleton (owner-editable; software test values, per prompt §10)
  await db.budgetConfig.upsert({
    where: { id: "singleton" },
    create: {
      id: "singleton",
      totalCapital: 5000, dailyDeployable: 5000, maxUtilisationPct: 80,
      maxDailyLoss: 100, maxRiskPerPosition: 50, maxConcurrentPositions: 2,
      sectorLimitsJson: JSON.stringify({ default: 50 }),
      allowedSegmentsJson: JSON.stringify(["NSE_CASH"]),
      intradayTimeframe: "5m", costBpsPerSide: 5, slippageBpsPerSide: 8,
    },
    update: {},
  });
  console.log("Budget config singleton ensured (₹5,000 / ₹100 daily loss / 2 positions — test values)");

  // 4. The 15 initial GitHub research repositories (candidates, NOT dependencies)
  for (const r of INITIAL_REPOS) {
    await db.skillSourceRepo.upsert({
      where: { url: r.url },
      create: { url: r.url, fullName: r.full, description: r.desc, initial: true, classification: "CANDIDATE" },
      update: {},
    });
  }
  console.log(`Skill source repos: ${await db.skillSourceRepo.count()} (15 initial candidates)`);

  // 5. Baseline integrated skills — the registry starts honest
  for (const s of BASELINE_SKILLS) {
    await db.skillRecord.upsert({
      where: { slug: s.slug },
      create: {
        slug: s.slug, name: s.name, category: s.category, kind: s.kind,
        description: s.description, deptKeys: JSON.stringify(s.deptKeys),
        agentRoles: JSON.stringify(s.agentRoles), sourceUrl: s.sourceUrl,
        status: "INTEGRATED", version: "v1", licence: "MIT (in-repo)",
        qualityScore: null, // scored by the Evaluation agent on its first run
      },
      update: {},
    });
    const rec = await db.skillRecord.findUnique({ where: { slug: s.slug } });
    if (rec) {
      for (const role of s.agentRoles) {
        const existing = await db.skillAssignment.findFirst({ where: { skillId: rec.id, agentRole: role } });
        if (!existing) {
          await db.skillAssignment.create({
            data: { skillId: rec.id, agentRole: role, deptKey: s.deptKeys[0], version: "v1", status: "ACTIVE", shared: s.deptKeys.length > 1 },
          });
        }
      }
    }
  }
  console.log(`Baseline skills: ${await db.skillRecord.count()} integrated, ${await db.skillAssignment.count()} assignments`);

  // 6. Telegram singletons (new columns default safely)
  await db.telegramConfig.upsert({ where: { id: "singleton" }, create: { id: "singleton" }, update: {} });
  await db.schedulerState.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", bootAt: new Date(), phase: "BOOT" },
    update: {},
  });
  console.log("Scheduler + telegram singletons ensured.");
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
