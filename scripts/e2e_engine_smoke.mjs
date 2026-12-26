// Smoke test for new engine API routes (vectorized, replay, vectordb, qdp).
// Run: node scripts/e2e_engine_smoke.mjs (requires running dev server + auth)
// Honest scope: checks that routes respond with ok/error, not full functional E2E.
import http from "node:http";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const PASSWORD = process.env.E2E_PASSWORD || "AlphaOS@2026Admin!";

function req(method, path, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const data = body ? JSON.stringify(body) : null;
    const r = http.request(url, { method, headers: { "Content-Type": "application/json" } }, (res) => {
      let buf = "";
      res.on("data", (c) => (buf += c));
      res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf) }); }
        catch { resolve({ status: res.statusCode, body: buf }); }
      });
    });
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

async function main() {
  console.log("Engine smoke test —", BASE);
  const tests = [
    { name: "vectorized risk", path: "/api/vectorized", body: { command: "risk", returns: [0.01, -0.02, 0.03] } },
    { name: "qdp pipeline_status", path: "/api/qdp", body: { command: "pipeline_status", strategy: { name: "Test", family: "TREND_FOLLOWING" } } },
    { name: "vectordb stats", path: "/api/vectordb", body: { command: "stats" } },
    { name: "replay validate_dataset", path: "/api/replay", body: { command: "validate_dataset", bars: [{ ts: "2024-01-01", open: 100, high: 101, low: 99, close: 100.5, volume: 1000 }] } },
  ];
  let passed = 0;
  for (const t of tests) {
    try {
      const r = await req("POST", t.path, t.body);
      const ok = r.status < 500;
      console.log(`  ${ok ? "PASS" : "FAIL"} ${t.name} → ${r.status}`);
      if (ok) passed++;
    } catch (e) {
      console.log(`  FAIL ${t.name} → ${e.message}`);
    }
  }
  console.log(`\n${passed}/${tests.length} passed`);
  process.exit(passed === tests.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
