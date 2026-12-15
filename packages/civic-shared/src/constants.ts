// Civic constants that Ciutatis layers on top of @paperclipai/shared.
import { COMPANY_STATUSES, ISSUE_STATUSES, ISSUE_PRIORITIES, GOAL_LEVELS, GOAL_STATUSES } from "@paperclipai/shared";
import type { CompanyStatus, IssueStatus, IssuePriority, GoalLevel, GoalStatus } from "@paperclipai/shared";

export const INSTITUTION_STATUSES = COMPANY_STATUSES;

export type InstitutionStatus = CompanyStatus;

export const DEFAULT_COMPANY_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

export const MAX_COMPANY_ATTACHMENT_MAX_BYTES = 1024 * 1024 * 1024;

export const REQUEST_STATUSES = ISSUE_STATUSES;

export type RequestStatus = IssueStatus;

export const REQUEST_PRIORITIES = ISSUE_PRIORITIES;

export type RequestPriority = IssuePriority;

export const OBJECTIVE_LEVELS = GOAL_LEVELS;

export type ObjectiveLevel = GoalLevel;

export const OBJECTIVE_STATUSES = GOAL_STATUSES;

export type ObjectiveStatus = GoalStatus;

export const TENANT_ROUTING_MODES = ["path", "subdomain", "custom_domain"] as const;

export type TenantRoutingMode = (typeof TENANT_ROUTING_MODES)[number];

export const TENANT_INSTANCE_STATUSES = ["draft", "provisioning", "active", "paused", "error", "archived"] as const;

export type TenantInstanceStatus = (typeof TENANT_INSTANCE_STATUSES)[number];

export const TENANT_BOOTSTRAP_STATUSES = ["pending", "ready", "unknown"] as const;

export type TenantBootstrapStatus = (typeof TENANT_BOOTSTRAP_STATUSES)[number];

export const TENANT_PROVISIONING_JOB_KINDS = ["initial_provision", "redeploy", "archive"] as const;

export type TenantProvisioningJobKind = (typeof TENANT_PROVISIONING_JOB_KINDS)[number];

export const TENANT_PROVISIONING_JOB_STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;

export type TenantProvisioningJobStatus = (typeof TENANT_PROVISIONING_JOB_STATUSES)[number];

export const TENANT_PROVISIONING_JOB_TRIGGERS = [
  "tenant_created",
  "manual_redeploy",
  "manual_archive",
  "system_retry",
] as const;

export type TenantProvisioningJobTrigger = (typeof TENANT_PROVISIONING_JOB_TRIGGERS)[number];

export const TENANT_PROVISIONING_STEPS = [
  "queued",
  "validate_config",
  "reserve_names",
  "provision_d1",
  "provision_r2",
  "provision_kv",
  "deploy_worker",
  "refresh_routing_cache",
  "finalize",
  "archive_soft_delete",
] as const;

export type TenantProvisioningStep = (typeof TENANT_PROVISIONING_STEPS)[number];

export type { CompanyStatus, IssueStatus, IssuePriority, GoalLevel, GoalStatus, PauseReason } from "@paperclipai/shared";
