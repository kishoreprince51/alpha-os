// Local resource benchmark for the vector/RAG subsystem (no external services).
// Run: DATABASE_URL=file:../db/test-bench-rag.db bun run scripts/benchmark_vector_rag.mjs
import fs from "node:fs";
import path from "node:path";

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to benchmark against the production DB. Use DATABASE_URL=file:../db/test-bench-rag.db");
  process.exit(1);
}
const { db } = await import("../src/lib/db.ts");
const kis = await import("../src/lib/knowledge/index.ts");

function rssMb() { return Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10; }
function cpuMs() { const c = process.cpuUsage(); return Math.round((c.user + c.system) / 1000 * 10) / 10; }

const topics = [
  "momentum breakout strategy on NSE equities with volume confirmation",
  "risk management stop loss and position sizing rules for intraday trading",
  "options greeks delta gamma theta vega and implied volatility surface",
  "market microstructure order flow liquidity and execution slippage",
  "backtest walk-forward validation and out-of-sample robustness",
  "machine learning feature engineering leakage and purged cross-validation",
  "portfolio construction sector concentration and drawdown limits",
  "trading journal review process and post-trade forensics",
];
const docs = 48;
const rssBefore = rssMb();
const cpuBefore = cpuMs();
const t0 = performance.now();
let stored = 0;
for (let i = 0; i < docs; i++) {
  const base = topics[i % topics.length];
  const content = [
    `Document ${i + 1}: ${base}.`,
    "This research note explains the method, its assumptions and limitations in detail.",
    "It records evidence labels, risk controls and validation requirements for Alpha OS.",
    "Paragraph three repeats key concepts with different wording to exercise chunking and ranking.",
  ].join(" ");
  const r = await kis.ingestDocument({
    collection: i % 3 === 0 ? "STRATEGY_RESEARCH" : i % 3 === 1 ? "RISK_PORTFOLIO" : "MARKET_RESEARCH",
    title: `Benchmark document ${i + 1} — ${topics[i % topics.length].split(" ").slice(0, 3).join(" ")}`,
    content, department: i % 2 === 0 ? "QUANT_RESEARCH" : "RISK_MGMT", accessScope: "OFFICE",
    sourceType: "INTERNAL",
  });
  if (r.status === "STORED") stored++;
}
const ingestMs = performance.now() - t0;
const rssAfterIngest = rssMb();
const cpuAfterIngest = cpuMs();

const queries = [
  "how to avoid large losses on intraday trades",
  "option volatility and greek exposures",
  "liquidity and slippage in execution",
  "walk forward validation avoids overfitting",
  "sector concentration risk in portfolio",
  "post trade review lessons",
];
let totalSearchMs = 0, hits = 0;
const latencies = [];
for (let round = 0; round < 3; round++) {
  for (const q of queries) {
    const t = performance.now();
    const out = await kis.searchKnowledgeDetailed({ query: q, mode: "hybrid", topK: 8 });
    const dt = performance.now() - t;
    latencies.push(dt);
    totalSearchMs += dt;
    hits += out.results.length;
  }
}
const rssAfterSearch = rssMb();
const cpuAfterSearch = cpuMs();
const chunks = await db.knowledgeChunkK.count();
const vectors = await db.vectorRecord.count();
let dbBytes = null;
try {
  const url = process.env.DATABASE_URL;
  const p = path.resolve(process.cwd(), "prisma", url.startsWith("file:") ? url.slice(5).split("?")[0] : url);
  if (fs.existsSync(p)) dbBytes = fs.statSync(p).size;
} catch { /* ignore */ }

const sorted = [...latencies].sort((a, b) => a - b);
const result = {
  measuredAt: new Date().toISOString(),
  environment: { platform: process.platform, arch: process.arch, node: process.version, bun: process.versions.bun ?? null },
  workload: { documents: docs, stored, chunks, vectorRecords: vectors, queries: latencies.length },
  ingest: { totalMs: Math.round(ingestMs), perDocumentMs: Math.round(ingestMs / Math.max(1, docs)), rssBeforeMb: rssBefore, rssAfterMb: rssAfterIngest, cpuMs: Math.round(cpuAfterIngest - cpuBefore) },
  retrieval: { totalMs: Math.round(totalSearchMs), avgMs: Math.round((totalSearchMs / latencies.length) * 10) / 10, p95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10, maxMs: Math.round(Math.max(...latencies) * 10) / 10, totalHits: hits, rssAfterMb: rssAfterSearch, cpuMs: Math.round(cpuAfterSearch - cpuAfterIngest) },
  storage: { dbBytes, approxMb: dbBytes ? Math.round((dbBytes / (1024 * 1024)) * 100) / 100 : null },
  note: "In-process local benchmark on Linux container; Windows low-memory behaviour depends on the same SQLite backend with no external service.",
};
fs.mkdirSync(path.join(process.cwd(), "reports"), { recursive: true });
fs.writeFileSync(path.join(process.cwd(), "reports", "rag_benchmark.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
process.exit(0);
