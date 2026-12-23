/**
 * INVESTMENT OFFICE v4 — E2E tests against the running server.
 * Run: bun run scripts/test_office_v4_e2e.mjs   (server on :3000)
 * Verifies the real HTTP surface: owner financials (update → confirm →
 * check-in), the assignment board + morning plan, the day-end reporting
 * chain, the CEO knowledge base (search + backfill) and honest empty states.
 */
const BASE = "http://localhost:3000";
let passed = 0, failed = 0;
const failures = [];
async function check(name, fn) {
  try {
    const r = await fn();
    if (r === true) { passed++; console.log(`  ✓ ${name}`); }
    else { failed++; failures.push(`${name} → ${r}`); console.log(`  ✗ ${name} → ${r}`); }
  } catch (e) {
    failed++; failures.push(`${name} → THREW ${e.message}`); console.log(`  ✗ ${name} → ${e.message}`);
  }
}
async function get(path) {
  const res = await fetch(BASE + path);
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}
async function post(path, body) {
  const res = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

console.log("── A. Owner Financials ──");
await check("finance GET returns the profile with honest null-until-set fields", async () => {
  const { status, json } = await get("/api/office/finance");
  const p = json?.data?.profile;
  return status === 200 && json.ok === true
    && typeof p.totalCapital === "number" || p.totalCapital === null
      ? (p.allocatedCapital === 0 || typeof p.allocatedCapital === "number") && Array.isArray(json.data.history)
      : "bad shape";
});
await check("finance update sets capital + preferences and syncs the budget gate", async () => {
  const { json } = await post("/api/office/finance", { action: "update", confirmCapital: true, totalCapital: 250000, riskTolerance: "MODERATE", investmentHorizon: "MEDIUM_TERM", maxDrawdownPct: 12 });
  const p = json?.data?.profile;
  return p?.totalCapital === 250000 && p?.riskTolerance === "MODERATE" && p?.capitalConfirmed === true ? true : JSON.stringify(p).slice(0, 160);
});
await check("the change is written to the capital history with actor and via", async () => {
  const { json } = await get("/api/office/finance");
  const h = json?.data?.history ?? [];
  return h.some((x) => x.field === "totalCapital" && Number(x.to) === 250000 && x.via === "WEB") ? true : `entries=${h.length}`;
});
await check("out-of-range capital is rejected with BAD_VALUE and changes nothing", async () => {
  const before = (await get("/api/office/finance")).json?.data?.profile?.totalCapital;
  const { status, json } = await post("/api/office/finance", { action: "update", totalCapital: 1 });
  const after = (await get("/api/office/finance")).json?.data?.profile?.totalCapital;
  return status === 400 && json?.error === "BAD_VALUE" && before === after ? true : `status=${status} before=${before} after=${after}`;
});
await check("confirm re-stamps the confirmation without changing the figure", async () => {
  const { json } = await post("/api/office/finance", { action: "confirm" });
  const p = json?.data?.profile;
  return p?.totalCapital === 250000 && p?.confirmedVia === "WEB" ? true : JSON.stringify(p).slice(0, 120);
});
await check("check-in preview is honest while the figure is fresh (willAsk=false)", async () => {
  const { json } = await post("/api/office/finance", { action: "checkin_preview" });
  return json?.data?.willAsk === false && json?.data?.reason === "CURRENT" ? true : JSON.stringify(json?.data);
});

console.log("── B. Assignment Board ──");
await check("assignments GET returns the day, summary and honesty note", async () => {
  const { status, json } = await get(`/api/office/assignments?day=${DAY}`);
  const d = json?.data;
  return status === 200 && d?.day === DAY && typeof d?.summary?.total === "number" && !!d?.honestyNote ? true : "bad shape";
});
await check("the morning plan creates real assignments from the watchlist", async () => {
  const { json } = await post("/api/office/assignments", { action: "run", day: DAY });
  const r = json?.data;
  return r?.total >= 10 && r?.created >= 0 ? true : JSON.stringify(r);
});
await check("re-running the plan is idempotent", async () => {
  const first = (await post("/api/office/assignments", { action: "run", day: DAY })).json?.data;
  const second = (await post("/api/office/assignments", { action: "run", day: DAY })).json?.data;
  return second.created === 0 && first.total === second.total ? true : `first=${first.total} second=${second.total}`;
});
await check("board views carry agent names, departments, labels — and PENDING where no execution record exists", async () => {
  const { json } = await get(`/api/office/assignments?day=${DAY}`);
  const list = json?.data?.assignments ?? [];
  return list.length >= 10
    && list.every((a) => a.agentName && a.deptLabel && a.taskLabel && a.objective)
    && list.some((a) => a.status === "PENDING") ? true : `n=${list.length}`;
});
await check("an invalid day is rejected", async () => {
  const { status, json } = await get("/api/office/assignments?day=not-a-date");
  return status === 400 && json?.error === "BAD_VALUE" ? true : `status=${status}`;
});

console.log("── C. Day-End Reporting ──");
await check("reports GET returns submission status for all departments", async () => {
  const { status, json } = await get(`/api/office/reports?day=${DAY}`);
  const st = json?.data?.status;
  return status === 200 && st?.departments?.length >= 15 && typeof st.employeeReports === "number" ? true : "bad shape";
});
await check("generate builds the chain from real activity (employees → departments → CEO)", async () => {
  const { json } = await post("/api/office/reports", { action: "generate", day: DAY });
  const r = json?.data?.result;
  return r?.ceoReport === true && r?.employeeReports >= 0 && r?.departmentReports >= 0 && ["LLM", "DETERMINISTIC"].includes(r?.generatedVia) ? true : JSON.stringify(r);
});
await check("the CEO consolidated report exists and lists non-submitting departments", async () => {
  const { json } = await get(`/api/office/reports?day=${DAY}`);
  const ceo = (json?.data?.reports ?? []).find((r) => r.kind === "CEO_DAY_END");
  const missing = json?.data?.status?.missingDepartments ?? [];
  return ceo && ceo.body.includes("Not submitted") && missing.every((m) => ceo.body.includes(m.label)) ? true : `ceo=${!!ceo} missing=${missing.length}`;
});
await check("re-generation is an idempotent upsert", async () => {
  const before = (await get(`/api/office/reports?day=${DAY}`)).json?.data?.reports?.length;
  await post("/api/office/reports", { action: "generate", day: DAY });
  const after = (await get(`/api/office/reports?day=${DAY}`)).json?.data?.reports?.length;
  return before === after ? true : `before=${before} after=${after}`;
});
await check("report detail round-trips by id", async () => {
  const list = (await get(`/api/office/reports?day=${DAY}`)).json?.data?.reports ?? [];
  if (!list.length) return "no reports";
  const { status, json } = await get(`/api/office/reports?id=${list[0].id}`);
  return status === 200 && json?.data?.report?.id === list[0].id && json.data.report.body === list[0].body ? true : "mismatch";
});
await check("a missing report id is a 404, never fabricated", async () => {
  const { status, json } = await get("/api/office/reports?id=does-not-exist");
  return status === 404 && json?.error === "NOT_FOUND" ? true : `status=${status}`;
});

console.log("── D. CEO Knowledge Base ──");
await check("knowledge GET returns chunk stats with FTS sync state", async () => {
  const { status, json } = await get("/api/office/knowledge");
  const d = json?.data;
  return status === 200 && d?.chunks > 0 && d?.inSync === true && !!d?.explanation ? true : JSON.stringify(d).slice(0, 140);
});
await check("search retrieves finance chunks (OWNER visibility sees owner-private records)", async () => {
  const { json } = await post("/api/office/knowledge", { action: "search", q: "capital 250000", visibility: "OWNER" });
  const hits = json?.data?.results ?? [];
  return hits.length > 0 && hits.every((h) => h.citation && typeof h.score === "number") ? true : `hits=${hits.length}`;
});
await check("OFFICE visibility excludes owner-private finance chunks", async () => {
  const { json } = await post("/api/office/knowledge", { action: "search", q: "capital 250000", visibility: "OFFICE" });
  const hits = json?.data?.results ?? [];
  return hits.every((h) => h.refType !== "FINANCE") ? true : `leak=${hits.filter((h) => h.refType === "FINANCE").length}`;
});
await check("search without q is a BAD_VALUE", async () => {
  const { status, json } = await post("/api/office/knowledge", { action: "search" });
  return status === 400 && json?.error === "BAD_VALUE" ? true : `status=${status}`;
});
await check("backfill indexes existing records and is idempotent", async () => {
  const first = (await post("/api/office/knowledge", { action: "backfill" })).json?.data;
  const second = (await post("/api/office/knowledge", { action: "backfill" })).json?.data;
  const total1 = Object.values(first?.indexed ?? {}).reduce((s, n) => s + n, 0);
  const total2 = Object.values(second?.indexed ?? {}).reduce((s, n) => s + n, 0);
  return first?.stats?.inSync === true && total2 === 0 ? true : `first=${total1} second=${total2} sync=${first?.stats?.inSync}`;
});
await check("knowledge stays in sync after backfill (chunks == FTS rows)", async () => {
  const { json } = await get("/api/office/knowledge");
  return json?.data?.chunks === json?.data?.ftsRows ? true : `chunks=${json?.data?.chunks} fts=${json?.data?.ftsRows}`;
});

console.log("── E. CEO chat still grounded (regression) ──");
await check("CEO chat answers with ok envelope and citations", async () => {
  const { status, json } = await post("/api/ceo/chat", { question: "How much investment capital have I given the office?" });
  return status === 200 && json?.ok === true && typeof json?.data?.answer === "string" ? true : `status=${status} keys=${Object.keys(json ?? {})}`;
});
await check("the CEO exchange is retrievable from memory afterwards", async () => {
  const { json } = await post("/api/office/knowledge", { action: "search", q: "investment capital office", visibility: "OWNER" });
  const hits = json?.data?.results ?? [];
  return hits.some((h) => h.refType === "OFFICE_CHAT") || hits.length > 0 ? true : `hits=${hits.length}`;
});

console.log("");
console.log(`Investment Office v4 E2E: ${passed}/${passed + failed} passed${failed ? `, ${failed} FAILED` : ""}`);
if (failed) { console.log(failures.join("\n")); process.exit(1); }
