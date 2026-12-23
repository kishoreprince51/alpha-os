/**
 * BOSS-LED ORGANISATION HIERARCHY (Alpha OS)
 *
 * Pure data + rules. This maps the target hierarchy onto EXISTING Alpha OS
 * modules, roster roles and departments — it does not create a second
 * orchestration framework. The existing committee workflow, decision engine,
 * risk engine, capital engine, paper execution, MCP server and scheduler stay
 * the working backbone.
 *
 * Authority rules encoded here:
 *  - Boss (CEO) is the only top-level controller and can delegate to any node.
 *  - Chief Trading Agent coordinates trading subordinates only.
 *  - Risk Management is INDEPENDENT: no node can bypass, remove or override it.
 *  - Execution places approved PAPER trades only; live stays disabled by default.
 *  - No agent may change the Boss-assigned trading budget (Capital Constitution).
 */
import "server-only";

export type OrgKind = "BOSS" | "CHIEF" | "SUBORDINATE" | "RISK" | "DATA" | "EXECUTION" | "SYSTEM";

export interface OrgNode {
  id: string;
  name: string;
  title: string;
  parent: string | null;
  department: string;
  kind: OrgKind;
  responsibilities: string[];
  allowedTools: string[];
  /** Existing Alpha OS roster roles mapped to this node (reuse, not duplication). */
  rosterRoles: string[];
  /** Existing department keys mapped to this node. */
  deptKeys: string[];
  /** Existing backend modules that genuinely implement this node's work. */
  existingModules: string[];
  canOverrideRisk: false;
  canChangeTradingBudget: false;
  canPlaceLiveOrders: boolean;
  canPlacePaperOrders: boolean;
  inputSchema: string;
  outputSchema: string;
}

const N = (n: Omit<OrgNode, "canOverrideRisk" | "canChangeTradingBudget" | "canPlaceLiveOrders" | "canPlacePaperOrders"> & { canPlacePaperOrders?: boolean; canPlaceLiveOrders?: boolean }): OrgNode => ({
  ...n,
  canOverrideRisk: false,
  canChangeTradingBudget: false,
  canPlaceLiveOrders: false,
  canPlacePaperOrders: n.canPlacePaperOrders ?? false,
});

