import type { PermissionKey } from "@paperclipai/shared";
import {
  grantsForHumanRole,
  parseHumanRole,
  resolveHumanInviteRole,
  type HumanRole,
  type RoleGrant,
} from "./company-member-roles.js";

function requestedGrants(defaultsPayload: Record<string, unknown> | null | undefined): RoleGrant[] | null {
  if (!defaultsPayload) return null;
  const human = defaultsPayload.human;
  if (!human || typeof human !== "object") return null;
  const grants = (human as Record<string, unknown>).grants;
  if (!Array.isArray(grants)) return null;
  const parsed: RoleGrant[] = [];
  for (const entry of grants) {
    if (!entry || typeof entry !== "object") continue;
    const permissionKey = (entry as Record<string, unknown>).permissionKey;
    if (typeof permissionKey !== "string") continue;
    const scope = (entry as Record<string, unknown>).scope;
    parsed.push({
      permissionKey: permissionKey as PermissionKey,
      scope: scope && typeof scope === "object" && !Array.isArray(scope)
        ? scope as Record<string, unknown>
        : null,
    });
  }
  return parsed;
}

export function humanJoinGrantsFromDefaults(
  defaultsPayload: Record<string, unknown> | null | undefined,
  role?: HumanRole | null,
): RoleGrant[] {
  const resolved = role ?? resolveHumanInviteRole(defaultsPayload) ?? parseHumanRole(
    typeof defaultsPayload?.human === "object" && defaultsPayload.human
      ? (defaultsPayload.human as Record<string, unknown>).role as string | undefined
      : undefined,
  );
  if (!resolved) return [];
  const ceiling = grantsForHumanRole(resolved);
  const allowed = new Set(ceiling.map((grant) => grant.permissionKey));
  const requested = requestedGrants(defaultsPayload);
  if (!requested) return ceiling;
  return requested.filter((grant) => allowed.has(grant.permissionKey));
}

export function getInviteGrants(): HumanRole[] {
  return ["owner", "admin", "operator", "viewer", "auditor"];
}
