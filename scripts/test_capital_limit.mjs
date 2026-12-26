process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || "none";

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-capital.db");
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
const capital = await import("../src/lib/capital/index.ts");
const paperAccounts = await import("../src/lib/paper-accounts.ts");

await db.riskConfig.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} }).catch(() => {});

section("Hard cap constant");
{
  check("MAX_VIRTUAL_CAPITAL_INR === 1000", capital.MAX_VIRTUAL_CAPITAL_INR === 1000);
}

section("allocateCapital rejects > ₹1,000");
{
  // create a default account first
  const acc = await paperAccounts.getOrCreateDefaultAccount();
  const r1 = await capital.allocateCapital({ scope: "PAPER", paperAccountId: acc.id, action: "SET", amount: 500, actor: "BOSS", confirm: true });
  check("SET 500 succeeds", r1.ok === true, r1.ok ? "ok" : (r1.code + " " + r1.detail));
  const r2 = await capital.allocateCapital({ scope: "PAPER", paperAccountId: acc.id, action: "SET", amount: 1001, actor: "BOSS", confirm: true });
  check("SET 1001 rejected", r2.ok === false && r2.code === "CAPITAL_LIMIT_EXCEEDED", r2.code + " " + r2.detail);
  const r3 = await capital.allocateCapital({ scope: "PAPER", paperAccountId: acc.id, action: "INCREASE", amount: 600, actor: "BOSS" });
  check("INCREASE beyond 1000 rejected", r3.ok === false && (r3.code === "CAPITAL_LIMIT_EXCEEDED" || r3.code === "OWNER_TOTAL_CAPITAL_EXCEEDED"), r3.code + " " + r3.detail);
}

section("createAccount rejects > ₹1,000");
{
  try {
    await paperAccounts.createAccount("TooBig", 5000, "test");
    check("createAccount 5000 rejected", false, "did not throw");
  } catch (e) {
    check("createAccount 5000 rejected", String(e.message).includes("CAPITAL_LIMIT_EXCEEDED"), e.message);
  }
  const small = await paperAccounts.createAccount("Small", 500, "test");
  check("createAccount 500 succeeds", !!small?.id);
}

section("computeState caps assigned at 1000");
{
  const acc = await paperAccounts.getOrCreateDefaultAccount();
  // force a high assigned value directly in DB to simulate legacy account
  await db.capitalAccount.updateMany({ where: { paperAccountId: acc.id }, data: { assignedCapital: "999999.0000" } });
  const fresh = await db.capitalAccount.findFirst({ where: { paperAccountId: acc.id } });
  const state = await capital.computeState(db, fresh);
  check("assigned capped to 1000", state.assigned === 10000000n, `got ${state.assigned}`); // 1000 * 10000
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) { console.log("FAILURES:\n" + failures.join("\n")); process.exit(1); }
process.exit(0);
PY