export const ORG_NODES: OrgNode[] = [
  N({
    id: "BOSS", name: "Boss (CEO)", title: "Highest-level controller", parent: null, department: "EXEC", kind: "BOSS",
    responsibilities: [
      "Assign tasks to the Chief Trading Agent and every department.",
      "Review trading proposals, risk summaries and reports.",
      "Monitor system health and agent activity.",
      "Approve permitted administrative and strategy changes.",
      "Allocate the trading budget through the Capital Constitution (cannot override it to force a trade).",
    ],
    allowedTools: ["delegate", "review_decision", "allocate_capital", "owner_approvals", "reports"],
    rosterRoles: ["MASTER_MANAGER", "OPERATIONS_MANAGER", "EXECUTIVE_ASSISTANT"], deptKeys: ["EXEC"],
    existingModules: ["src/lib/chief/boss.ts", "src/lib/capital", "src/lib/approvals.ts", "src/lib/office/reports.ts"],
    inputSchema: "BossInstruction { targetId, objective, symbol?, priority? }",
    outputSchema: "EmployeeAssignment + delegation trace",
  }),
  N({
    id: "CHIEF_TRADING_AGENT", name: "Chief Trading Agent", title: "Chief Trading Intelligence", parent: "BOSS", department: "EXEC", kind: "CHIEF",
    responsibilities: [
      "Receive capital, risk allowance and market intelligence before candidate generation.",
      "Coordinate Market Research, Strategy Research, Options Trading, QuantDinger, ML Intelligence, Backtesting and Portfolio agents.",
      "Evaluate every candidate with the Jev-style structured decision workflow and compare against WAIT / NO TRADE.",
      "Send every proposed decision to the independent Risk Management Agent; never override its verdict.",
      "Forward risk-approved paper instructions to the Execution Agent (paper only).",
      "Record the decision, outcome and quality, and report to Boss.",
    ],
    allowedTools: ["decision_engine", "candidate_comparison", "options_analytics", "learning_memory", "capital_check", "paper_order_request"],
    rosterRoles: ["MASTER_MANAGER", "QUANT_ANALYST", "FNO_SPECIALIST"], deptKeys: ["EXEC", "PORTFOLIO"],
    existingModules: ["src/lib/chief", "src/lib/decision.ts", "src/lib/orchestrator.ts", "src/lib/capital"],
    inputSchema: "ChiefDecisionRequest { symbol, question?, timeframe?, provider?, executePaper? }",
    outputSchema: "ChiefDecision v1 (structured schema)",
  }),
  N({
    id: "MARKET_RESEARCH_AGENT", name: "Market Research Agent", title: "Market intelligence & trend research", parent: "CHIEF_TRADING_AGENT", department: "MARKET_INTEL", kind: "SUBORDINATE",
    responsibilities: ["Analyse labelled market data, trend, momentum, volatility and regime for the instrument."],
    allowedTools: ["get_bars", "get_indicators", "regime_classify", "get_quote"],
    rosterRoles: ["MARKET_ANALYST", "TECHNICAL_ANALYST", "NEWS_ANALYST", "MARKET_INTEL_MANAGER"], deptKeys: ["MARKET_INTEL", "TECH_RESEARCH"],
    existingModules: ["src/lib/decision.ts", "src/lib/orchestrator.ts (STEP_ANALYSTS)", "src/lib/prices.ts"],
    inputSchema: "{ symbol, bars, labeledPrice }", outputSchema: "subordinate report { status, findings, dataSource, label }",
  }),
  N({
    id: "STRATEGY_RESEARCH_AGENT", name: "Strategy Research Agent", title: "Strategy signals & validation", parent: "CHIEF_TRADING_AGENT", department: "STRATEGY_RESEARCH", kind: "SUBORDINATE",
    responsibilities: ["Provide strategy signals, entry methods and validation status for candidates."],
    allowedTools: ["decision_evaluate", "strategy_registry", "walk_forward"],
    rosterRoles: ["STRATEGY_MANAGER", "MOMENTUM_ANALYST", "MEAN_REVERSION_ANALYST", "VALIDATION_MANAGER"], deptKeys: ["STRATEGY_RESEARCH", "STRATEGY_VALIDATION"],
    existingModules: ["engine/alpha/strategy_registry.py", "engine/alpha/trade_decision", "src/lib/orchestrator.ts"],
    inputSchema: "{ symbol, bars, marketContext }", outputSchema: "strategy signals + validation status",
  }),
  N({
    id: "OPTIONS_TRADING_AGENT", name: "Options Trading Agent", title: "Options analytics & multi-leg specialist", parent: "CHIEF_TRADING_AGENT", department: "FNO_RESEARCH", kind: "SUBORDINATE",
    responsibilities: [
      "Analyse option chain, strikes, premiums, IV, Greeks, OI, bid-ask and liquidity.",
      "Build capped-risk multi-leg candidates (long call/put, bull call spread, bear put spread).",
      "Compute payoff, breakevens, max profit and max loss with the deterministic engine.",
    ],
    allowedTools: ["mock_chain", "fno.chain_metrics", "fno.liquidity", "fno.payoff", "fno.greeks", "fno.greeks_portfolio", "fno.margin", "fno.strategy", "fno.iv_stats"],
    rosterRoles: ["FNO_SPECIALIST", "DERIVATIVES_MANAGER", "FNO_DATA_AGENT"], deptKeys: ["FNO_RESEARCH"],
    existingModules: ["engine/alpha/fno.py", "engine/alpha/trade_decision/fno_strategy.py", "src/app/api/fno/route.ts"],
    inputSchema: "{ symbol, spot, hasFno, lotSize }", outputSchema: "options candidate + chain analytics (labelled MOCK when mock.chain is used)",
  }),
  N({
    id: "QUANTDINGER_AGENT", name: "QuantDinger Agent", title: "Quant strategy & indicator inventory", parent: "CHIEF_TRADING_AGENT", department: "QUANT_RESEARCH", kind: "SUBORDINATE",
    responsibilities: ["Expose the existing QuantDinger strategy/indicator inventory and validation state; never claim untested components are available."],
    allowedTools: ["quantdinger_registry", "indicator_registry", "factor_lab"],
    rosterRoles: ["QUANT_ANALYST", "QUANT_MANAGER", "QUANT_ANALYST"], deptKeys: ["QUANT_RESEARCH"],
    existingModules: ["engine/alpha/quantdinger_adapter.py", "docs/QUANTDINGER_*"],
    inputSchema: "{ symbol, timeframe }", outputSchema: "inventory status report",
  }),
  N({
    id: "ML_INTELLIGENCE_AGENT", name: "ML Intelligence Agent", title: "Model research & evaluation", parent: "CHIEF_TRADING_AGENT", department: "AI_RESEARCH", kind: "SUBORDINATE",
    responsibilities: ["Report validated model versions and metrics only; unvalidated predictions are never treated as probabilities."],
    allowedTools: ["model_registry", "quant.predict", "kronos.forecast", "learning.predict"],
    rosterRoles: ["AI_RESEARCH_MANAGER", "KRONOS_SPECIALIST", "MODEL_DRIFT_ANALYST"], deptKeys: ["AI_RESEARCH"],
    existingModules: ["src/lib/learning", "engine/alpha/model_registry.py", "engine/alpha/learning"],
    inputSchema: "{ symbol, bars }", outputSchema: "model evidence { modelRun, validation metrics }",
  }),
  N({
    id: "BACKTESTING_AGENT", name: "Backtesting Agent", title: "Historical & walk-forward validation", parent: "CHIEF_TRADING_AGENT", department: "BACKTESTING", kind: "SUBORDINATE",
    responsibilities: ["Validate strategies with costs, slippage and out-of-sample checks; report drawdown/Sharpe/expectancy honestly."],
    allowedTools: ["backtest.run", "backtest.portfolio", "quant.walk_forward", "learning.experiment"],
    rosterRoles: ["BACKTEST_ENGINEER", "WALK_FORWARD_ANALYST", "SIMULATION_MANAGER"], deptKeys: ["BACKTESTING", "STRATEGY_VALIDATION"],
    existingModules: ["engine/alpha/backtest.py", "src/app/api/backtest/route.ts", "src/lib/review"],
    inputSchema: "{ symbol, strategy, bars }", outputSchema: "backtest metrics + robustness flags",
  }),
  N({
    id: "PORTFOLIO_AGENT", name: "Portfolio Agent", title: "Exposure & capital fit", parent: "CHIEF_TRADING_AGENT", department: "PORTFOLIO", kind: "SUBORDINATE",
    responsibilities: ["Check candidate fit against current positions, gross exposure and the Boss-assigned capital budget."],
    allowedTools: ["capital_check", "risk.portfolio", "decision.exposure"],
    rosterRoles: ["PORTFOLIO_MANAGER"], deptKeys: ["PORTFOLIO"],
    existingModules: ["src/lib/capital", "engine/alpha/portfolio.py", "engine/alpha/trade_decision/portfolio_exposure.py"],
    inputSchema: "{ symbol, side, qty, price, stop }", outputSchema: "capital fit { required, exposure, maxLoss, fits }",
  }),
  N({
    id: "RISK_MANAGEMENT_AGENT", name: "Risk Management Agent", title: "Independent risk authority", parent: "BOSS", department: "RISK_MGMT", kind: "RISK",
    responsibilities: [
      "Independently approve, reject, restrict or reduce every proposed trade.",
      "Enforce position sizing, exposure, drawdown, margin, liquidity and capital limits.",
      "Cannot be bypassed or overridden by Boss, Chief Trading Agent or any other agent.",
      "May make limits stricter; can never increase the Boss-assigned trading budget.",
    ],
    allowedTools: ["risk.evaluate", "risk.halt_check", "capital_check", "kill_switch", "risk.portfolio"],
    rosterRoles: ["RISK_MANAGER", "COMPLIANCE_MANAGER"], deptKeys: ["RISK_MGMT"],
    existingModules: ["src/lib/risklib.ts", "src/lib/capital", "src/lib/office/ceo.ts (risk gates)"],
    inputSchema: "ProposedOrder { symbol, side, qty, entry, stop, target, instrumentClass, legs? }",
    outputSchema: "RiskVerdict { verdict: ALLOWED|BLOCKED|REDUCED, checks[], position_size, max_loss_estimate }",
  }),
  N({
    id: "DATA_INTELLIGENCE_AGENT", name: "Data Intelligence Agent", title: "Market data & indicator integrity", parent: "BOSS", department: "DATA_ENG", kind: "DATA",
    responsibilities: ["Provide labelled, entitlement-aware market data, option chains and indicators; report freshness and NO_TRADE conditions."],
    allowedTools: ["get_quote", "get_bars", "get_data_freshness", "get_provider_status"],
    rosterRoles: ["DATA_ENG_MANAGER", "DATA_VALIDATION_AGENT", "LIVE_MARKET_DATA_AGENT"], deptKeys: ["DATA_ENG", "MICROSTRUCTURE"],
    existingModules: ["src/lib/market-data", "src/lib/prices.ts", "src/app/api/mcp/market-data/route.ts"],
    inputSchema: "{ symbol, timeframe }", outputSchema: "labelled data + freshness",
  }),
  N({
    id: "NSE_BSE_MARKET_DATA_AGENT", name: "NSE/BSE Market Data Agent", title: "Exchange market data", parent: "DATA_INTELLIGENCE_AGENT", department: "DATA_ENG", kind: "DATA",
    responsibilities: ["Collect and label NSE/BSE quotes and bars (MOCK / UNOFFICIAL / verified feeds only)."],
    allowedTools: ["get_quote", "get_bars", "get_provider_status"],
    rosterRoles: ["API_INTEGRATION_AGENT", "DATA_SOURCE_DISCOVERY_AGENT"], deptKeys: ["DATA_ENG"],
    existingModules: ["src/lib/market-data", "engine/alpha/yahoo.py"],
    inputSchema: "{ symbols }", outputSchema: "market data records with provenance",
  }),
  N({
    id: "OPTIONS_CHAIN_AGENT", name: "Options Chain Agent", title: "Chain & derivatives data", parent: "DATA_INTELLIGENCE_AGENT", department: "DATA_ENG", kind: "DATA",
    responsibilities: ["Supply option chain data with explicit MOCK/REAL labels and freshness."],
    allowedTools: ["mock.chain", "fno.chain_metrics", "fno.liquidity"],
    rosterRoles: ["FNO_DATA_AGENT"], deptKeys: ["DATA_ENG"],
    existingModules: ["src/app/api/fno/route.ts", "engine/alpha/fno.py"],
    inputSchema: "{ symbol, spot }", outputSchema: "chain + metrics (labelled)",
  }),
  N({
    id: "INDICATOR_AGENT", name: "Indicator Agent", title: "Technical indicator computation", parent: "DATA_INTELLIGENCE_AGENT", department: "TECH_RESEARCH", kind: "DATA",
    responsibilities: ["Compute deterministic indicators from stored bars."],
    allowedTools: ["indicators", "confluence", "intraday.suite"],
    rosterRoles: ["TECHNICAL_ANALYST", "PRICE_ACTION_ANALYST"], deptKeys: ["TECH_RESEARCH"],
    existingModules: ["engine/alpha/indicators.py", "src/lib/orchestrator.ts"],
    inputSchema: "{ bars, timeframe }", outputSchema: "indicator snapshot",
  }),
  N({
    id: "EXECUTION_AGENT", name: "Execution Agent", title: "Order execution", parent: "BOSS", department: "EXEC", kind: "EXECUTION",
    responsibilities: ["Execute only risk-approved orders; paper trading by default; live disabled until separately configured and authorized."],
    allowedTools: ["paper_order", "paper_cancel", "paper_exit", "capital_reservation"],
    rosterRoles: ["OPERATIONS_MANAGER"], deptKeys: ["EXEC"],
    existingModules: ["src/lib/paper-orders.ts", "src/lib/paper.ts"],
    inputSchema: "ApprovedOrder { symbol, side, qty, orderType, stopLossPrice?, targetPrice? }",
    outputSchema: "PaperOrder result (simulated)",
    canPlacePaperOrders: true,
  }),
  N({
    id: "PAPER_TRADING_AGENT", name: "Paper Trading Agent", title: "Simulated execution", parent: "EXECUTION_AGENT", department: "EXEC", kind: "EXECUTION",
    responsibilities: ["Run simulated fills, reservations, charges and ledger reconciliation."],
    allowedTools: ["placeOrder", "processPendingOrders", "exitPositionPartial", "reconcileCapital"],
    rosterRoles: ["OPERATIONS_MANAGER"], deptKeys: ["EXEC", "PORTFOLIO"],
    existingModules: ["src/lib/paper-orders.ts", "src/lib/paper.ts", "src/lib/capital"],
    inputSchema: "PlaceOrderInput", outputSchema: "PaperOrder / PaperFill (SIMULATED)",
    canPlacePaperOrders: true,
  }),
  N({
    id: "BROKER_INTEGRATION_AGENT", name: "Broker Integration Agent", title: "Broker connectivity", parent: "EXECUTION_AGENT", department: "DATA_ENG", kind: "EXECUTION",
    responsibilities: ["Verify live broker balances and connectivity. No live order path is enabled by default; live fails closed without verified balances."],
    allowedTools: ["verifyLiveBrokerBalance", "markLiveBrokerUnavailable"],
    rosterRoles: ["API_INTEGRATION_AGENT"], deptKeys: ["DATA_ENG"],
    existingModules: ["src/lib/capital (live account)", "src/app/api/capital/live/route.ts"],
    inputSchema: "{ availableCapital, source }", outputSchema: "verified broker state",
  }),
  N({
    id: "SYSTEM_MANAGEMENT_AGENT", name: "System Management Agent", title: "Platform operations", parent: "BOSS", department: "EXEC", kind: "SYSTEM",
    responsibilities: ["Manage MCP, skills, repository sync and monitoring; never place trades or change capital."],
    allowedTools: ["mcp_catalogue", "skills_manager", "repo_sync", "scheduler_status"],
    rosterRoles: ["OPERATIONS_MANAGER", "SKILLS_DEV_MANAGER"], deptKeys: ["EXEC", "SKILLS_LAB"],
    existingModules: ["src/lib/market-data/mcp.ts", "src/lib/skills", "src/lib/sync", "src/lib/office/scheduler.ts"],
    inputSchema: "{ task }", outputSchema: "system status",
  }),
  N({
    id: "MCP_MANAGER", name: "MCP Manager", title: "Read-only MCP tool surface", parent: "SYSTEM_MANAGEMENT_AGENT", department: "EXEC", kind: "SYSTEM",
    responsibilities: ["Expose read-only market-data MCP tools; refuse trading/capital mutations with TRADING_NOT_ALLOWED."],
    allowedTools: ["toolCatalogue", "invokeMcpTool"], rosterRoles: ["API_INTEGRATION_AGENT"], deptKeys: ["DATA_ENG"],
    existingModules: ["src/lib/market-data/mcp.ts", "src/app/api/mcp/market-data/route.ts"],
    inputSchema: "{ tool, args }", outputSchema: "McpResult (read-only)",
  }),
  N({
    id: "SKILLS_MANAGER", name: "Skills Manager", title: "Skills registry & upgrades", parent: "SYSTEM_MANAGEMENT_AGENT", department: "SKILLS_LAB", kind: "SYSTEM",
    responsibilities: ["Discover, evaluate and version skills; upgrades require owner approval."],
    allowedTools: ["skills_registry", "owner_approvals"], rosterRoles: ["SKILLS_DEV_MANAGER", "SKILL_TRAINER_AGENT"], deptKeys: ["SKILLS_LAB"],
    existingModules: ["src/lib/skills", "src/app/api/skills/route.ts"],
    inputSchema: "{ action }", outputSchema: "skills status",
  }),
  N({
    id: "REPOSITORY_SYNC_AGENT", name: "Repository Sync Agent", title: "Repository & research sync", parent: "SYSTEM_MANAGEMENT_AGENT", department: "SKILLS_LAB", kind: "SYSTEM",
    responsibilities: ["Sync research repositories and inventories; never deploy without approval."],
    allowedTools: ["repo_sync"], rosterRoles: ["GITHUB_DISCOVERY_AGENT"], deptKeys: ["SKILLS_LAB"],
    existingModules: ["src/lib/sync", "src/app/api/sync/route.ts"],
    inputSchema: "{ repo }", outputSchema: "sync status",
  }),
  N({
    id: "MONITORING_AGENT", name: "Monitoring Agent", title: "Health & audit monitoring", parent: "SYSTEM_MANAGEMENT_AGENT", department: "EXEC", kind: "SYSTEM",
    responsibilities: ["Track engine health, scheduler ticks, audit trail and system status."],
    allowedTools: ["health", "audit", "scheduler_status"], rosterRoles: ["QA_AGENT", "SECURITY_AUDITOR"], deptKeys: ["EXEC", "COMPLIANCE"],
    existingModules: ["src/app/api/health/route.ts", "src/lib/audit.ts", "src/lib/office/scheduler.ts"],
    inputSchema: "{}", outputSchema: "system health report",
  }),
];

