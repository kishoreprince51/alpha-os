/** Append-only audit trail. Failures to log must not crash business flows,
 *  but they are shouted in the server log. */
import { db } from "@/lib/db";

export type AuditActor = "USER" | "SYSTEM" | string; // e.g. "AGENT:MASTER_MANAGER"

export async function audit(
  actor: AuditActor,
  action: string,
  entity: string,
  entityId: string | null | undefined,
  summary: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actor,
        action,
        entity,
        entityId: entityId ?? null,
        summary,
        detailsJson: JSON.stringify(details).slice(0, 8000),
      },
    });
  } catch (e) {
    console.error("[audit] failed to write audit entry:", e);
  }
}

/** Redact obvious secret-looking strings from anything we might log. */
export function redact<T>(obj: T): T {
  if (obj === null || typeof obj !== "object") return obj;
  const clone: any = Array.isArray(obj) ? [...(obj as any)] : { ...(obj as any) };
  for (const k of Object.keys(clone)) {
    if (/api[_-]?key|secret|token|password|totp/i.test(k)) clone[k] = "***REDACTED***";
    else if (typeof clone[k] === "object" && clone[k]) clone[k] = redact(clone[k]);
  }
  return clone;
}
