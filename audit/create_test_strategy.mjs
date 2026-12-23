import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();
await p.strategyRegistry.upsert({
  where: { code: "AUDIT_TEST_STRATEGY" },
  create: {
    code: "AUDIT_TEST_STRATEGY",
    name: "Audit test strategy",
    version: "0.0.0-audit",
    status: "APPROVED",
    eligibilityStatus: "LIVE_AUTHORIZED",
    provenance: "TEST_ONLY audit fixture, isolated test database",
  },
  update: { eligibilityStatus: "LIVE_AUTHORIZED" },
});
console.log("strategy fixture created/updated in isolated test database");
await p.$disconnect();