const BY_ID = new Map(ORG_NODES.map((n) => [n.id, n]));

export function getOrgNode(id: string): OrgNode | null {
  return BY_ID.get(id) ?? null;
}

export function getChildren(parentId: string | null): OrgNode[] {
  return ORG_NODES.filter((n) => n.parent === parentId);
}

export function getAncestors(id: string): string[] {
  const out: string[] = [];
  let cur = getOrgNode(id);
  let guard = 0;
  while (cur?.parent && guard++ < 20) {
    out.push(cur.parent);
    cur = getOrgNode(cur.parent);
  }
  return out;
}

/** A node may delegate to itself or any node below it. Boss is the root and can
 * delegate to every node. Delegation never grants risk override or budget rights. */
export function canDelegate(fromId: string, toId: string): boolean {
  if (fromId === toId) return true;
  if (!getOrgNode(fromId) || !getOrgNode(toId)) return false;
  return getAncestors(toId).includes(fromId);
}

/** Only Boss can delegate across departments (to its direct reports). */
export function delegationTrace(fromId: string, toId: string): string[] {
  const chain = [toId, ...getAncestors(toId)];
  const idx = chain.indexOf(fromId);
  return (idx >= 0 ? chain.slice(0, idx + 1) : [fromId, toId]).reverse();
}

