import type { AppContext, Actor } from "./types.js";
import { and, eq } from "drizzle-orm";
import { companyMemberships, principalPermissionGrants } from "@ciutatis/db-cloudflare";
// Civic permission keys extend upstream PermissionKey (e.g. "agents:pause", "tasks:checkout").
import { grantsForHumanRole, parseHumanRole, type CivicPermissionKey } from "@ciutatis/civic-shared";
import { forbidden, unauthorized } from "./errors.js";

/**
 * Assert the current actor is a board member (human operator).
 * Throws 403 if not.
 */
export function assertBoard(c: AppContext): asserts c is AppContext & { var: { actor: Extract<Actor, { type: "board" }> } } {
  const actor = c.get("actor");
  if (actor.type !== "board") {
    throw forbidden("Board access required");
  }
}

/**
 * Assert the current actor has access to the given company.
 * - Agents can only access their own company.
 * - Board users need membership or instance admin.
 * - None actors are rejected.
 */
export function assertCompanyAccess(c: AppContext, companyId: string): void {
  const actor = c.get("actor");
  if (actor.type === "none") {
    throw unauthorized();
  }
  if (actor.type === "agent" && actor.companyId !== companyId) {
    throw forbidden("Agent key cannot access another company");
  }
  if (actor.type === "board" && actor.source !== "local_implicit" && !actor.isInstanceAdmin) {
    const allowedCompanies = actor.companyIds ?? [];
    if (!allowedCompanies.includes(companyId)) {
      throw forbidden("User does not have access to this company");
    }
  }
}

export async function assertCompanyPermission(
  c: AppContext,
  companyId: string,
  permissionKey: CivicPermissionKey,
): Promise<void> {
  assertCompanyAccess(c, companyId);
  const actor = c.get("actor");
  if (actor.type === "board" && actor.source === "local_implicit") return;
  const db = c.get("db");
  if (actor.type === "agent") {
    const grant = await db
      .select({ permissionKey: principalPermissionGrants.permissionKey })
      .from(principalPermissionGrants)
      .where(and(
        eq(principalPermissionGrants.companyId, companyId),
        eq(principalPermissionGrants.principalType, "agent"),
        eq(principalPermissionGrants.principalId, actor.agentId),
        eq(principalPermissionGrants.permissionKey, permissionKey),
      ))
      .then((rows) => rows[0] ?? null);
    if (!grant) throw forbidden("Permission denied");
    return;
  }
  if (actor.type !== "board") throw unauthorized();
  const membership = await db
    .select({
      membershipRole: companyMemberships.membershipRole,
      status: companyMemberships.status,
    })
    .from(companyMemberships)
    .where(and(
      eq(companyMemberships.companyId, companyId),
      eq(companyMemberships.principalType, "user"),
      eq(companyMemberships.principalId, actor.userId),
      eq(companyMemberships.status, "active"),
    ))
    .then((rows) => rows[0] ?? null);
  const role = parseHumanRole(membership?.membershipRole);
  if (!role) throw forbidden("Permission denied");
  const allowed = grantsForHumanRole(role).some((grant) => grant.permissionKey === permissionKey);
  if (!allowed) throw forbidden("Permission denied");
}

/**
 * Get normalized actor info for activity logging.
 * Throws 401 if actor is unauthenticated.
 */
export function getActorInfo(c: AppContext) {
  const actor = c.get("actor");
  if (actor.type === "none") {
    throw unauthorized();
  }
  if (actor.type === "agent") {
    return {
      actorType: "agent" as const,
      actorId: actor.agentId ?? "unknown-agent",
      agentId: actor.agentId ?? null,
      runId: actor.runId ?? null,
    };
  }
  return {
    actorType: "user" as const,
    actorId: actor.userId ?? "board",
    agentId: null,
    runId: actor.runId ?? null,
  };
}
