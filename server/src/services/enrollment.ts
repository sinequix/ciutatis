export type EnrollmentAction =
  | "submit"
  | "reject"
  | "provision"
  | "pause"
  | "resume"
  | "suspend"
  | "archive";

const TRANSITIONS: Record<EnrollmentAction, Record<string, string>> = {
  submit: { draft: "submitted" },
  reject: { submitted: "draft" },
  provision: { submitted: "provisioning", error: "provisioning" },
  pause: { active: "paused", bootstrap: "paused" },
  resume: { paused: "active" },
  suspend: { active: "suspended", paused: "suspended", bootstrap: "suspended" },
  archive: {
    draft: "archived",
    submitted: "archived",
    provisioning: "archived",
    bootstrap: "archived",
    active: "archived",
    paused: "archived",
    suspended: "archived",
    error: "archived",
  },
};

const OPERATIONAL_STATUS: Record<string, string> = {
  draft: "draft",
  submitted: "draft",
  provisioning: "provisioning",
  bootstrap: "active",
  active: "active",
  paused: "paused",
  suspended: "paused",
  error: "error",
  archived: "archived",
};

export function nextEnrollmentStatus(current: string, action: EnrollmentAction): string | null {
  return TRANSITIONS[action][current] ?? null;
}

export function operationalStatusForEnrollment(enrollmentStatus: string): string {
  return OPERATIONAL_STATUS[enrollmentStatus] ?? enrollmentStatus;
}

export const PLATFORM_COST_READ_ROLES = new Set([
  "instance_admin",
  "platform_owner",
  "platform_operator",
  "platform_support",
  "platform_auditor",
]);

export const PLATFORM_ENTITLEMENT_MANAGERS = new Set([
  "instance_admin",
  "platform_owner",
  "platform_operator",
]);

export function platformCanReadGovernmentCosts(role: string | null | undefined): boolean {
  return !!role && PLATFORM_COST_READ_ROLES.has(role);
}

export function platformCanReplaceEntitlements(role: string | null | undefined): boolean {
  return !!role && PLATFORM_ENTITLEMENT_MANAGERS.has(role);
}

export function canPatchGovernmentMember(
  platformRole: string | null | undefined,
  memberRole: string | null | undefined,
  localImplicit: boolean,
): boolean {
  if (localImplicit) return true;
  if (platformRole === "platform_support" || platformRole === "platform_auditor") return false;
  return memberRole === "owner" || memberRole === "admin";
}