export function getHierarchyTree() {
  const build = (parentId: string | null): any[] => getChildren(parentId).map((n) => ({
    id: n.id, name: n.name, title: n.title, kind: n.kind, department: n.department,
    reportsTo: n.parent, responsibilities: n.responsibilities, allowedTools: n.allowedTools,
    rosterRoles: n.rosterRoles, deptKeys: n.deptKeys, existingModules: n.existingModules,
    canOverrideRisk: n.canOverrideRisk, canChangeTradingBudget: n.canChangeTradingBudget,
    canPlacePaperOrders: n.canPlacePaperOrders, canPlaceLiveOrders: n.canPlaceLiveOrders,
    inputSchema: n.inputSchema, outputSchema: n.outputSchema,
    children: build(n.id),
  }));
  return build(null);
}

export function validateHierarchy(): { ok: boolean; issues: string[]; nodeCount: number; roots: string[] } {
  const issues: string[] = [];
  const roots = ORG_NODES.filter((n) => n.parent === null);
  if (roots.length !== 1) issues.push(`expected exactly one root, found ${roots.length}`);
  if (roots[0]?.id !== "BOSS") issues.push("root node must be BOSS");
  const chief = getOrgNode("CHIEF_TRADING_AGENT");
  if (!chief) issues.push("CHIEF_TRADING_AGENT missing");
  else if (chief.parent !== "BOSS") issues.push("CHIEF_TRADING_AGENT must report to BOSS");
  const requiredChiefChildren = [
    "MARKET_RESEARCH_AGENT", "STRATEGY_RESEARCH_AGENT", "OPTIONS_TRADING_AGENT",
    "QUANTDINGER_AGENT", "ML_INTELLIGENCE_AGENT", "BACKTESTING_AGENT", "PORTFOLIO_AGENT",
  ];
  for (const id of requiredChiefChildren) {
    const n = getOrgNode(id);
    if (!n) issues.push(`${id} missing`);
    else if (n.parent !== "CHIEF_TRADING_AGENT") issues.push(`${id} must report to CHIEF_TRADING_AGENT`);
  }
  const risk = getOrgNode("RISK_MANAGEMENT_AGENT");
  if (!risk) issues.push("RISK_MANAGEMENT_AGENT missing");
  else {
    if (risk.parent !== "BOSS") issues.push("RISK_MANAGEMENT_AGENT must report to BOSS (independent of Chief Trading Agent)");
    if (risk.canOverrideRisk !== false || risk.canChangeTradingBudget !== false) issues.push("risk node authority flags invalid");
  }
  const exec = getOrgNode("EXECUTION_AGENT");
  if (!exec || exec.parent !== "BOSS") issues.push("EXECUTION_AGENT must report to BOSS");
  for (const n of ORG_NODES) {
    if (n.parent !== null && !BY_ID.has(n.parent)) issues.push(`${n.id} has unknown parent ${n.parent}`);
    if (n.id !== "BOSS" && n.canOverrideRisk !== false) issues.push(`${n.id} must not be able to override risk`);
    if (n.id !== "BOSS" && n.canChangeTradingBudget !== false) issues.push(`${n.id} must not be able to change the trading budget`);
    if (n.canPlaceLiveOrders !== false) issues.push(`${n.id} must not have live order authority by default`);
  }
  if (chief && chief.canOverrideRisk !== false) issues.push("chief must not override risk");
  return { ok: issues.length === 0, issues, nodeCount: ORG_NODES.length, roots: roots.map((r) => r.id) };
}

/** Roles that must always exist in the risk path — used by tests and audits. */
export function relatesToRisk(nodeId: string): boolean {
  return nodeId === "RISK_MANAGEMENT_AGENT" || getAncestors(nodeId).includes("RISK_MANAGEMENT_AGENT");
}
