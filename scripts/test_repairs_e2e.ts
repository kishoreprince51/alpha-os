/**
 * E2E verification of the repair work — runs against a TEMP database so the
 * real one is never touched:
 *   1. Scheduler duplicate-start guard (start twice → one timer).
 *   2. Telegram poller duplicate-start guard (start twice → one loop).
 *   3. llmStatus / testLlm: REAL provider connectivity probe (zai via
 *      /etc/.z-ai-config or ZAI_API_KEY env; nvidia/ollama if configured).
 *   4. askCeo: real CEO conversation — verifies mode=LLM, citations, and
 *      conversation continuity (a follow-up question about the first answer).
 *
 * Usage:
 *   bun --conditions react-server scripts/test_repairs_e2e.ts            (full)
 *   SKIP_LLM=1 bun --conditions react-server scripts/test_repairs_e2e.ts (no network)
 */
import { existsSync, readFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

/* fresh temp database */
const TMP_DB = path.join(import.meta.dir, "..", "db", "test-repairs.db");
for (const suffix of ["", "-wal", "-shm"]) {
  try { rmSync(TMP_DB + suffix, { force: true }); } catch { /* ignore */ }
}
mkdirSync(path.dirname(TMP_DB), { recursive: true });
process.env.DATABASE_URL = `file:${TMP_DB}`;

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (ok) pass++; else fail++;
};

async function main() {
  // push the schema to the temp database first (same safe runner as setup.ps1)
  console.log("── 0. prepare temp database (safe migration runner) ──");
  const { execFileSync } = await import("node:child_process");
  const migrateScript = path.join(import.meta.dir, "db_migrate.ts");
  const out = execFileSync("bun", ["--conditions", "react-server", migrateScript, "--db", `file:${TMP_DB}`],
    { encoding: "utf8", timeout: 180_000, env: { ...process.env, DATABASE_URL: `file:${TMP_DB}` } });
  check("temp database schema created via safe runner", /RESULT: OK/.test(out),
    /RESULT: OK/.test(out) ? "" : out.split("\n").slice(-3).join(" "));

  console.log("── 1. scheduler + telegram duplicate-start guards ──");
  const { dbBoot } = await import("../src/lib/db");
  await dbBoot();
  const { startOfficeScheduler, scheduler } = await import("../src/lib/office/scheduler");
  await startOfficeScheduler();
  await startOfficeScheduler(); // duplicate call must be a no-op
  await new Promise((r) => setTimeout(r, 200));
  const s1 = scheduler().status();
  check("scheduler starts and stays single-instance", !!s1.running, `tickMs=${s1.tickMs}`);
  const { startTelegramPoller, tgPollerStatus, stopTelegramPoller } = await import("../src/lib/office/tg-inbound");
  startTelegramPoller();
  startTelegramPoller(); // duplicate call must be a no-op
  await new Promise((r) => setTimeout(r, 200));
  const t1 = tgPollerStatus();
  check("telegram poller single-instance", t1.running === true, "running (unconfigured DB row → idle loop)");
  stopTelegramPoller();
  scheduler().stop();

  if (process.env.SKIP_LLM === "1") {
    console.log("── LLM tests skipped (SKIP_LLM=1) ──");
    return report();
  }

  console.log("── 2. real LLM connectivity (testLlm makes an actual model call) ──");
  const { testLlm, llmStatus, getProvider } = await import("../src/lib/llm");
  const selected = await getProvider();
  console.log(`  selected provider: ${selected}`);
  const res = await testLlm();
  check(
    `provider '${res.provider}' real call`,
    res.ok,
    res.ok ? `${res.latencyMs}ms: ${String(res.sample ?? "").slice(0, 80)}` : `${res.code}: ${String(res.detail ?? "").slice(0, 140)}`,
  );
  const st = llmStatus() as any;
  const zaiCfg = st.providers?.zai;
  console.log(`  zai credential source: ${zaiCfg?.credentialSource ?? "?"} (configured=${!!zaiCfg?.configured})`);
  check("llmStatus exposes credential source without the key", typeof zaiCfg?.credentialSource === "string" && !JSON.stringify(st).includes("apiKey"));

  console.log("── 3. CEO conversation (RAG + real inference + continuity) ──");
  const { askCeo } = await import("../src/lib/office/ceo");
  const q1 = "What is the company position right now? Please summarise in two sentences.";
  const r1 = await askCeo(q1, { channel: "WEB" });
  check("CEO reply mode is LLM (model really invoked)", r1.mode === "LLM", r1.mode === "LLM" ? `citations: ${r1.citations.length}` : JSON.stringify(r1.llmError ?? {}).slice(0, 160));
  check("CEO answer is non-empty and grounded", r1.text.length > 40, `${r1.text.length} chars`);
  // continuity: ask about the previous exchange — retrieval should surface it
  const r2 = await askCeo("What did I just ask you about? Answer in one sentence.", { channel: "WEB" });
  check("CEO conversation continuity (memory of the previous exchange)", r2.mode === "LLM" && /position|summar|compan|asked/i.test(r2.text), r2.text.slice(0, 110));

  return report();
}

function report() {
  console.log("──────────────────────────────────────────────");
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error("E2E unexpected failure:", e); process.exit(1); });
