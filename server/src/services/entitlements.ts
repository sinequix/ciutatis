import { and, eq, not, sql } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { agents, companies, governmentEntitlements } from "@paperclipai/db";
import { forbidden, HttpError, notFound } from "../errors.js";

async function governmentIdForCompany(db: Db, companyId: string) {
  const company = await db
    .select({ governmentId: companies.governmentId })
    .from(companies)
    .where(eq(companies.id, companyId))
    .then((rows) => rows[0] ?? null);
  if (!company) throw notFound("Company not found");
  return company.governmentId;
}

export async function getEntitlementBool(
  db: Db,
  governmentId: string,
  key: string,
  fallback: boolean,
) {
  const row = await db
    .select({ valueBool: governmentEntitlements.valueBool })
    .from(governmentEntitlements)
    .where(and(eq(governmentEntitlements.governmentId, governmentId), eq(governmentEntitlements.key, key)))
    .then((rows) => rows[0] ?? null);
  return row?.valueBool ?? fallback;
}

export async function getEntitlementInt(
  db: Db,
  governmentId: string,
  key: string,
  fallback: number,
) {
  const row = await db
    .select({ valueInt: governmentEntitlements.valueInt })
    .from(governmentEntitlements)
    .where(and(eq(governmentEntitlements.governmentId, governmentId), eq(governmentEntitlements.key, key)))
    .then((rows) => rows[0] ?? null);
  return row?.valueInt ?? fallback;
}

export async function assertPortalPublicEnabled(db: Db, companyId: string) {
  const governmentId = await governmentIdForCompany(db, companyId);
  const enabled = await getEntitlementBool(db, governmentId, "portal.public_enabled", false);
  if (!enabled) throw forbidden("entitlement_denied");
}

export async function assertAgentCapacity(db: Db, companyId: string) {
  const governmentId = await governmentIdForCompany(db, companyId);
  const maxCount = await getEntitlementInt(db, governmentId, "agents.max_count", 10);
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(agents)
    .innerJoin(companies, eq(agents.companyId, companies.id))
    .where(and(eq(companies.governmentId, governmentId), not(eq(agents.status, "terminated"))));
  if (Number(row?.total ?? 0) >= maxCount) {
    throw new HttpError(402, "agents.max_count");
  }
}
