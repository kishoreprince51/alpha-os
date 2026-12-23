import { PrismaClient } from "@prisma/client";
const p = new PrismaClient();
const s = await p.strategyRegistry.findUnique({ where: { code: "AUDIT_TEST_STRATEGY" }, select: { id: true } });
console.log(JSON.stringify(s));
await p.$disconnect();
