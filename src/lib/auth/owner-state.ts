import { db } from "@/lib/db";

export async function getOwnerInitializationState(): Promise<{
  ownerExists: boolean;
  setupLocked: boolean;
}> {
  const owner = await db.owner.findUnique({ where: { id: "singleton" }, select: { id: true } });
  if (owner) {
    await db.$executeRaw`INSERT INTO "OwnerSetupLock" ("id") VALUES (${"singleton"}) ON CONFLICT ("id") DO NOTHING`;
    return { ownerExists: true, setupLocked: true };
  }
  const lock = await db.ownerSetupLock.findUnique({ where: { id: "singleton" }, select: { id: true } });
  return {
    ownerExists: false,
    setupLocked: !!lock,
  };
}
