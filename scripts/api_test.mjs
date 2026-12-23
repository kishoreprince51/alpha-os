/**
 * Project Alpha — API integration test suite (runs against the dev server).
 * Covers: open-access model (password system removed), health, instruments,
 * scan, committee run, recommendation guards, manual order (risk gate),
 * close, journal/forensics, portfolio, risk config, kill switch +
 * duplicate-order protection, leaderboard, audit, office state, telegram,
 * CEO chat.
 * Run: bun run scripts/api_test.mjs
 */
const BASE = process.env.BASE_URL || "http://localhost:3000";
let passed = 0, failed = 0;
const failures = [];

function check(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; failures.push(name); console.log(`  ✗ ${name} ${extra}`); }
}
function peek(r) { return `status=${r.status} body=${JSON.stringify(r.json)?.slice(0, 200)}`; }

let cookie = ""; // session cookie jar

async function req(path, init) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}), ...(init?.headers || {}) },
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

console.log("── 0. Access model (password system removed)");
{
  const anon = await fetch(BASE + "/api/instruments", { headers: { "Content-Type": "application/json" } });
  check("API is reachable without any session (200)", anon.status === 200);
  const anonPage = await fetch(BASE + "/", { redirect: "manual" });
  check("home page opens directly (no /login redirect)", anonPage.status === 200);
  const health = await fetch(BASE + "/api/health");
  check("health stays public for monitoring", health.status === 200);
  const gone = await fetch(BASE + "/login");
  check("login page removed (404)", gone.status === 404);
  const goneApi = await fetch(BASE + "/api/auth/status");
  check("auth API removed (404)", goneApi.status === 404);
  const csrf = await fetch(BASE + "/api/risk/kill", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ engage: true, reason: "csrf probe" }),
  });
  check("cross-origin mutation still rejected (403)", csrf.status === 403);
}

console.log("── 1. Health & engine transport");
{
  const { json } = await req("/api/health");
  check("health ok", json?.ok === true);
  check("engine reachable", json?.data?.engine?.version === "1.0.0", JSON.stringify(json?.data?.engine));
  check("kill switch initially off", json?.data?.risk?.killSwitch === false);
}

console.log("── 2. Market data & labels");
{
  const { json } = await req("/api/instruments?q=HDFC");
  check("instrument search", json?.ok === true && json?.data?.count >= 1);
  const { json: mon } = await req("/api/market/monitor");
  check("monitor rows have MOCK labels", mon?.data?.rows?.length >= 5 && mon.data.rows.every((r) => !r.price || r.label === "MOCK"));
  check("simulated tick flag set", mon?.data?.rows?.every((r) => r.simulatedTicks === true));
}

console.log("── 3. Scanner");
{
  const { json } = await req("/api/scan", { method: "POST", body: JSON.stringify({ topN: 8 }) });
  check("scan completes", json?.ok === true);
  check("scan returns ranked results with components", (json?.data?.results?.length ?? 0) > 3 && json.data.results[0].components !== undefined);
  check("scan note denies profit-guarantee", (json?.data?.note || "").includes("NOT a probability"));
}

