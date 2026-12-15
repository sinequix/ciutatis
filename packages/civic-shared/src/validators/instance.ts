import { z } from "zod";
import { TENANT_INSTANCE_STATUSES, TENANT_ROUTING_MODES } from "../constants.js";

// --- Ciutatis tenant / Cloudflare provisioning validators ---
export const tenantProvisioningSettingsSchema = z.object({
  baseDomain: z.string().trim().min(1).default("ciutatis.com"),
  pathTemplate: z.string().trim().min(1).default("/{countryCode}/{jurisdictionType}/{routeSegment}"),
  workerNameTemplate: z.string().trim().min(1).default("ciutatis-{countryCode}-{jurisdictionType}-{routeSegment}"),
  defaultRoutingMode: z.enum(TENANT_ROUTING_MODES).default("path"),
}).strict();

export const patchTenantProvisioningSettingsSchema = tenantProvisioningSettingsSchema.partial();

export const cloudflareProvisioningSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  accountId: z.string().trim().default(""),
  zoneId: z.string().trim().default(""),
  zoneName: z.string().trim().default("ciutatis.com"),
  publicHostname: z.string().trim().default("ciutatis.com"),
  adminHostname: z.string().trim().default("admin.ciutatis.com"),
  landingHostname: z.string().trim().default("ciutatis.com"),
  dispatchNamespace: z.string().trim().default("ciutatis-tenants"),
  routingKvNamespaceId: z.string().trim().default(""),
  routingKvNamespaceTitle: z.string().trim().nullable().default(null),
  tenantWorkerScriptPrefix: z.string().trim().default("ciutatis-tenant"),
  tenantDatabasePrefix: z.string().trim().default("ciutatis-tenant-db"),
  tenantBucketPrefix: z.string().trim().default("ciutatis-tenant-r2"),
  tenantKvPrefix: z.string().trim().default("ciutatis-tenant-kv"),
  apiTokenConfigured: z.boolean().default(false),
  lastValidatedAt: z.coerce.date().nullable().default(null),
  lastValidationError: z.string().trim().nullable().default(null),
}).strict();

export const patchCloudflareProvisioningSettingsSchema = cloudflareProvisioningSettingsSchema
  .omit({
    apiTokenConfigured: true,
    lastValidatedAt: true,
    lastValidationError: true,
  })
  .partial();

export const cloudflareProvisioningValidationResultSchema = z.object({
  ok: z.boolean(),
  checkedAt: z.coerce.date(),
  accountReachable: z.boolean(),
  zoneReachable: z.boolean(),
  dispatchNamespaceReachable: z.boolean(),
  routingKvReachable: z.boolean(),
  message: z.string().trim().nullable(),
}).strict();

export const tenantInstanceStatusSchema = z.enum(TENANT_INSTANCE_STATUSES);

export type TenantProvisioningSettings = z.infer<typeof tenantProvisioningSettingsSchema>;

export type PatchTenantProvisioningSettings = z.infer<typeof patchTenantProvisioningSettingsSchema>;

export type CloudflareProvisioningSettings = z.infer<typeof cloudflareProvisioningSettingsSchema>;

export type PatchCloudflareProvisioningSettings = z.infer<typeof patchCloudflareProvisioningSettingsSchema>;

export type CloudflareProvisioningValidationResult = z.infer<typeof cloudflareProvisioningValidationResultSchema>;
