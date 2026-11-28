import type { Db } from "@paperclipai/db";
import { auditLog } from "@paperclipai/db";
import { redactCurrentUserValue } from "../log-redaction.js";
import { sanitizeRecord } from "../redaction.js";

export interface LogAuditInput {
  governmentId?: string | null;
  actorType: "user" | "agent" | "plugin" | "system";
  actorId: string;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  details?: Record<string, unknown> | null;
  requestId?: string | null;
  ip?: string | null;
}

export async function logAudit(db: Db, input: LogAuditInput) {
  const sanitized = input.details ? sanitizeRecord(input.details) : null;
  const details = sanitized ? redactCurrentUserValue(sanitized) : null;
  await db.insert(auditLog).values({
    governmentId: input.governmentId ?? null,
    actorType: input.actorType,
    actorId: input.actorId,
    actorRole: input.actorRole ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    details,
    requestId: input.requestId ?? null,
    ip: input.ip ?? null,
  });
}
