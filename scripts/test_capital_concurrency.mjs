/**
 * ₹1,000 owner capital constitution — cumulative, concurrent and no-partial-state tests.
 * Run on a FRESH isolated DB:
 *   rm -f db/test-cap-conc.db* && DATABASE_URL=file:../db/test-cap-conc.db bun run scripts/db_migrate.ts --db file:../db/test-cap-conc.db
 *   DATABASE_URL=file:../db/test-cap-conc.db LLM_PROVIDER=none bun --conditions=react-server scripts/test_capital_concurrency.mjs
 */
process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || "none";

const dbUrl = process.env.DATABASE_URL || "";
if (!dbUrl || dbUrl.includes("custom.db") || dbUrl.includes("production")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-cap-conc.db");
  process.exit(1);
}

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail = "") {
  if (cond) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; failures.push(`${name}${detail ? ` — ${detail}` : ""}`); console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`); }
}

const { db } = await import("../src/lib/db.ts");
const capital = await import("../src/lib/capital/index.ts");
const paperAccounts = await import("../src/lib/paper-accounts.ts");

async function totalAssignedPaise() {
  const rows = await db.capitalAccount.findMany({ select: { assignedCapital: true } });
  return rows.reduce((s, r) => s + Math.round(Number(r.assignedCapital) * 100), 0);
}
function errorCode(r) { return r.status === "rejected" ? String(r.reason?.message ?? r.reason) : ""; }

// Ensure a clean capital state (fresh test DB).
await db.capitalLedgerEntry.deleteMany().catch(() => {});
await db.capitalAccount.deleteMany();
await db.paperAccount.deleteMany();
check("fresh state starts at ₹0 capital", (await totalAssignedPaise()) === 0);

// 1. Two concurrent account creations of ₹600 each: only one may succeed.
const [r1, r2] = await Promise.allSettled([
  paperAccounts.createAccount("Race A", 600, "concurrency test"),
  paperAccounts.createAccount("Race B", 600, "concurrency test"),
]);
const okCount = [r1, r2].filter((r) => r.status === "fulfilled").length;
const rejected = [r1, r2].filter((r) => r.status === "rejected");
check("concurrent ₹600 + ₹600: exactly one succeeds", okCount === 1, `fulfilled=${okCount}`);
check("concurrent loser rejected with CAPITAL_LIMIT_EXCEEDED",
  rejected.length === 1 && /CAPITAL_LIMIT_EXCEEDED/.test(String(rejected[0]?.reason?.message ?? rejected[0]?.reason)),
  rejected.map((r) => String(r.reason)).join(" | "));
const sumAfterRace = await totalAssignedPaise();
check("capital after race is ₹600 (not ₹1,200)", sumAfterRace === 60000, `sum=${sumAfterRace}`);
check("loser left no partial PaperAccount row", (await db.paperAccount.count()) === 1, `count=${await db.paperAccount.count()}`);

// 2. Cumulative limit across accounts: ₹600 + ₹500 must be rejected; ₹400 allowed (total ₹1,000).
let cumRejected = false;
try { await paperAccounts.createAccount("Too Much", 500, "cumulative test"); }
catch (e) { cumRejected = /CAPITAL_LIMIT_EXCEEDED/.test(String(e.message)); }
check("₹600 existing + new ₹500 rejected (cumulative ₹1,100)", cumRejected);
check("cumulative rejection leaves ₹600 and 1 account", (await totalAssignedPaise()) === 60000 && (await db.paperAccount.count()) === 1);

const second = await paperAccounts.createAccount("Fits", 400, "cumulative test");
check("new ₹400 account succeeds at total ₹1,000", !!second?.id && (await totalAssignedPaise()) === 100000);

// 3. Direct allocation API cannot exceed the owner total on the second account.
const acc = await db.paperAccount.findUnique({ where: { id: second.id } });
const capAcc = await db.capitalAccount.findUnique({ where: { paperAccountId: second.id } });
const inc = await capital.allocateCapital({ scope: "PAPER", paperAccountId: acc.id, action: "INCREASE", amount: 1, actor: "BOSS" });
check("INCREASE ₹1 above total ₹1,000 rejected", inc.ok === false && ["OWNER_TOTAL_CAPITAL_EXCEEDED", "CAPITAL_LIMIT_EXCEEDED"].includes(inc.code), JSON.stringify(inc).slice(0, 160));
check("state unchanged after rejected INCREASE", capAcc?.assignedCapital === "400.0000" && (await totalAssignedPaise()) === 100000);

// 4. Concurrent allocations on two different accounts cannot exceed the owner total.
await db.capitalLedgerEntry.deleteMany().catch(() => {});
await db.capitalAccount.deleteMany();
await db.paperAccount.deleteMany();
const a = await paperAccounts.createAccount("Conc A", 500);
const [i1, i2] = await Promise.all([
  capital.allocateCapital({ scope: "PAPER", paperAccountId: a.id, action: "INCREASE", amount: 300, actor: "BOSS" }),
  capital.allocateCapital({ scope: "PAPER", paperAccountId: a.id, action: "INCREASE", amount: 300, actor: "BOSS" }),
]);
const successes = [i1, i2].filter((r) => r.ok).length;
const sumFinal = await totalAssignedPaise();
check("concurrent INCREASE ₹300 + ₹300 on ₹500 account: at most one succeeds", successes <= 1, `successes=${successes}`);
check("owner total never exceeds ₹1,000 after concurrent INCREASE", sumFinal <= 100000, `sum=${sumFinal}`);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log("FAILURES:\n" + failures.join("\n")); process.exit(1); }
process.exit(0);
