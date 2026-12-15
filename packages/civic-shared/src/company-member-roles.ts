import type { HumanCompanyMembershipRole } from "@paperclipai/shared";

// Ciutatis grants are a civic superset of Paperclip permission keys (portal,
// data, institutions...), stored as plain strings.
export type CivicPermissionKey = string;

export type HumanRole = HumanCompanyMembershipRole | "auditor";

export type RoleGrant = {
  permissionKey: CivicPermissionKey;
  scope: Record<string, unknown> | null;
};

const INSTITUTION_PERMISSION_KEYS = new Set<CivicPermissionKey>([
  "agents:create",
  "agents:configure",
  "agents:suggest-changes",
  "agents:update",
  "agents:pause",
  "agents:terminate",
  "agents:invoke",
  "agents:keys.manage",
  "skills:create",
  "skills:suggest-changes",
  "environments:manage",
  "users:invite",
  "users:manage_permissions",
  "tasks:assign",
  "tasks:assign_scope",
  "tasks:manage_active_checkouts",
  "tasks:create",
  "tasks:update",
  "tasks:comment",
  "tasks:checkout",
  "pipelines:write",
  "joins:approve",
  "institutions:read",
  "institutions:update",
  "institutions:branding",
  "approvals:decide",
  "projects:manage",
  "goals:manage",
  "budgets:read",
  "budgets:manage",
  "costs:write",
  "secrets:read",
  "secrets:manage",
  "plugins:enable",
  "plugins:configure",
  "portal:publish",
  "portal:moderate",
  "data:publish",
  "activity:read",
  "assets:manage",
  "workspaces:manage",
  "org:manage",
]);

const READ_ONLY_KEYS = new Set<CivicPermissionKey>([
  "institutions:read",
  "budgets:read",
  "secrets:read",
  "activity:read",
  "government:read",
  "government:entitlements.read",
  "government:usage.read",
  "government:audit.read",
  "platform:tenants.read",
  "platform:entitlements.read",
  "platform:audit.read",
]);

function grants(keys: CivicPermissionKey[]): RoleGrant[] {
  return keys.map((permissionKey) => ({ permissionKey, scope: null }));
}

const OWNER_KEYS: CivicPermissionKey[] = [
  "government:read",
  "government:update",
  "government:pause",
  "government:members.invite",
  "government:members.manage",
  "government:institutions.create",
  "government:institutions.archive",
  "government:entitlements.read",
  "government:usage.read",
  "government:routing.manage",
  "government:audit.read",
  "institutions:read",
  "institutions:update",
  "institutions:branding",
  "agents:create",
  "agents:configure",
  "agents:suggest-changes",
  "agents:update",
  "agents:pause",
  "agents:terminate",
  "agents:invoke",
  "agents:keys.manage",
  "users:invite",
  "users:manage_permissions",
  "joins:approve",
  "tasks:assign",
  "tasks:assign_scope",
  "tasks:manage_active_checkouts",
  "tasks:create",
  "tasks:update",
  "tasks:comment",
  "tasks:checkout",
  "approvals:decide",
  "projects:manage",
  "goals:manage",
  "budgets:read",
  "budgets:manage",
  "costs:write",
  "environments:manage",
  "secrets:read",
  "secrets:manage",
  "plugins:enable",
  "plugins:configure",
  "portal:publish",
  "portal:moderate",
  "data:publish",
  "activity:read",
  "assets:manage",
  "workspaces:manage",
  "org:manage",
  "skills:create",
  "skills:suggest-changes",
  "pipelines:write",
];

const ADMIN_KEYS: CivicPermissionKey[] = OWNER_KEYS.filter(
  (key) => key !== "government:pause" && key !== "government:institutions.archive",
);

const OPERATOR_KEYS: CivicPermissionKey[] = [
  "government:read",
  "government:entitlements.read",
  "government:usage.read",
  "institutions:read",
  "agents:invoke",
  "tasks:assign",
  "tasks:manage_active_checkouts",
  "tasks:create",
  "tasks:update",
  "tasks:comment",
  "tasks:checkout",
  "approvals:decide",
  "projects:manage",
  "budgets:read",
  "portal:moderate",
  "activity:read",
  "assets:manage",
  "workspaces:manage",
];

const VIEWER_KEYS: CivicPermissionKey[] = [
  "government:read",
  "government:usage.read",
  "institutions:read",
  "budgets:read",
  "activity:read",
];

const AUDITOR_KEYS: CivicPermissionKey[] = [
  "government:read",
  "government:entitlements.read",
  "government:usage.read",
  "government:audit.read",
  "institutions:read",
  "budgets:read",
  "secrets:read",
  "activity:read",
];

const GRANTS_BY_ROLE: Record<HumanRole, RoleGrant[]> = {
  owner: grants(OWNER_KEYS),
  admin: grants(ADMIN_KEYS),
  operator: grants(OPERATOR_KEYS),
  viewer: grants(VIEWER_KEYS),
  auditor: grants(AUDITOR_KEYS),
};

export function isHumanRole(role: string | null | undefined): role is HumanRole {
  return role === "owner" || role === "admin" || role === "operator" || role === "viewer" || role === "auditor";
}

export function parseHumanRole(role: string | null | undefined): HumanRole | null {
  return isHumanRole(role) ? role : null;
}

export function normalizeHumanRole(
  role: string | null | undefined,
  defaultRole: HumanRole = "operator",
): HumanRole {
  return parseHumanRole(role) ?? defaultRole;
}

export function isInstitutionPermission(action: string): action is CivicPermissionKey {
  return INSTITUTION_PERMISSION_KEYS.has(action as CivicPermissionKey);
}

export function isReadOnlyPermission(key: CivicPermissionKey): boolean {
  return READ_ONLY_KEYS.has(key);
}

export function grantsForHumanRole(role: HumanRole): RoleGrant[] {
  return GRANTS_BY_ROLE[role];
}

export function resolveHumanInviteRole(
  defaultsPayload: Record<string, unknown> | null | undefined,
): HumanRole | null {
  if (!defaultsPayload || typeof defaultsPayload !== "object") return null;
  const human = defaultsPayload.human;
  if (!human || typeof human !== "object") return null;
  return parseHumanRole((human as Record<string, unknown>).role as string | undefined);
}

export function getCompanyMemberRoles(): HumanRole[] {
  return ["owner", "admin", "operator", "viewer", "auditor"];
}
