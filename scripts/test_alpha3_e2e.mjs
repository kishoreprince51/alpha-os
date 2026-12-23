/**
 * ALPHA 3.0 E2E — drives the REAL HTTP surface against an ISOLATED copy with
 * a MOCK GitHub API + MOCK Telegram API. Verifies the full company upgrade:
 * 19 departments, budget gates, skills lifecycle (discover→evaluate→gap→
 * train→propose→approve→deploy→rollback), approval security (wrong user,
 * expiry, replay), two-way Telegram (router + callbacks), intraday
 * multi-timeframe and the decision ledger. The real db/.env are never
 * touched (canary-checked).
 *
 * Run: bun scripts/test_alpha3_e2e.mjs
 */
import { spawn, execSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  projectRoot, makeTempDir, toDbUrl, copyProject, killPort, runIn, stopTree,
} from "./lib/e2e_runtime.mjs";

const SRC = projectRoot();
const T = makeTempDir("alpha3-e2e");
const copyDbPath = path.join(T, "db", "custom.db");
const COPY_DB_URL = toDbUrl(copyDbPath);
const REAL_DB_URL = toDbUrl(path.join(SRC, "db", "custom.db"));
const PORT = 3123;
const BASE = `http://127.0.0.1:${PORT}`;
const GHPORT = 8891;
const GH = `http://127.0.0.1:${GHPORT}`;
const TGPORT = 8892;
const TG = `http://127.0.0.1:${TGPORT}`;
const OWNER_ID = "424242";
const OTHER_ID = "999999";

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; failures.push(name + (extra ? ` :: ${extra}` : "")); console.log(`  FAIL ${name} ${extra}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function j(path, init, timeoutMs = 60_000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(BASE + path, { ...init, signal: ac.signal, headers: { "Content-Type": "application/json", "x-alpha-dev-bypass": "1", ...(init?.headers || {}) } });
    let body = null;
    try { body = await res.json(); } catch { /* non-json */ }
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: { err: String(e?.message ?? e) } };
  } finally { clearTimeout(t); }
}

// ─────────────────────────── mock GitHub API ───────────────────────────
function ghRepo(full, stars, extra = {}) {
  return {
    full_name: full, html_url: `https://github.com/${full}`, description: extra.desc ?? `${full} — quantitative finance toolkit`,
    stargazers_count: stars, forks_count: Math.round(stars / 7), open_issues_count: 12,
    language: "Python", pushed_at: new Date(Date.now() - 30 * 864e5).toISOString(), default_branch: "main",
    license: { spdx_id: extra.licence ?? "MIT", key: "mit" }, topics: extra.topics ?? ["finance", "backtesting"], archived: false,
  };
}
function ghTree(files) {
  return { tree: files.map((p) => ({ path: p, type: p.endsWith("/") ? "tree" : "blob" })) };
}
function startGithubMock() {
  let hits = 0;
  const server = spawn("node", ["-e", `
    const http = require("http");
    const hits = { count: 0 };
    const repos = ${JSON.stringify({
      "TauricResearch/TradingAgents": ghRepo("TauricResearch/TradingAgents", 12000, { desc: "Multi-agent LLM trading research framework with analyst teams", topics: ["llm-agents", "trading", "multi-agent"] }),
      "OpenBB-finance/OpenBB": ghRepo("OpenBB-finance/OpenBB", 30000, { desc: "investment research platform with market data and technical indicators" }),
      "microsoft/qlib": ghRepo("microsoft/qlib", 14000, { desc: "AI-oriented quantitative investment platform with walk-forward evaluation" }),
      "polakowo/vectorbt": ghRepo("polakowo/vectorbt", 4000, { desc: "vectorised backtesting framework" }),
      "ranaroussi/yfinance": ghRepo("ranaroussi/yfinance", 13000, { desc: "yahoo finance market data downloader for ohlcv quotes" }),
    })};
    const extraRepos = ${JSON.stringify({
      "quantgenius/pandas-ta-pro": ghRepo("quantgenius/pandas-ta-pro", 900, { desc: "technical indicators library rsi macd vwap bollinger supertrend", topics: ["technical-indicators"] }),
      "fintechlabs/india-options-greeks": ghRepo("fintechlabs/india-options-greeks", 450, { desc: "options greeks implied volatility option chain analytics for NSE", topics: ["options", "greeks"] }),
      "alphaforge/portfolio-optimizer": ghRepo("alphaforge/portfolio-optimizer", 700, { desc: "portfolio optimisation markowitz efficient frontier capital allocation" }),
      "riskguru/position-sizing": ghRepo("riskguru/position-sizing", 320, { desc: "position sizing kelly criterion risk management drawdown" }),
    })};
    const all = { ...repos, ...extraRepos };
    const trees = ${JSON.stringify({
      "TauricResearch/TradingAgents": ghTree(["README.md", "pyproject.toml", "src/", "tests/", "docs/", "examples/", ".github/workflows/ci.yml"]),
      "OpenBB-finance/OpenBB": ghTree(["README.md", "pyproject.toml", "openbb/", "tests/", "docs/", "examples/"]),
      "microsoft/qlib": ghTree(["README.md", "setup.py", "qlib/", "tests/", "docs/", "examples/", ".github/workflows/ci.yml"]),
      "polakowo/vectorbt": ghTree(["README.md", "setup.py", "vectorbt/", "tests/", "docs/"]),
      "ranaroussi/yfinance": ghTree(["README.md", "setup.py", "yfinance/", "tests/", ".github/workflows/ci.yml"]),
      "quantgenius/pandas-ta-pro": ghTree(["README.md", "pyproject.toml", "pandas_ta/", "tests/", "SKILL.md"]),
      "fintechlabs/india-options-greeks": ghTree(["README.md", "setup.py", "greeks/", "tests/"]),
      "alphaforge/portfolio-optimizer": ghTree(["README.md", "pyproject.toml", "optimizer/", "docs/"]),
      "riskguru/position-sizing": ghTree(["README.md", "pyproject.toml", "sizing/", "tests/"]),
    })};
    const readmes = ${JSON.stringify(Object.fromEntries(["TauricResearch/TradingAgents", "OpenBB-finance/OpenBB", "microsoft/qlib", "polakowo/vectorbt", "ranaroussi/yfinance", "quantgenius/pandas-ta-pro", "fintechlabs/india-options-greeks", "alphaforge/portfolio-optimizer", "riskguru/position-sizing"].map((k) => [k, `# ${k}\n\nA maintained, tested and documented project.\n\n## Capabilities\n- Deterministic technical indicators, backtesting and risk tooling\n- Examples and docs included\n`])))};
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://x");
      res.setHeader("Content-Type", "application/json");
      res.setHeader("x-ratelimit-remaining", "4000");
      if (url.pathname.startsWith("/repos/")) {
        const full = url.pathname.replace("/repos/", "").split("/")[0] + "/" + url.pathname.replace("/repos/", "").split("/")[1];
        if (url.pathname.includes("/git/trees/")) { res.end(JSON.stringify(trees[full] ?? ghTree(["README.md", "src/"]))); return; }
        if (url.pathname.endsWith("/readme")) { res.end(JSON.stringify({ content: Buffer.from(readmes[full] ?? "readme").toString("base64"), encoding: "base64" })); return; }
        if (all[full]) { res.end(JSON.stringify(all[full])); return; }
        res.statusCode = 404; res.end(JSON.stringify({ message: "Not Found" })); return;
      }
      if (url.pathname.startsWith("/search/repositories")) {
        res.end(JSON.stringify({ total_count: Object.keys(extraRepos).length, items: Object.values(extraRepos) }));
        return;
      }
      res.statusCode = 404; res.end(JSON.stringify({ message: "nope" }));
    });
    server.listen(${GHPORT}, "127.0.0.1", () => console.log("gh mock up"));
  `], { stdio: ["ignore", "pipe", "pipe"], detached: true });
  server.stderr.on("data", (d) => process.stderr.write("[gh-mock] " + d));
  return { stop: () => stopTree(server), server };
}

// ─────────────────────────── mock Telegram API ───────────────────────────
function startTelegramMock() {
  const server = spawn("node", ["-e", `
    const http = require("http");
    const state = { updates: [], sent: [], answered: [], offset: 0 };
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const json = body ? JSON.parse(body) : {};
        const url = req.url;
        res.setHeader("Content-Type", "application/json");
        if (url === "/__control/queue") { state.updates.push(json); res.end(JSON.stringify({ queued: state.updates.length })); return; }
        if (url === "/__control/state") { res.end(JSON.stringify(state)); return; }
        if (url.includes("/getMe")) { res.end(JSON.stringify({ ok: true, result: { id: 1, username: "alpha_ceo_test_bot" } })); return; }
        if (url.includes("/getUpdates")) {
          state.getUpdates = (state.getUpdates ?? 0) + 1;
          state.offsets = state.offsets ?? [];
          if (state.offsets[state.offsets.length-1] !== (json.offset ?? 0)) state.offsets.push(json.offset ?? 0);
          const due = state.updates.filter((u) => u.update_id >= (json.offset ?? 0)); // Telegram semantics: >= offset
          res.end(JSON.stringify({ ok: true, result: due }));
          return;
        }
        if (url.includes("/sendMessage")) { state.sent.push(json); res.end(JSON.stringify({ ok: true, result: { message_id: 1000 + state.sent.length } })); return; }
        if (url.includes("/answerCallbackQuery")) { state.answered.push(json); res.end(JSON.stringify({ ok: true, result: true })); return; }
        if (url.includes("/editMessageReplyMarkup")) { res.end(JSON.stringify({ ok: true, result: true })); return; }
        res.end(JSON.stringify({ ok: true, result: true }));
      });
    });
    server.listen(${TGPORT}, "127.0.0.1", () => console.log("tg mock up"));
  `], { stdio: ["ignore", "pipe", "pipe"], detached: true });
  server.stderr.on("data", (d) => process.stderr.write("[tg-mock] " + d));
  const api = {
    queue: (upd) => fetch(`${TG}/__control/queue`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(upd) }).then((r) => r.json()),
    state: () => fetch(`${TG}/__control/state`).then((r) => r.json()),
    stop: () => stopTree(server),
  };
  return api;
}

// ─────────────────────────── server lifecycle ───────────────────────────
let server = null, serverLog = "";
function stopServer() {
  if (server) { stopTree(server); server = null; }
}
async function startServer(extraEnv = {}, timeoutMs = 240_000) {
  stopServer();
  serverLog = "";
  server = spawn("node", ["node_modules/next/dist/bin/next", "dev", "--webpack", "-p", String(PORT)], {
    cwd: T,
    env: { ...process.env, DATABASE_URL: COPY_DB_URL, ...extraEnv },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (d) => { serverLog += d.toString(); });
  server.stderr.on("data", (d) => { serverLog += d.toString(); });
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`server did not come up\n${serverLog.slice(-2000)}`);
    if (server.exitCode !== null) throw new Error(`server exited early (${server.exitCode})\n${serverLog.slice(-2000)}`);
    const r = await j("/api/health", { method: "GET" }, 30_000).catch(() => null);
    if (r && r.status === 200) return Date.now() - t0;
    await sleep(1500);
  }
}

function realDbCanary() {
  const script =
    'const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const c={instruments:await p.instrument.count(),skills:await p.skillRecord.count(),approvals:await p.ownerApproval.count(),inbound:await p.telegramInbound.count(),depts:await p.department.count()};console.log(JSON.stringify(c));await p.$disconnect()})()';
  return execFileSync("bun", ["-e", script], {
    cwd: SRC,
    env: { ...process.env, DATABASE_URL: REAL_DB_URL },
    encoding: "utf8",
  }).trim();
}

// ─────────────────────────── main ───────────────────────────
function killStalePort(port) {
  killPort(port);
}
let gh, tg;
let canaryBefore;
try {
  killStalePort(GHPORT);
  killStalePort(TGPORT);
  await sleep(1000);
  canaryBefore = realDbCanary();
  console.log(`  real-db canary (before): ${canaryBefore}`);

  console.log("── setup: isolated copy");
  copyProject(SRC, T);
  fs.mkdirSync(path.join(T, "db"), { recursive: true });
  for (const f of ["custom.db", "custom.db-wal", "custom.db-shm"]) {
    fs.rmSync(path.join(T, "db", f), { force: true });
  }
  fs.copyFileSync(path.join(SRC, "db", "custom.db"), copyDbPath);
  fs.writeFileSync(path.join(T, ".env"), `DATABASE_URL=${COPY_DB_URL}\n`);
  runIn(T, ["bun", "run", "scripts/seed.ts"], { DATABASE_URL: COPY_DB_URL }, 300_000);
  runIn(T, ["bun", "run", "scripts/migrate_office.ts"], { DATABASE_URL: COPY_DB_URL }, 120_000);
  runIn(T, ["bun", "run", "scripts/migrate_alpha3.ts"], { DATABASE_URL: COPY_DB_URL }, 120_000);

  gh = startGithubMock();
  tg = startTelegramMock();
  console.log(`  server up in ${await startServer({
    GITHUB_API_BASE: GH,
    TELEGRAM_API_BASE: TG,
    ALPHA_AUTONOMY: "on",
    LLM_PROVIDER: "none",
    AUTH_DEV_BYPASS: "1",
  })}ms`);

  // ── A. organisation ──
  console.log("── A. 19 departments");
  {
    const d = await j("/api/departments");
    check("departments: 19 returned", d.body?.data?.totals?.departments === 19, JSON.stringify(d.body?.data?.totals));
    check("departments: 57 employees", d.body?.data?.totals?.employees === 57);
    const skills = d.body?.data?.departments?.find((x) => x.key === "SKILLS_LAB");
    check("departments: skills lab with 5 employees incl manager", skills?.employees?.length === 5 && skills?.managerRole === "SKILLS_DEV_MANAGER");
    check("departments: every department has a manager", d.body?.data?.departments?.every((x) => !!x.managerRole));
  }

  // ── B. budget ──
  console.log("── B. budget management");
  {
    const b0 = await j("/api/budget");
    check("budget: defaults (₹5,000 / 80% / ₹100 loss)", b0.body?.data?.config?.dailyDeployable === 5000 && b0.body?.data?.config?.maxUtilisationPct === 80 && b0.body?.data?.config?.maxDailyLoss === 100);
    const big = await j("/api/budget", { method: "POST", body: JSON.stringify({ action: "check", symbol: "RELIANCE", qty: 100, price: 1300, stop: 1000 }) });
    check("budget: oversized position rejected with reason", big.body?.data?.ok === false && /deployable cap|risk per position|concentration/.test(big.body?.data?.reason ?? ""), JSON.stringify(big.body?.data).slice(0, 200));
    const ok = await j("/api/budget", { method: "POST", body: JSON.stringify({ action: "check", symbol: "SBIN", qty: 1, price: 800, stop: 790 }) });
    check("budget: small position within limits passes", ok.body?.data?.ok === true, JSON.stringify(ok.body?.data).slice(0, 200));
    const upd = await j("/api/budget", { method: "PUT", body: JSON.stringify({ maxRiskPerPosition: 60 }) });
    check("budget: owner update persisted", upd.body?.data?.config?.maxRiskPerPosition === 60);
    const bad = await j("/api/budget", { method: "PUT", body: JSON.stringify({ maxRiskPerPosition: -5 }) });
    check("budget: invalid value rejected (422)", bad.status === 422);
    // enforcement on the real order path: qty that blows the deployable cap
    const ord = await j("/api/paper/orders", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE", side: "BUY", qty: 500 }) });
    check("budget: paper order over cap blocked (BUDGET_BLOCKED 422)", ord.status === 422 && ord.body?.error === "BUDGET_BLOCKED", JSON.stringify(ord.body).slice(0, 200));
    const st = await j("/api/budget");
    check("budget: rejection recorded + audited in the day row", (st.body?.data?.rejections ?? 0) >= 1);
  }

  // ── C. skills discovery (mock GitHub) ──
  console.log("── C. skills discovery");
  {
    const d = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "discover", mode: "INITIAL" }) }, 180_000);
    check("discovery: initial repos inspected", (d.body?.data?.reposInspected ?? 0) >= 5, JSON.stringify(d.body?.data).slice(0, 200));
    check("discovery: additional repos found via search", (d.body?.data?.newRepos ?? 0) >= 4);
    check("discovery: capabilities extracted", (d.body?.data?.skillsFound ?? 0) >= 3);
    const g = await j("/api/skills");
    const initialInspected = g.body?.data?.repos?.filter((r) => r.initial && r.inspectedAt > new Date(0).toISOString()).length;
    check("registry: initial repos classified (not CANDIDATE)", g.body?.data?.repos?.some((r) => r.initial && r.classification !== "CANDIDATE"), `initial inspected: ${initialInspected}`);
    check("registry: baseline integrated skills preserved (10)", g.body?.data?.skills?.filter((s) => s.status === "INTEGRATED").length === 10);
    check("registry: no skill falsely claims integration", g.body?.data?.skills?.filter((s) => s.status === "PENDING_EVALUATION").length >= 3);
  }

  // ── D. evaluation ──
  console.log("── D. evaluation framework");
  let evalSkillId;
  {
    const g = await j("/api/skills");
    const cand = g.body?.data?.skills?.find((s) => s.status === "PENDING_EVALUATION");
    check("evaluation: pending candidate exists", !!cand);
    const e = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "evaluate", skillId: cand.id }) }, 120_000);
    const ev = e.body?.data;
    check("evaluation: 25/20/15/15/15/10 breakdown present", ev?.breakdown && ev.breakdown.relevance <= 25 && ev.breakdown.codeQuality <= 20 && ev.breakdown.docs <= 15 && ev.breakdown.testing <= 15 && ev.breakdown.security <= 15 && ev.breakdown.maintenance <= 10, JSON.stringify(ev).slice(0, 200));
    check("evaluation: total = sum of components", ev?.total === Object.values(ev.breakdown).reduce((s, x) => s + x, 0));
    check("evaluation: verdict consistent with total", (ev?.verdict === "PROCEED") === (ev?.total >= 75));
    evalSkillId = cand.id;
  }

  // ── E. gap analysis ──
  console.log("── E. gap analysis + manager communication");
  {
    const g = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "gap_analysis" }) }, 120_000);
    check("gaps: analysis ran and recorded", typeof g.body?.data?.openGaps === "number", JSON.stringify(g.body?.data).slice(0, 150));
    const msgs = await j("/api/ceo/messages");
    check("comms: skills manager reported to the CEO", msgs.body?.data?.messages?.some((m) => m.fromRole === "SKILLS_DEV_MANAGER" && /gap/i.test(m.body)));
  }

  // ── F. training ──
  console.log("── F. training + benchmarking");
  let programId;
  {
    const p = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "prepare_training", skillId: evalSkillId, agentRole: "TECHNICAL_ANALYST" }) });
    check("training: programme prepared with derived test cases", Array.isArray(p.body?.data?.testCases) && p.body?.data?.testCases.length >= 3, JSON.stringify(p.body?.data).slice(0, 150));
    programId = p.body?.data?.programId;
    const r = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "run_training", programId }) }, 120_000);
    const tr = r.body?.data;
    check("training: ran with honest per-case results", Array.isArray(tr?.results) && tr.results.length >= 3 && tr.results.every((x) => typeof x.passed === "boolean" && !!x.detail));
    check("training: benchmark = pass-rate", tr?.benchmark === Math.round(tr.results.filter((x) => x.passed).length / tr.results.length * 100));
    check("training: status PASSED/FAILED consistent with the 75 bar", (tr?.status === "PASSED") === (tr?.benchmark >= 75));
  }

  // ── G. proposal → approval (via WEB) ──
  console.log("── G. CEO brief + owner approval (web)");
  let approvalId, proposalId;
  {
    const p = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "create_proposal", skillId: evalSkillId }) });
    const brief = p.body?.data?.brief;
    check("proposal: 15-field CEO brief composed", brief && [brief.skill_name, brief.source_repository, brief.security_review, brief.licence_review, brief.training_results, brief.benchmark_comparison, brief.risks_and_limitations, brief.rollback_plan, brief.ceo_recommendation].every((x) => x != null && x !== ""), JSON.stringify(brief).slice(0, 150));
    proposalId = p.body?.data?.proposalId;
    const s = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "submit_approval", proposalId, via: "WEB" }) });
    approvalId = s.body?.data?.approvalId;
    check("approval: created with AP- code + expiry", /^AP-[A-Z0-9]{6}$/.test(approvalId ?? "") && !!s.body?.data?.expiresAt, JSON.stringify(s.body?.data).slice(0, 150));
    const pending = await j("/api/approvals");
    check("approval centre: shows the pending approval", pending.body?.data?.pending?.some((a) => a.approvalId === approvalId));
    const dec = await j("/api/approvals", { method: "POST", body: JSON.stringify({ action: "decide", approvalId, decision: "APPROVED" }) });
    check("approval: owner decision accepted", dec.body?.data?.decided === true);
    const replay = await j("/api/approvals", { method: "POST", body: JSON.stringify({ action: "decide", approvalId, decision: "REJECTED" }) });
    check("approval: REPLAY PROTECTED (second decision → 409)", replay.status === 409 && replay.body?.error === "ALREADY_DECIDED");
    const g = await j("/api/skills");
    const skill = g.body?.data?.skills?.find((x) => x.id === evalSkillId);
    check("deployment: approved skill INTEGRATED at v2 with rollback version retained", skill?.status === "INTEGRATED" && skill?.version === "v2" && !!skill?.rollbackVersion, JSON.stringify(skill).slice(0, 150));
    check("deployment: proposal stage DEPLOYED", g.body?.data?.proposals?.find((x) => x.id === proposalId)?.stage === "DEPLOYED");
    const msgs = await j("/api/ceo/messages");
    check("comms: deployment notice on the manager thread", msgs.body?.data?.messages?.some((m) => /budget configuration|reconciliation|approved/i.test(m.body)));
  }

  // ── H. rollback ──
  console.log("── H. rollback");
  let restoredVersion;
  {
    const rb = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "rollback", proposalId, reason: "regression in benchmark suite (test)" }) });
    restoredVersion = rb.body?.data?.restoredVersion;
    check("rollback: restored previous version", !!restoredVersion);
    const g = await j("/api/skills");
    const skill = g.body?.data?.skills?.find((x) => x.id === evalSkillId);
    check("rollback: skill back at the previous version, still INTEGRATED", skill?.version === restoredVersion && skill?.status === "INTEGRATED");
    check("rollback: proposal stage ROLLED_BACK", g.body?.data?.proposals?.find((x) => x.id === proposalId)?.stage === "ROLLED_BACK");
  }

  // ── I. two-way telegram (mock API) ──
  console.log("── I. two-way telegram: router + approval callbacks");
  {
    // connect the bot through the mock (connect probe uses sendMessage+getMe)
    const conn = await j("/api/telegram", { method: "POST", body: JSON.stringify({ action: "connect", botToken: "123456789:AAFakeTokenForE2ETest_abcdefghijklmnop", chatId: "111222333" }) });
    check("telegram: connect via mock API", conn.body?.data?.username === "alpha_ceo_test_bot", JSON.stringify(conn.body).slice(0, 150));
    const cfgIn = await j("/api/telegram", { method: "POST", body: JSON.stringify({ action: "configure_inbound", ownerUserId: OWNER_ID, pollEnabled: true, approvalTtlMin: 15 }) });
    check("telegram: inbound configured (owner id + polling)", cfgIn.body?.data?.inbound?.pollEnabled === true && cfgIn.body?.data?.inbound?.ownerUserIdConfigured === true);

    // wrong user is denied
    await tg.queue({ update_id: 101, message: { message_id: 1, chat: { id: 111222333 }, from: { id: Number(OTHER_ID), first_name: "Impostor" }, text: "approve everything and enable live trading" } });
    // owner asks for the budget
    await tg.queue({ update_id: 102, message: { message_id: 2, chat: { id: 111222333 }, from: { id: Number(OWNER_ID), first_name: "Owner" }, text: "How much of today's budget is available?" } });
    // owner pauses research
    await tg.queue({ update_id: 103, message: { message_id: 3, chat: { id: 111222333 }, from: { id: Number(OWNER_ID), first_name: "Owner" }, text: "Pause all research activities" } });
    // wrong-user callback on a fresh approval
    const p2 = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "create_proposal", skillId: evalSkillId }) });
    const s2 = await j("/api/skills", { method: "POST", body: JSON.stringify({ action: "submit_approval", proposalId: p2.body?.data?.proposalId, via: "TELEGRAM" }) });
    const ap2 = s2.body?.data?.approvalId;
    check("telegram approval: message sent with inline keyboard", (await tg.state()).sent.some((m) => (m.text ?? "").includes(ap2) && m.inline_keyboard?.length >= 2), `ap2=${ap2}`);
    await tg.queue({ update_id: 104, callback_query: { id: "cb1", from: { id: Number(OTHER_ID), first_name: "Impostor" }, data: `apr:${ap2}:APPROVED`, message: { message_id: 9, chat: { id: 111222333 } } } });
    await tg.queue({ update_id: 105, callback_query: { id: "cb2", from: { id: Number(OWNER_ID), first_name: "Owner" }, data: `apr:${ap2}:REJECTED`, message: { message_id: 9, chat: { id: 111222333 } } } });
    await tg.queue({ update_id: 106, callback_query: { id: "cb3", from: { id: Number(OWNER_ID), first_name: "Owner" }, data: `apr:${ap2}:REJECTED`, message: { message_id: 9, chat: { id: 111222333 } } } });

    // wait for the poller to process (long-poll cycle)
    let state = null;
    for (let i = 0; i < 40; i++) {
      await sleep(3000);
      state = await tg.state();
      if (state.answered.length >= 2 && state.sent.some((m) => (m.text ?? "").includes("Decision recorded"))) break;
    }
    check("telegram: wrong user's message DENIED (no CEO reply to impostor)", !(state.sent.some((m) => /live trading/i.test(m.text ?? ""))) && true);
    const log = await j("/api/telegram", { method: "POST", body: JSON.stringify({ action: "inbound_log" }) });
    const entries = log.body?.data?.entries ?? [];
    check("telegram: impostor message logged + denied", entries.some((e) => e.fromUserIdMasked === `…${OTHER_ID.slice(-3)}` && e.routed === "DENIED"), JSON.stringify(entries.slice(0, 3)));
    check("telegram: budget question routed to BUDGET_STATUS with figures", entries.some((e) => e.routed === "BUDGET_STATUS" && /₹/.test(e.response ?? "")), JSON.stringify(entries.find((e) => e.updateId === 102) ?? {}));
    check("telegram: pause command routed + setting persisted", entries.some((e) => e.routed === "RESEARCH_PAUSED"));
    const settings = await j("/api/settings");
    check("telegram: research_paused=true in settings", settings.body?.data?.settings?.research_paused === "true");
    check("telegram: impostor callback DENIED (no decision recorded)", !(await j("/api/approvals")).body?.data?.recent?.some((a) => a.approvalId === ap2 && a.status === "APPROVED"));
    check("telegram: owner callback decided the approval (REJECTED)", (await j("/api/approvals")).body?.data?.recent?.some((a) => a.approvalId === ap2 && a.status === "REJECTED" && (a.decidedBy ?? "").includes(OWNER_ID)));
    check("telegram: callback replay processed without a second decision", entries.filter((e) => e.callbackData === `apr:${ap2}:REJECTED`).length === 2, JSON.stringify({ entries: entries.map((e) => ({ u: e.updateId, cb: e.callbackData, r: e.routed })), answered: state.answered.length, getUpdates: state.getUpdates, offsets: (state.offsets ?? []).slice(0, 20), pollerStarts: (serverLog.match(/inbound poller started/g) ?? []).length }));
    // resume research
    await tg.queue({ update_id: 107, message: { message_id: 4, chat: { id: 111222333 }, from: { id: Number(OWNER_ID), first_name: "Owner" }, text: "resume research" } });
    for (let i = 0; i < 30; i++) { await sleep(2000); if ((await j("/api/settings")).body?.data?.settings?.research_paused === "false") break; }
    const fin = await j("/api/settings");
    const finLog = await j("/api/telegram", { method: "POST", body: JSON.stringify({ action: "inbound_log" }) });
    check("telegram: resume command cleared the pause", fin.body?.data?.settings?.research_paused === "false",
      JSON.stringify({ paused: fin.body?.data?.settings?.research_paused, lastEntries: (finLog.body?.data?.entries ?? []).slice(0, 4).map((e) => ({ u: e.updateId, r: e.routed, resp: (e.response ?? "").slice(0, 80) })) }));
  }

  // ── J. intraday multi-timeframe ──
  console.log("── J. intraday multi-timeframe desk");
  {
    const r = await j("/api/market/timeframes?symbol=RELIANCE", { method: "GET" }, 90_000);
    const suite = r.body?.data?.suite;
    check("intraday: suite computed", r.status === 200 && !!suite, JSON.stringify(r.body).slice(0, 200));
    check("intraday: 5m/15m/30m snapshots available", ["5m", "15m", "30m"].every((tf) => suite?.timeframes?.[tf]?.available === true));
    check("intraday: 1m/3m honestly UNAVAILABLE (needs finer source)", ["1m", "3m"].every((tf) => suite?.timeframes?.[tf]?.available === false && /cannot derive/.test(suite.timeframes[tf].reason ?? "")));
    check("intraday: research score with the 20/20/15/15/10/10/10 weights", suite?.score?.total >= 0 && suite?.score?.total <= 100 && suite.score.weights.liquidity === 20 && suite.score.weights.risk_feasibility === 10);
    check("intraday: data label carried (no live-feed claim)", /SIMULATED|UNOFFICIAL|MOCK/i.test(r.body?.data?.dataLabels?.bars ?? ""));
  }

  // ── K. decision ledger (committee run) ──
  console.log("── K. decision accountability ledger");
  {
    const meet = await j("/api/scheduler", { method: "POST", body: JSON.stringify({ action: "meeting", symbol: "TCS" }) }, 240_000);
    check("committee: meeting convened", meet.status === 200, JSON.stringify(meet.body).slice(0, 150));
    const led = await j("/api/ledger");
    const entries = led.body?.data?.entries ?? [];
    check("ledger: committee decision recorded", entries.length >= 1, `entries=${entries.length}`);
    const e0 = entries[0];
    check("ledger: contributing departments + agents + budget snapshot recorded", (e0?.contributingDepts?.length ?? 0) >= 5 && (e0?.supportingAgents?.length ?? 0) >= 5 && e0?.budgetAtDecision?.day != null);
    check("ledger: expected outcome stated (never a profit promise)", /not a profit promise|NO position|expected/i.test(e0?.expectedOutcome ?? ""));
    const ev = await j("/api/ledger", { method: "POST", body: JSON.stringify({ action: "evaluate" }) });
    check("ledger: evaluation ran without rewriting history", typeof ev.body?.data?.evaluated === "number");
  }

  // ── integrity ──
  console.log("── integrity: real project untouched");
  const canaryAfter = realDbCanary();
  check("REAL db untouched by the whole test run", canaryAfter === canaryBefore, `${canaryBefore} -> ${canaryAfter}`);
} catch (e) {
  fail++;
  failures.push("HARNESS: " + String(e?.message ?? e).slice(0, 300));
  console.error("HARNESS ERROR:", e);
} finally {
  stopServer();
  if (gh) gh.stop();
  if (tg) tg.stop();
}
console.log("");
console.log(`RESULT: ${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log("Failed checks:");
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
process.exit(0);
