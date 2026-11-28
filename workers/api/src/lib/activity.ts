import { eq } from "drizzle-orm";
import { activityLog, companies } from "@ciutatis/db-cloudflare";
import type { Db } from "@ciutatis/db-cloudflare";

export interface LogActivityParams {
  companyId: string;
  governmentId?: string | null;
  actorType: "agent" | "user" | "system";
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  agentId?: string | null;
  runId?: string | null;
  details?: Record<string, unknown> | null;
}

export async function logActivity(db: Db, params: LogActivityParams) {
  const governmentId = params.governmentId ?? await db
    .select({ governmentId: companies.governmentId })
    .from(companies)
    .where(eq(companies.id, params.companyId))
    .then((rows) => rows[0]?.governmentId ?? null);
  if (!governmentId) {
    throw new Error(`Company ${params.companyId} has no government`);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.insert(activityLog).values({
    id,
    companyId: params.companyId,
    governmentId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    agentId: params.agentId ?? null,
    runId: params.runId ?? null,
    details: params.details ?? null,
    createdAt: now,
  });
}
