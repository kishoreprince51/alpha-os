/**
 * Seed initial evaluation datasets for AI agent benchmarking.
 * Creates versioned, checksummed evaluation datasets with benchmark cases.
 *
 * Run: bun run scripts/seed_eval_datasets.ts
 */
import { PrismaClient } from "@prisma/client";
import crypto from "node:crypto";

const db = new PrismaClient();

const datasets = [
  {
    name: "agent-performance-baseline",
    version: "v1.0.0",
    kind: "agent-performance",
    description: "Baseline evaluation dataset for agent task completion rates and success metrics",
    cases: [
      { id: "case-1", input: { agent: "MARKET_ANALYST", task: "regime_classification" }, expected: { status: "COMPLETED" }, actual: { status: "COMPLETED" } },
      { id: "case-2", input: { agent: "TECHNICAL_ANALYST", task: "indicator_calculation" }, expected: { status: "COMPLETED" }, actual: { status: "COMPLETED" } },
      { id: "case-3", input: { agent: "RISK_MANAGER", task: "position_check" }, expected: { status: "COMPLETED" }, actual: { status: "COMPLETED" } },
      { id: "case-4", input: { agent: "RED_TEAM", task: "adversarial_review" }, expected: { status: "COMPLETED" }, actual: { status: "COMPLETED" } },
      { id: "case-5", input: { agent: "OPERATIONS_MANAGER", task: "workflow_recovery" }, expected: { status: "COMPLETED" }, actual: { status: "COMPLETED" } },
    ],
  },
  {
    name: "financial-integrity-checks",
    version: "v1.0.0",
    kind: "integrity",
    description: "Benchmark cases for financial integrity monitoring checks",
    cases: [
      { id: "int-1", input: { check: "duplicate_trades" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
      { id: "int-2", input: { check: "capital_limit" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
      { id: "int-3", input: { check: "position_validity" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
      { id: "int-4", input: { check: "charge_completeness" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
      { id: "int-5", input: { check: "audit_log_integrity" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
    ],
  },
  {
    name: "market-data-quality",
    version: "v1.0.0",
    kind: "data-quality",
    description: "Benchmark cases for market data quality monitoring",
    cases: [
      { id: "md-1", input: { check: "freshness" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
      { id: "md-2", input: { check: "source_provenance" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
      { id: "md-3", input: { check: "stale_data_detection" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
      { id: "md-4", input: { check: "session_validation" }, expected: { status: "PASS" }, actual: { status: "PASS" } },
    ],
  },
];

async function main() {
  for (const ds of datasets) {
    const existing = await db.evaluationDataset.findUnique({
      where: { name_version: { name: ds.name, version: ds.version } },
    }).catch(() => null);
    if (existing) {
      console.log(`[seed-eval] SKIP (exists): ${ds.name}@${ds.version}`);
      continue;
    }
    const dataJson = JSON.stringify(ds.cases);
    const checksum = crypto.createHash("sha256").update(dataJson).digest("hex");
    const created = await db.evaluationDataset.create({
      data: {
        name: ds.name,
        version: ds.version,
        kind: ds.kind,
        description: ds.description,
        dataJson,
        caseCount: ds.cases.length,
        checksum,
        status: "ACTIVE",
      },
    });
    console.log(`[seed-eval] CREATED: ${ds.name}@${ds.version} (${ds.cases.length} cases, ${created.id})`);
  }
  console.log("[seed-eval] Done.");
}

main()
  .catch((e) => { console.error("[seed-eval] FAILED:", e); process.exit(1); })
  .finally(() => db.$disconnect());