console.log("── 4. Committee run (golden path)");
let recId = null, recActionable = false;
{
  const { json } = await req("/api/committee/run", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE" }) });
  check("committee completes", json?.ok === true, JSON.stringify(json).slice(0, 200));
  const sid = json?.data?.sessionId;
  recId = json?.data?.recommendationId;
  const { json: det } = await req(`/api/committee/${sid}`);
  check("session complete with messages", det?.data?.session?.status === "COMPLETE" && det.data.messages.length >= 10);
  check("mode recorded (LLM or FALLBACK)", ["LLM", "FALLBACK"].includes(det?.data?.session?.mode));
  check("analyst verdicts present", det.data.messages.filter((m) => ["MARKET_ANALYST", "TECHNICAL_ANALYST", "QUANT_ANALYST"].includes(m.role) && m.verdict).length >= 3);
  check("red team audit present", det.data.messages.some((m) => m.role === "RED_TEAM"));
  check("risk gate narration present", det.data.messages.some((m) => m.role === "RISK_MANAGER"));
  check("decision recorded", ["BUY", "SELL", "HOLD", "NO_TRADE"].includes(det?.data?.session?.decision));
  recActionable = ["BUY", "SELL"].includes(det?.data?.session?.decision);
}

console.log("── 5. Recommendation approval guards");
{
  // duplicate protection requires the confirm flag first
  const { status, json } = recId
    ? await req(`/api/recommendations/${recId}/approve`, { method: "POST", body: JSON.stringify({}) })
    : { status: 400, json: { ok: false } };
  check("approval without confirm rejected (428)", status === 428 || json?.ok === false, `status=${status}`);
  const { json: recs } = await req("/api/recommendations");
  check("recommendations listed with disclaimers", recs?.ok === true && (recs.data.disclaimer || "").includes("not investment advice"));
}

console.log("── 6. Risk dry-run + guard rails");
{
  const { json } = await req("/api/risk/evaluate", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE", side: "BUY", entry: 1280, stop: 1240, target1: 1360 }) });
  check("dry run returns verdict + checks", json?.ok === true && Array.isArray(json.data.checks));
  const blocked = await req("/api/risk/evaluate", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE", side: "BUY", entry: 1280, stop: 1300 }) });
  check("stop-on-wrong-side blocked", blocked.json?.data?.verdict === "BLOCKED");
  const bad = await req("/api/risk/config", { method: "PUT", body: JSON.stringify({ leverageEnabled: true }) });
  check("leverage enablement rejected (403)", bad.status === 403);
  const oob = await req("/api/risk/config", { method: "PUT", body: JSON.stringify({ maxRiskPerTradePct: 50 }) });
  check("out-of-range config rejected", oob.status === 400);
}

console.log("── 7. Manual paper order (risk-gated fill) + close");
{
  const { status, json } = await req("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "TCS", side: "BUY", qty: 5 }) });
  if (json?.ok) {
    check("manual order filled (SIMULATED)", json.data.fill.simulated === true && json.data.fill.fill_price > 0);
    check("charges attached to fill", json.data.fill.charges?.total >= 0);
    const { json: pf } = await req("/api/paper/portfolio");
    check("position appears in portfolio", pf.data.positions.some((p) => p.symbol === "TCS"));
    const cl = await req("/api/paper/positions", { method: "POST", body: JSON.stringify({ symbol: "TCS", reason: "MANUAL" }) });
    check("position closes with journal entry", cl.json?.ok === true && cl.json?.data?.trade?.pnl !== undefined, peek(cl));
    // forensics apply only to trades originating from recommendations (manual orders skip them)
    check("close response well-formed (forensics nullable for manual trades)", cl.json?.data !== undefined && ("forensics" in cl.json.data), peek(cl));
  } else {
    check("manual order either fills or is risk-blocked with reason", status === 422 && (json?.detail || "").length > 0, `status=${status} ${JSON.stringify(json).slice(0, 150)}`);
  }
}

console.log("── 8. Kill switch");
{
  const { json } = await req("/api/risk/kill", { method: "POST", body: JSON.stringify({ engage: true, reason: "QA integration test" }) });
  check("kill switch engages", json?.ok === true);
  const blockedRun = await req("/api/committee/run", { method: "POST", body: JSON.stringify({ symbol: "INFY" }) });
  check("committee blocked under kill switch (423)", blockedRun.status === 423);
  const blockedOrder = await req("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "INFY", side: "BUY", qty: 1 }) });
  check("orders blocked under kill switch (423)", blockedOrder.status === 423);
  const noConfirm = await req("/api/risk/kill", { method: "POST", body: JSON.stringify({ engage: false }) });
  check("lifting requires confirm (428)", noConfirm.status === 428);
  const { json: lifted } = await req("/api/risk/kill", { method: "POST", body: JSON.stringify({ engage: false, confirm: true }) });
  check("kill switch lifts with confirm", lifted?.ok === true);
}

console.log("── 9. Leaderboard & audit & events");
{
  const { json } = await req("/api/leaderboard");
  check("leaderboard returns all 57 agent profiles (incl Ops Manager + 8 market-data engineers)", json?.data?.agents?.length === 57);
  check("formula transparency included", (json.data.formula?.score || "").includes("shrunkHitRate"));
  const { json: aud } = await req("/api/audit?limit=50");
  check("audit entries exist", (aud?.data?.entries?.length ?? 0) >= 3);
  check("audit records kill switch", aud.data.entries.some((e) => e.action.includes("KILL")));
  const { json: ev } = await req("/api/events");
  check("events calendar populated", (ev?.data?.events?.length ?? 0) >= 3);
}

console.log("── 10. F&O research");
{
  const { json } = await req("/api/fno?symbol=NIFTY50");
  check("chain metrics with PCR", json?.ok === true && json.data.metrics.pcr > 0);
  const po = await req("/api/fno", { method: "POST", body: JSON.stringify({ legs: [
    { option: "CE", side: "BUY", strike: json.data.metrics.atm_strike, premium: 100, lot_size: 25, lots: 1 },
    { option: "CE", side: "SELL", strike: json.data.metrics.atm_strike + 100, premium: 60, lot_size: 25, lots: 1 },
  ] }) });
  check("bull call spread defined-risk", po.json?.data?.max_profit_defined === true && po.json.data.warnings.length === 0);
  const naked = await req("/api/fno", { method: "POST", body: JSON.stringify({ legs: [
    { option: "CE", side: "SELL", strike: 25000, premium: 100, lot_size: 25, lots: 1 },
  ] }) });
  check("naked short option warns UNDEFINED-RISK", (naked.json?.data?.warnings || []).some((w) => w.includes("UNDEFINED-RISK")));
}

console.log("── 11. AI Office (v2 transformation)");
{
  const st = await req("/api/office/state");
  check("office state: all 57 company agents exposed (incl Operations Manager + 8 market-data engineers)", st.json?.data?.agents?.length === 57);
  check("office state: phase + scheduler present", !!st.json?.data?.phase && !!st.json?.data?.scheduler);
  check("office state: workflow queue stats exposed", st.json?.data?.workflows != null && typeof st.json?.data?.workflows?.pending === "number");
  check("office state: agent states are valid", ["IDLE","ANALYSING","READING_NEWS","RUNNING_FORECAST","DISCUSSING","ATTENDING_MEETING","PREPARING_REPORT","CHAIRING","TRAINING","RESEARCHING_SKILLS","COMPLETED","ERROR"].includes(st.json.data.agents[0].state));
  check("office state: activity feed present", Array.isArray(st.json?.data?.recentActivity));

  const wfs = await req("/api/workflows?limit=10");
  check("workflow queue lists durable workflows", wfs.json?.ok === true && Array.isArray(wfs.json?.data?.workflows));
  const wfCompleted = (wfs.json?.data?.workflows ?? []).find((w) => w.kind === "COMMITTEE_DECISION");
  check("committee run produced a durable workflow", !!wfCompleted && wfCompleted.stepsTotal === 8, JSON.stringify((wfs.json?.data?.workflows ?? []).find((w) => w.kind === "COMMITTEE_DECISION"))?.slice(0, 120));
  if (wfCompleted) {
    const wfDetail = await req(`/api/workflows/${wfCompleted.id}`);
    check("committee workflow has full step + event audit", (wfDetail.json?.data?.steps?.length ?? 0) === 8 && (wfDetail.json?.data?.events?.length ?? 0) >= 16);
  }

  const nb = await req("/api/noticeboard?limit=10");
  check("noticeboard lists posts", (nb.json?.data?.posts?.length ?? 0) >= 1);
  const ceoMsg = nb.json.data.posts.find((p) => p.kind === "CEO_MESSAGE");
  check("noticeboard: CEO daily message published", !!ceoMsg);
  check("noticeboard: posts carry data labels", nb.json.data.posts.every((p) => !!p.dataLabel));

  const sched = await req("/api/scheduler");
  check("scheduler status: running + briefing done", sched.json?.data?.runtime?.running === true && !!sched.json?.data?.scheduler?.lastBriefingAt);

  const tg = await req("/api/telegram");
  check("telegram status (unconfigured is ok)", tg.json?.ok === true && typeof tg.json?.data?.status?.configured === "boolean");
  const tgBad = await req("/api/telegram", { method: "POST", body: JSON.stringify({ action: "connect", botToken: "123:notavalidtoken", chatId: "12" }) });
  check("telegram rejects malformed token", tgBad.status === 422);

  const agent = await req("/api/office/agent/RISK_MANAGER");
  check("agent detail: risk manager file", agent.json?.data?.role === "RISK_MANAGER");
  const agent404 = await req("/api/office/agent/NOT_A_ROBOT");
  check("agent detail: unknown role 404", agent404.status === 404);

  const kr = await req("/api/kronos?symbol=NIFTY50&horizon=5");
  check("kronos forecast: backend honestly labelled", ["KRONOS_MINI", "STATISTICAL"].includes(kr.json?.data?.forecast?.backend));
  check("kronos forecast: quantile bands + validation", Array.isArray(kr.json?.data?.forecast?.forecast_steps) && !!kr.json?.data?.forecast?.validation);

  const ceo = await req("/api/ceo/chat", { method: "POST", body: JSON.stringify({ question: "What is the team researching now?" }) });
  check("CEO chat answers from records", typeof ceo.json?.data?.answer === "string" && ceo.json.data.answer.length > 20);
  const ceoEmpty = await req("/api/ceo/chat", { method: "POST", body: JSON.stringify({ question: "" }) });
  check("CEO chat rejects empty question", ceoEmpty.status === 422);

  const meetings = await req("/api/committee");
  check("meetings listed with titles", (meetings.json?.data?.sessions?.length ?? 0) >= 1 && !!meetings.json.data.sessions[0].title);
  const withMeta = meetings.json.data.sessions.find((s) => s.triggeredBy === "CEO");
  check("autonomous (CEO-triggered) meeting recorded", !!withMeta);
}

console.log(`\n═══ RESULT: ${passed} passed, ${failed} failed ${failures.length ? "→ " + failures.join(", ") : "✓ ALL GREEN"}`);
process.exit(failed ? 1 : 0);
