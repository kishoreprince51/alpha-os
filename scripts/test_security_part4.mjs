process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || "none";

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-security.db");
  process.exit(1);
}

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail = "") {
  if (cond) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; failures.push(`${name}${detail ? ` — ${detail}` : ""}`); console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`); }
}
function section(title) { console.log(`\n── ${title}`); }

const { db } = await import("../src/lib/db.ts");
const tp = await import("../src/lib/agents/tool-permissions.ts");
const re = await import("../src/lib/agents/registry-enhanced.ts");
const broker = await import("../src/lib/broker/adapter.ts");

/* ── clean test agents ──────────────────────────────────────────────── */
for (const role of ["TEST_RESEARCH_AGENT", "TEST_RESTRICTED_AGENT", "TEST_SECRET_AGENT", "TEST_OBJECT_AGENT"]) {
  await db.agentPermission.deleteMany({ where: { agentRole: role } });
  await db.agentRegistry.deleteMany({ where: { role } });
}

section("Tool permission — array shape (enhanced seed)");
{
  await db.agentRegistry.create({
    data: {
      role: "TEST_RESEARCH_AGENT", name: "Test Research", title: "T", department: "MARKET_INTEL",
      capabilities: JSON.stringify(["regime_analysis"]),
      permissions: JSON.stringify({ research: ["read"], trade_execution: ["deny"], secret_access: ["deny"] }),
      status: "ACTIVE",
    },
  });
  const okRead = await tp.canAgentInvokeTool("TEST_RESEARCH_AGENT", "market_data_retrieve");
  check("research/read tool allowed", okRead.allowed === true, JSON.stringify(okRead));
  const denyTrade = await tp.canAgentInvokeTool("TEST_RESEARCH_AGENT", "trade_approval");
  check("trade tool denied by deny permission", denyTrade.allowed === false, JSON.stringify(denyTrade));
  const denySecret = await tp.canAgentInvokeTool("TEST_RESEARCH_AGENT", "secret_access");
  check("secret_access always denied", denySecret.allowed === false, JSON.stringify(denySecret));
}

section("Tool permission — object shape (legacy seed)");
{
  await db.agentRegistry.create({
    data: {
      role: "TEST_OBJECT_AGENT", name: "Test Object", title: "T", department: "MARKET_INTEL",
      capabilities: JSON.stringify([]),
      permissions: JSON.stringify({ research: { read: true }, analysis: { execute: true } }),
      status: "ACTIVE",
    },
  });
  const okRead = await tp.canAgentInvokeTool("TEST_OBJECT_AGENT", "market_data_retrieve");
  check("object read allowed", okRead.allowed === true, JSON.stringify(okRead));
  const okAnalysis = await tp.canAgentInvokeTool("TEST_OBJECT_AGENT", "financial_analysis");
  check("execute implies read on analysis", okAnalysis.allowed === true, JSON.stringify(okAnalysis));
  const denyExec = await tp.canAgentInvokeTool("TEST_OBJECT_AGENT", "historical_calculation");
  check("execute tool not allowed without execute grant", denyExec.allowed === false, JSON.stringify(denyExec));
}

section("Restricted tool requires explicit grant");
{
  await db.agentRegistry.create({
    data: {
      role: "TEST_RESTRICTED_AGENT", name: "Test Restricted", title: "T", department: "RISK",
      capabilities: JSON.stringify([]),
      permissions: JSON.stringify({ trade_execution: ["high_impact"] }),
      status: "ACTIVE",
    },
  });
  const before = await tp.canAgentInvokeTool("TEST_RESTRICTED_AGENT", "trade_approval");
  check("trade_approval denied without explicit grant", before.allowed === false, JSON.stringify(before));
  await db.agentPermission.create({
    data: { agentRole: "TEST_RESTRICTED_AGENT", permission: "trade_approval", granted: true },
  });
  const after = await tp.canAgentInvokeTool("TEST_RESTRICTED_AGENT", "trade_approval");
  check("trade_approval allowed with explicit grant", after.allowed === true, JSON.stringify(after));
}

section("Secret access cannot be granted even explicitly");
{
  await db.agentRegistry.create({
    data: {
      role: "TEST_SECRET_AGENT", name: "Test Secret", title: "T", department: "ADMIN",
      capabilities: JSON.stringify([]),
      permissions: JSON.stringify({ secret_access: ["high_impact"] }),
      status: "ACTIVE",
    },
  });
  await db.agentPermission.create({
    data: { agentRole: "TEST_SECRET_AGENT", permission: "secret_access", granted: true },
  });
  const res = await tp.canAgentInvokeTool("TEST_SECRET_AGENT", "secret_access");
  check("secret_access denied despite grant", res.allowed === false, JSON.stringify(res));
}

section("Enhanced permission check (no throw, correct result)");
{
  const ok = await re.checkAgentToolPermission("TEST_RESEARCH_AGENT", "research", "read");
  check("enhanced check allows research/read", ok.allowed === true, JSON.stringify(ok));
  const no = await re.checkAgentToolPermission("TEST_RESEARCH_AGENT", "trade_execution", "high_impact");
  check("enhanced check denies trade_execution", no.allowed === false, JSON.stringify(no));
  const secret = await re.checkAgentToolPermission("TEST_RESEARCH_AGENT", "secret_access", "high_impact");
  check("enhanced check denies secret_access", secret.allowed === false, JSON.stringify(secret));
}

section("Live trading disabled by default / broker adapter");
{
  check("LIVE_TRADING_ENABLED is not true", process.env.LIVE_TRADING_ENABLED !== "true", String(process.env.LIVE_TRADING_ENABLED));
  check("ENABLE_LIVE_ORDER_EXECUTION is not true", process.env.ENABLE_LIVE_ORDER_EXECUTION !== "true", String(process.env.ENABLE_LIVE_ORDER_EXECUTION));
  const paper = broker.createBrokerAdapter("paper");
  check("paper adapter available (simulated only)", !!paper && paper.brokerId === "paper");
  const live = broker.createBrokerAdapter("zerodha");
  check("live broker adapter unavailable while live disabled", live === null);
  check("paper adapter cannot claim live support", paper?.supportsLive === false, String(paper?.supportsLive));
}

section("Audit log append-only via application modules");
{
  // There is no exported update/delete helper in src/lib/audit.ts.
  const auditMod = await import("../src/lib/audit.ts");
  check("audit module exports only append/redact", typeof auditMod.audit === "function" && typeof auditMod.redact === "function" && typeof auditMod.update === "undefined" && typeof auditMod.remove === "undefined");
  const before = await db.auditLog.count({ where: { action: "PART4_TEST_APPEND" } });
  await auditMod.audit("TEST", "PART4_TEST_APPEND", "TestEntity", "id-1", "append-only test", { k: "v" });
  const after = await db.auditLog.count({ where: { action: "PART4_TEST_APPEND" } });
  check("audit appends exactly one row", after === before + 1, `${before} -> ${after}`);
  const row = await db.auditLog.findFirst({ where: { action: "PART4_TEST_APPEND" }, orderBy: { ts: "desc" } });
  check("audit row stores actor+entity+summary", row?.actor === "TEST" && row?.entity === "TestEntity" && row?.summary === "append-only test");
}

/* ── cleanup ────────────────────────────────────────────────────────── */
for (const role of ["TEST_RESEARCH_AGENT", "TEST_RESTRICTED_AGENT", "TEST_SECRET_AGENT", "TEST_OBJECT_AGENT"]) {
  await db.agentPermission.deleteMany({ where: { agentRole: role } });
  await db.agentRegistry.deleteMany({ where: { role } });
}
await db.auditLog.deleteMany({ where: { action: "PART4_TEST_APPEND" } });
await db.$disconnect();

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) { console.log("FAILURES:\n" + failures.join("\n")); process.exit(1); }
process.exit(0);
