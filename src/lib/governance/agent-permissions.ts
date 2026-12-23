import "server-only";
import { db } from "@/lib/db";

export async function grantPermission(agentRole: string, permission: string, grantedBy = "SYSTEM") {
  return db.agentPermission.upsert({
    where: { agentRole_permission: { agentRole, permission } },
    create: { agentRole, permission, granted: true, grantedBy },
    update: { granted: true, grantedBy },
  });
}

export async function revokePermission(agentRole: string, permission: string) {
  return db.agentPermission.upsert({
    where: { agentRole_permission: { agentRole, permission } },
    create: { agentRole, permission, granted: false },
    update: { granted: false },
  });
}

export async function hasPermission(agentRole: string, permission: string) {
  const p = await db.agentPermission.findUnique({ where: { agentRole_permission: { agentRole, permission } } });
  return !!p?.granted;
}

export async function listPermissions(agentRole: string) {
  return db.agentPermission.findMany({ where: { agentRole } });
}
