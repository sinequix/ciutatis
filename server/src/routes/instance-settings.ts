import { and, desc, eq } from "drizzle-orm";
import {
  cloudflareProvisioningSettingsSchema,
  createTenantInstanceSchema,
  deriveTenantRoute,
  patchCloudflareProvisioningSettingsSchema,
  patchTenantProvisioningSettingsSchema,
  tenantProvisioningSettingsSchema,
  updateTenantInstanceSchema,
  type CloudflareProvisioningSettings,
  type InstanceAdminOverview,
  type TenantInstance,
  type TenantProvisioningJob,
  type TenantProvisioningJobSummary,
  type TenantProvisioningSettings,
} from "@paperclipai/shared";
import { logAudit } from "../services/audit-log.js";
import type { IdleDeadlineOwners } from "../services/idle-deadline-types.js";
import { verifiedCloudControlClaims, verifiedIdleCapabilities } from "../middleware/cloud-control.js";
import { trackIdleWork } from "../services/task-admission.js";
import { Router, type Request, type RequestHandler } from "express";
import {
  companies,
  governments,
  instanceSettings,
  tenantInstances,
  tenantProvisioningJobs,
  type Db,
} from "@paperclipai/db";
import {
  patchInstanceSettingsSchema,
  patchInstanceExperimentalSettingsSchema,
  patchInstanceGeneralSettingsSchema,
  startTaskDrainRequestSchema,
} from "@paperclipai/shared";
import { conflict, forbidden } from "../errors.js";
import { assertAgentsReadyForEnvironmentChange } from "../services/plugin-environment-driver.js";
import {
  cloudTenantPrimaryCompanyId,
  getCloudStackContext,
  isCloudManagedInstance,
} from "../services/cloud-instance.js";
import { getHiddenSettings } from "../services/settings-visibility.js";
import { readIdleSleepSafety } from "../services/idle-sleep-safety.js";
import { readIdleLocalWork } from "../services/idle-local-work.js";
import type { PluginWorkerManager } from "../services/plugin-worker-manager.js";
import { validate } from "../middleware/validate.js";
import { logger } from "../middleware/logger.js";
import {
  companyService,
  heartbeatService,
  instanceSettingsService,
  logActivity,
  publishActivity,
  type ActivityPublication,
} from "../services/index.js";
import { environmentService } from "../services/environments.js";
import { assertEnvironmentSelectionForCompany } from "./environment-selection.js";
import { assertBoard, assertBoardOrgAccess, getActorInfo } from "./authz.js";

function sameJsonValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a)
      && Array.isArray(b)
      && a.length === b.length
      && a.every((value, i) => sameJsonValue(value, b[i]))
    );
  }
  const aKeys = Object.keys(a);
  const bKeys = new Set(Object.keys(b));
  return aKeys.length === bKeys.size && aKeys.every((key) =>
    bKeys.has(key) && sameJsonValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}

/**
 * Floor writes to operator-hidden settings. Same-value writes pass so clients
 * that echo a full GET response keep working (the executionMode precedent);
 * only a write that would actually change a hidden setting is rejected.
 */
async function assertNoHiddenSettingChanges(
  body: Record<string, unknown>,
  getCurrent: () => Promise<object>,
  isHiddenField: (field: string) => boolean,
) {
  const hiddenKeys = Object.keys(body).filter(isHiddenField);
  if (hiddenKeys.length === 0) return;
  const current = (await getCurrent()) as Record<string, unknown>;
  for (const key of hiddenKeys) {
    if (sameJsonValue(body[key], current[key])) continue;
    throw forbidden(`${key} is managed by the hosting operator on this instance`, {
      code: "settings_operator_managed",
    });
  }
}

/**
 * Publish activity events for an already-committed mutation. The audit row
 * exists in the database no matter what happens here, so a publish failure
 * must not turn into a route error: that would report the mutation as
 * failed to the caller when it in fact succeeded. Log and swallow instead.
 */
function publishActivitiesBestEffort(publications: ActivityPublication[], action: string) {
  for (const publication of publications) {
    try {
      publishActivity(publication);
    } catch (err) {
      logger.error({ err, action, companyId: publication.companyId }, "failed to publish activity event");
    }
  }
}

function assertCanManageInstanceSettings(req: Request) {
  assertBoard(req);
  if (req.actor.source === "local_implicit" || req.actor.isInstanceAdmin) {
    return;
  }
  throw forbidden("Instance admin access required");
}

function assertCanManageExperimentalSettings(req: Request) {
  if (
    req.actor.type === "board"
    && req.actor.source === "cloud_tenant"
    && req.actor.canManageExperimentalSettings
  ) {
    return;
  }
  assertCanManageInstanceSettings(req);
}

// A task-drain start or stop reads the live drain state, writes an audit
// transaction, and only then mutates the process-local drain state. The
// audit write is an async gap: two overlapping requests can commit their
// transactions in one order but reach the in-memory mutation in the other
// order, so a stale transition would win, the audit log would not match the
// live state, and the response for the newer request would not match what
// actually ended up live. Run each request's whole read-audit-apply
// sequence through this queue so overlapping requests execute one at a
// time, in the order they enter it: audit order and apply order then always
// agree, and each response reports exactly the state its own request
// produced.
let taskDrainTransitionQueue: Promise<void> = Promise.resolve();

function withTaskDrainTransition<T>(run: () => Promise<T>): Promise<T> {
  const turn = trackIdleWork(taskDrainTransitionQueue.then(run));
  // Normalize to a settled void promise for the next caller in line, so a
  // rejected transition (a failed audit write, for example) cannot wedge
  // every later transition behind it.
  taskDrainTransitionQueue = turn.then(
    () => undefined,
    () => undefined,
  );
  return turn;
}

const DEFAULT_SINGLETON_KEY = "default";

type InstanceSettingsRow = typeof instanceSettings.$inferSelect;
type TenantInstanceRow = typeof tenantInstances.$inferSelect;
type TenantProvisioningJobRow = typeof tenantProvisioningJobs.$inferSelect;


function cloudflareTokenConfigured() {
  return Boolean(
    process.env.CLOUDFLARE_API_TOKEN ||
    process.env.CF_API_TOKEN ||
    process.env.CLOUDFLARE_API_KEY,
  );
}

function normalizeTenantProvisioning(raw: unknown): TenantProvisioningSettings {
  return tenantProvisioningSettingsSchema.parse(raw ?? {});
}

function normalizeCloudflareProvisioning(raw: unknown): CloudflareProvisioningSettings {
  const parsed = cloudflareProvisioningSettingsSchema.parse(raw ?? {});
  return {
    ...parsed,
    apiTokenConfigured: parsed.apiTokenConfigured || cloudflareTokenConfigured(),
  };
}

function normalizePathPrefix(pathPrefix: string) {
  const normalized = pathPrefix.trim().replace(/\/+/g, "/");
  return normalized.startsWith("/") ? normalized : `/${normalized}`;
}

function buildTenantUrl(
  tenant: Pick<TenantInstanceRow, "routingMode" | "hostname" | "citySlug" | "pathPrefix">,
  settings: TenantProvisioningSettings,
) {
  if (tenant.routingMode === "custom_domain" && tenant.hostname) {
    return `https://${tenant.hostname}`;
  }
  if (tenant.routingMode === "subdomain") {
    return `https://${tenant.citySlug}.${settings.baseDomain}`;
  }
  return `https://${settings.baseDomain}${normalizePathPrefix(tenant.pathPrefix)}`;
}

function toJobSummary(row: TenantProvisioningJobRow): TenantProvisioningJobSummary {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    trigger: row.trigger,
    step: row.step,
    attempt: row.attempt,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    errorMessage: row.errorMessage,
  };
}

function toJob(row: TenantProvisioningJobRow): TenantProvisioningJob {
  return {
    ...toJobSummary(row),
    tenantId: row.tenantId,
    errorCode: row.errorCode,
    details: row.details,
    updatedAt: row.updatedAt,
  };
}

function toTenant(
  row: TenantInstanceRow,
  latestJob: TenantProvisioningJobRow | null,
  provisioning: TenantProvisioningSettings,
): TenantInstance {
  return {
    id: row.id,
    name: row.name,
    municipalityName: row.municipalityName,
    countryCode: row.countryCode,
    jurisdictionType: row.jurisdictionType,
    postalCode: row.postalCode,
    citySlug: row.citySlug,
    shortCode: row.shortCode,
    parentSubdivisionCode: row.parentSubdivisionCode,
    parentSubdivisionName: row.parentSubdivisionName,
    routingMode: row.routingMode,
    status: row.status,
    pathPrefix: row.pathPrefix,
    dispatcherKey: row.dispatcherKey,
    hostname: row.hostname,
    workerName: row.workerName,
    dispatchScriptName: row.dispatchScriptName,
    tenantD1DatabaseId: row.tenantD1DatabaseId,
    tenantD1DatabaseName: row.tenantD1DatabaseName,
    tenantKvNamespaceId: row.tenantKvNamespaceId,
    tenantKvNamespaceTitle: row.tenantKvNamespaceTitle,
    tenantR2BucketName: row.tenantR2BucketName,
    bootstrapStatus: row.bootstrapStatus,
    lastDeploymentStartedAt: row.lastDeploymentStartedAt,
    lastDeploymentFinishedAt: row.lastDeploymentFinishedAt,
    lastDeploymentError: row.lastDeploymentError,
    notes: row.notes,
    latestJob: latestJob ? toJobSummary(latestJob) : null,
    tenantUrl: buildTenantUrl(row, provisioning),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}


export function instanceSettingsRoutes(
  db: Db,
  pluginWorkers?: PluginWorkerManager,
  prepareIdleDatabaseBackup?: () => Promise<boolean>,
  deadlineOwners?: IdleDeadlineOwners,
  prepareIdlePluginLifecycle?: (input: { canRetire: () => boolean }) => Promise<"none" | "present" | "unknown">,
) {
  const router = Router();
  const svc = instanceSettingsService(db);
  const environments = environmentService(db);
  const heartbeat = heartbeatService(db, { pluginWorkerManager: pluginWorkers });

  async function getSettingsRow(): Promise<InstanceSettingsRow> {
    await svc.get();
    const row = await db
      .select()
      .from(instanceSettings)
      .where(eq(instanceSettings.singletonKey, DEFAULT_SINGLETON_KEY))
      .then((rows) => rows[0] ?? null);
    if (!row) {
      throw new Error("Failed to initialize instance settings row");
    }
    return row;
  }

  async function getTenantProvisioningSettings() {
    return normalizeTenantProvisioning((await getSettingsRow()).tenantProvisioning);
  }

  async function getCloudflareProvisioningSettings() {
    return normalizeCloudflareProvisioning((await getSettingsRow()).cloudflareProvisioning);
  }

  async function updateTenantProvisioningSettings(patch: Partial<TenantProvisioningSettings>) {
    const row = await getSettingsRow();
    const next = normalizeTenantProvisioning({
      ...normalizeTenantProvisioning(row.tenantProvisioning),
      ...patch,
    });
    const [updated] = await db
      .update(instanceSettings)
      .set({ tenantProvisioning: next as unknown as Record<string, unknown>, updatedAt: new Date() })
      .where(eq(instanceSettings.id, row.id))
      .returning();
    return normalizeTenantProvisioning((updated ?? row).tenantProvisioning);
  }

  async function updateCloudflareProvisioningSettings(patch: Partial<CloudflareProvisioningSettings>) {
    const row = await getSettingsRow();
    const next = normalizeCloudflareProvisioning({
      ...normalizeCloudflareProvisioning(row.cloudflareProvisioning),
      ...patch,
      apiTokenConfigured: cloudflareTokenConfigured(),
    });
    const [updated] = await db
      .update(instanceSettings)
      .set({ cloudflareProvisioning: next as unknown as Record<string, unknown>, updatedAt: new Date() })
      .where(eq(instanceSettings.id, row.id))
      .returning();
    return normalizeCloudflareProvisioning((updated ?? row).cloudflareProvisioning);
  }

  async function latestJobsByTenant() {
    const jobs = await db
      .select()
      .from(tenantProvisioningJobs)
      .orderBy(desc(tenantProvisioningJobs.createdAt));
    const latest = new Map<string, TenantProvisioningJobRow>();
    for (const job of jobs) {
      if (!latest.has(job.tenantId)) latest.set(job.tenantId, job);
    }
    return latest;
  }

  async function listTenantResponses() {
    const [provisioning, latestJobs, rows] = await Promise.all([
      getTenantProvisioningSettings(),
      latestJobsByTenant(),
      db.select().from(tenantInstances).orderBy(desc(tenantInstances.createdAt)),
    ]);
    return rows.map((row) => toTenant(row, latestJobs.get(row.id) ?? null, provisioning));
  }

  async function createProvisioningJob(input: {
    tenantId: string;
    kind: "initial_provision" | "redeploy" | "archive";
    trigger: "tenant_created" | "manual_redeploy" | "manual_archive";
    queued: boolean;
  }) {
    const now = new Date();
    return db
      .insert(tenantProvisioningJobs)
      .values({
        tenantId: input.tenantId,
        kind: input.kind,
        trigger: input.trigger,
        status: input.queued ? "queued" : "succeeded",
        step: input.queued ? "queued" : input.kind === "archive" ? "archive_soft_delete" : "finalize",
        startedAt: input.queued ? null : now,
        finishedAt: input.queued ? null : now,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .then((rows) => rows[0] ?? null);
  }

  async function loadTenantOrThrow(tenantId: string) {
    const row = await db
      .select()
      .from(tenantInstances)
      .where(eq(tenantInstances.id, tenantId))
      .then((rows) => rows[0] ?? null);
    if (!row) {
      const error = new Error("Tenant not found") as Error & { status?: number };
      error.status = 404;
      throw error;
    }
    return row;
  }

  router.get("/instance/settings", async (req, res) => {
    assertBoardOrgAccess(req);
    res.json(await svc.get());
  });

  router.patch(
    "/instance/settings",
    validate(patchInstanceSettingsSchema),
    async (req, res) => {
      assertCanManageInstanceSettings(req);
      if (Object.prototype.hasOwnProperty.call(req.body, "defaultEnvironmentId")) {
        await assertEnvironmentSelectionForCompany(
          environments,
          "instance",
          typeof req.body.defaultEnvironmentId === "string" ? req.body.defaultEnvironmentId : null,
        );
        const previousId = (await svc.get()).defaultEnvironmentId;
        const environmentById = async (id: unknown) => typeof id === "string" ? environments.getById(id) : null;
        await assertAgentsReadyForEnvironmentChange(db, await environmentById(previousId), await environmentById(req.body.defaultEnvironmentId),
          { inheritsDefault: true });
      }
      // An explicit default write is an ordinary set value: boot only fills an
      // unset, local or dangling default (`fillUnsetInstanceDefault`), and the
      // lock it takes on this row means it never overwrites a concurrent write.
      const updated = await svc.update(req.body);
      const actor = getActorInfo(req);
      const companyIds = await svc.listCompanyIds();
      await Promise.all(
        companyIds.map((companyId) =>
          logActivity(db, {
            companyId,
            actorType: actor.actorType,
            actorId: actor.actorId,
            agentId: actor.agentId,
            runId: actor.runId,
            agentApiKeyId: actor.agentApiKeyId,
            action: "instance.settings.updated",
            entityType: "instance_settings",
            entityId: updated.id,
            details: {
              defaultEnvironmentId: updated.defaultEnvironmentId,
              changedKeys: Object.keys(req.body).sort(),
            },
          }),
        ),
      );
      res.json(updated);
    },
  );

  router.get("/instance/settings/general", async (req, res) => {
    // General settings (e.g. feedbackDataSharingPreference) are readable by any
    // authenticated org member or instance admin. Only PATCH requires instance-admin.
    assertBoardOrgAccess(req);
    res.json(await svc.getGeneral());
  });

  router.patch(
    "/instance/settings/general",
    validate(patchInstanceGeneralSettingsSchema),
    async (req, res) => {
      assertCanManageInstanceSettings(req);
      // Floor: on cloud-managed instances the execution mode is pinned by the
      // platform (the execution-policy bootstrap writes it at boot). No
      // instance admin — including a computed owner-admin — may change it: a
      // forced provider switch would strand runs on a provider the platform
      // never provisioned. Same-value writes pass so settings forms that echo
      // the full general-settings object keep working. Absent and "any" both
      // mean unrestricted, so they compare equal.
      if (
        isCloudManagedInstance() &&
        Object.prototype.hasOwnProperty.call(req.body, "executionMode")
      ) {
        const current = await svc.getGeneral();
        if ((req.body.executionMode ?? "any") !== (current.executionMode ?? "any")) {
          throw forbidden("executionMode is platform-managed on cloud-managed instances", {
            code: "execution_mode_platform_managed",
          });
        }
      }
      const hidden = getHiddenSettings();
      await assertNoHiddenSettingChanges(
        req.body,
        () => svc.getGeneral(),
        (field) => hidden.has(`instance.general.${field}`),
      );
      const updated = await svc.updateGeneral(req.body);
      const actor = getActorInfo(req);
      const companyIds = await svc.listCompanyIds();
      await Promise.all(
        companyIds.map((companyId) =>
          logActivity(db, {
            companyId,
            actorType: actor.actorType,
            actorId: actor.actorId,
            agentId: actor.agentId,
            runId: actor.runId,
            agentApiKeyId: actor.agentApiKeyId,
            action: "instance.settings.general_updated",
            entityType: "instance_settings",
            entityId: updated.id,
            details: {
              general: updated.general,
              changedKeys: Object.keys(req.body).sort(),
            },
          }),
        ),
      );
      res.json(updated.general);
    },
  );

  router.get("/instance/settings/experimental", async (req, res) => {
    assertBoardOrgAccess(req);
    res.json(await svc.getExperimental());
  });

  router.patch(
    "/instance/settings/experimental",
    validate(patchInstanceExperimentalSettingsSchema),
    async (req, res) => {
      assertCanManageExperimentalSettings(req);
      // Hiding the whole Experimental page floors every toggle; otherwise
      // only individually hidden keys are floored.
      const hidden = getHiddenSettings();
      await assertNoHiddenSettingChanges(
        req.body,
        () => svc.getExperimental(),
        (field) =>
          hidden.has("instance.experimental") || hidden.has(`instance.experimental.${field}`),
      );
      const updated = await svc.updateExperimental(req.body);
      const actor = getActorInfo(req);
      const companyIds = await svc.listCompanyIds();
      await Promise.all(
        companyIds.map((companyId) =>
          logActivity(db, {
            companyId,
            actorType: actor.actorType,
            actorId: actor.actorId,
            agentId: actor.agentId,
            runId: actor.runId,
            agentApiKeyId: actor.agentApiKeyId,
            action: "instance.settings.experimental_updated",
            entityType: "instance_settings",
            entityId: updated.id,
            details: {
              experimental: updated.experimental,
              changedKeys: Object.keys(req.body).sort(),
            },
          }),
        ),
      );
      res.json(updated.experimental);
    },
  );

  const readTaskDrainStatus: RequestHandler = async (req, res) => {
    assertBoardOrgAccess(req);
    if (req.query.upgradeReadiness === "1") {
      // This covers all companies and must not expose instance-wide work to a member.
      assertCanManageInstanceSettings(req);
      res.json({ ...heartbeat.getTaskDrainStatus(), upgradeReadiness: await heartbeat.readUpgradeReadiness() });
      return;
    }
    if (req.query.idleSleepSafety === "1") {
      // The report covers every company in this process. Ordinary company
      // members may read process counters, but not instance-wide work state.
      assertCanManageInstanceSettings(req);
      const domainDeadlines = req.query.scheduledWake === "domain-deadlines-v1";
      const capabilities = verifiedIdleCapabilities(req);
      if (domainDeadlines && capabilities?.deadlineCatalog !== "domain_deadlines_v1") {
        throw forbidden("Domain deadline reports require the signed Cloud deadline catalog");
      }
      const scheduledIssueMonitors = req.query.scheduledWake === "2" || domainDeadlines;
      const scheduledRoutines = req.query.scheduledWake === "1" || scheduledIssueMonitors;
      if (scheduledRoutines && req.actor.source !== "cloud_control") {
        throw forbidden("Scheduled wake reports require Cloud control authority");
      }
      // A checkpoint performs platform-owned backup work. Tenant owners can
      // have instance-admin elevation, but that must not grant the manual
      // backup authority which managed instances deliberately withhold.
      if (prepareIdleDatabaseBackup && isCloudManagedInstance() && req.actor.source !== "cloud_control") {
        throw forbidden("Backup checkpoints are platform-managed on cloud-managed instances", {
          code: "database_backups_platform_managed",
        });
      }
      const idleSleepSafety = await readIdleSleepSafety(db, () => heartbeat.getTaskDrainStatus(), Date.now,
        typeof req.query.ownerId === "string" ? req.query.ownerId : undefined,
        diagnostic => readIdleLocalWork({ backupCheckpoint: Boolean(prepareIdleDatabaseBackup), diagnostic,
          deadlineCapability: domainDeadlines ? capabilities : undefined }),
        pluginWorkers?.inspectIdleSleep?.bind(pluginWorkers), prepareIdleDatabaseBackup, scheduledRoutines, scheduledIssueMonitors,
        { deadlineOwners, incomingWake: capabilities, deadlineCapability: domainDeadlines ? capabilities : undefined,
          prepareLocalWork: async ({ canPrepare }) => {
            const result = await heartbeat.prepareIdleWarmNativeSessionsForSleep({ canRetire: canPrepare });
            if (result.busy || result.failed) return "present";
            return prepareIdlePluginLifecycle ? prepareIdlePluginLifecycle({ canRetire: canPrepare }) : "none";
          },
          ...(req.query.idleSleepDiagnostics === "1" ? { collectDiagnostics: true } : {}) });
      res.json({ ...heartbeat.getTaskDrainStatus(), idleSleepSafety });
      return;
    }
    res.json(heartbeat.getTaskDrainStatus());
  };
  router.get("/instance/task-drain", readTaskDrainStatus);
  router.post("/instance/task-drain/status", async (req, res, next) => {
    if (req.actor.source !== "cloud_control" || verifiedCloudControlClaims(req)?.action !== "task-drain:read-body") {
      throw forbidden("Cloud body-bound read authority is required");
    }
    await readTaskDrainStatus(req, res, next);
  });

  router.post(
    "/instance/task-drain",
    validate(startTaskDrainRequestSchema),
    async (req, res) => {
      assertCanManageInstanceSettings(req);
      const actor = getActorInfo(req);
      const companyIds = await svc.listCompanyIds();
      const ttlMs = req.body.ttlMs ?? null;
      // The whole read-audit-apply sequence runs as one queued transition
      // (see withTaskDrainTransition above), so an overlapping start or
      // stop cannot commit its audit row, or apply its live state, out of
      // order against this one. computeTaskDrain runs inside the turn so
      // startedAt reflects the moment this request actually took effect,
      // not the moment it arrived and was queued behind another transition.
      const drain = await withTaskDrainTransition(async () => {
        const prior = heartbeat.getTaskDrainStatus();
        if (prior?.ownerId || (req.body.purpose === "idle" && prior?.draining)) {
          throw conflict("Another task drain is already active");
        }
        const computed = heartbeat.computeTaskDrain({ ttlMs,
          ...(req.body.purpose === "idle" ? { purpose: "idle" as const } : {}) });
        // One transaction for every company's audit row, so a write that
        // succeeds for one company and fails for another never leaves a
        // partial activity history behind — either every company gets the
        // record, or none does. The drain mutation below runs only after
        // this transaction commits, so a failed write leaves the live
        // drain untouched and there is no partial state to roll back.
        const postCommitActivityPublications: ActivityPublication[] = [];
        await db.transaction((tx) =>
          Promise.all(
            companyIds.map((companyId) =>
              logActivity(tx as unknown as Db, {
                companyId,
                actorType: actor.actorType,
                actorId: actor.actorId,
                agentId: actor.agentId,
                runId: actor.runId,
                agentApiKeyId: actor.agentApiKeyId,
                action: "instance.task_drain.started",
                entityType: "instance_settings",
                entityId: "default",
                details: {
                  startedAt: computed.startedAt,
                  expiresAt: computed.expiresAt,
                  ...(computed.ownerId ? { purpose: "idle", ownerId: computed.ownerId } : {}),
                },
              }, postCommitActivityPublications),
            ),
          ),
        );
        heartbeat.applyTaskDrain(computed);
        // The audit record already committed, so a failure to publish it
        // here is not a reason to undo the drain: reverting the in-memory
        // state at this point would desync it from the committed row.
        // Swallow a publish failure so it cannot turn a committed mutation
        // into a false 500.
        publishActivitiesBestEffort(postCommitActivityPublications, "instance.task_drain.started");
        return computed;
      });
      res.json(drain);
    },
  );

  router.delete("/instance/task-drain", async (req, res) => {
    assertCanManageInstanceSettings(req);
    const actor = getActorInfo(req);
    const companyIds = await svc.listCompanyIds();
    // See the POST handler above for why the whole read-audit-apply
    // sequence runs inside withTaskDrainTransition: it queues this stop
    // behind any transition already in flight, so it cannot read a status
    // an overlapping request is about to make stale, and its audit row and
    // its live-state mutation always land in the same order as every other
    // queued transition.
    const wasActive = await withTaskDrainTransition(async () => {
      const priorStatus = heartbeat.getTaskDrainStatus();
      if ((priorStatus.ownerId || req.query.ownerId !== undefined) &&
          (typeof req.query.ownerId !== "string" || req.query.ownerId !== priorStatus.ownerId)) {
        throw conflict("Task drain ownership changed");
      }
      // Read wasActive once, here, and use this same value for the audit
      // detail and the response body below. A TTL that expires between two
      // separate reads would otherwise make the two values disagree.
      const wasActive = priorStatus.draining;
      // See the POST handler above for why this is one transaction, and why
      // the drain mutation runs only after it commits.
      const postCommitActivityPublications: ActivityPublication[] = [];
      await db.transaction((tx) =>
        Promise.all(
          companyIds.map((companyId) =>
            logActivity(tx as unknown as Db, {
              companyId,
              actorType: actor.actorType,
              actorId: actor.actorId,
              agentId: actor.agentId,
              runId: actor.runId,
              agentApiKeyId: actor.agentApiKeyId,
              action: "instance.task_drain.stopped",
              entityType: "instance_settings",
              entityId: "default",
              details: {
                wasActive,
              },
            }, postCommitActivityPublications),
          ),
        ),
      );
      heartbeat.stopTaskDrain();
      pluginWorkers?.releaseIdleSleep?.();
      // See the POST handler above for why a publish failure here is
      // swallowed instead of failing the route: the audit record already
      // committed, so a publish failure here must not undo a drain-stop
      // that is already correct in the database, and must not report the
      // stop as failed when it succeeded.
      publishActivitiesBestEffort(postCommitActivityPublications, "instance.task_drain.stopped");
      return wasActive;
    });
    if (wasActive) {
      void heartbeat.resumeQueuedRunsAfterDrain().catch(err => {
        logger.error({ err }, "failed to resume queued work after task drain; durable work remains queued");
      });
    }
    res.json({ wasActive });
  });

  // Cloud lifecycle read-back: the harness answers a tenant's archive
  // doorbell by asking this instance what the Cloud-pinned primary
  // company's status actually is, so the shared-token doorbell can stay a
  // hint (see cloud-lifecycle-sync.ts). Reached by the harness with a
  // `lifecycle:read` Cloud control assertion. Instance-admin only for
  // humans: the response summarizes lifecycle state across EVERY company
  // on the instance, which a board member scoped to one company must not
  // be able to infer.
  router.get("/instance/lifecycle", async (req, res) => {
    assertCanManageInstanceSettings(req);
    const stackId = getCloudStackContext()?.stackId;
    if (!stackId) {
      res.status(404).json({ error: "not_cloud_managed" });
      return;
    }
    const primaryCompanyId = cloudTenantPrimaryCompanyId(stackId);
    const rows = await db
      .select({ id: companies.id, status: companies.status })
      .from(companies);
    const primary = rows.find((row) => row.id === primaryCompanyId);
    res.json({
      primaryCompanyId,
      primaryCompanyStatus: primary?.status ?? "missing",
      otherUnarchivedCompanyCount: rows.filter(
        (row) => row.id !== primaryCompanyId && row.status !== "archived",
      ).length,
    });
  });

  // Cloud restore counterpart: "Resume organization" on a stack that was
  // archived because its primary company was archived must bring the
  // company back too, or the tenant's next doorbell would re-archive the
  // stack the customer just resumed. Idempotent: a primary company that is
  // not archived reports changed:false. Reached by the harness with a
  // `lifecycle:unarchive-primary` control assertion; instance admins hold
  // the same power through PATCH /api/companies/:id already.
  router.post("/instance/lifecycle/unarchive-primary", async (req, res) => {
    assertCanManageInstanceSettings(req);
    const stackId = getCloudStackContext()?.stackId;
    if (!stackId) {
      res.status(404).json({ error: "not_cloud_managed" });
      return;
    }
    const primaryCompanyId = cloudTenantPrimaryCompanyId(stackId);
    const companySvc = companyService(db);
    const existing = await companySvc.getById(primaryCompanyId);
    if (!existing) {
      res.status(404).json({ error: "primary_company_not_found" });
      return;
    }
    if (existing.status !== "archived") {
      res.json({ status: existing.status, changed: false });
      return;
    }
    // Attribution: only the harness's synthetic cloud_control actor logs
    // as the Cloud system identity; a human instance admin calling this
    // endpoint is recorded as themselves, exactly like an in-product
    // unarchive.
    const actor = req.actor.source === "cloud_control"
      ? { actorType: "system" as const, actorId: "paperclip-cloud", agentId: null, runId: null }
      : (() => {
          const info = getActorInfo(req);
          return {
            actorType: info.actorType,
            actorId: info.actorId,
            agentId: info.agentId,
            runId: info.runId,
          };
        })();
    const updated = await companySvc.update(primaryCompanyId, { status: "active" }, actor);
    res.json({ status: updated?.status ?? "active", changed: true });
  });

  router.get("/instance/settings/tenant-provisioning", async (req, res) => {
    assertBoardOrgAccess(req, "instance");
    res.json(await getTenantProvisioningSettings());
  });

  router.patch(
    "/instance/settings/tenant-provisioning",
    (req, _res, next) => {
      try {
        assertCanManageInstanceSettings(req);
        next();
      } catch (error) {
        next(error);
      }
    },
    validate(patchTenantProvisioningSettingsSchema),
    async (req, res) => {
      res.json(await updateTenantProvisioningSettings(req.body));
    },
  );

  router.get("/instance/settings/cloudflare", async (req, res) => {
    assertBoardOrgAccess(req, "instance");
    res.json(await getCloudflareProvisioningSettings());
  });

  router.patch(
    "/instance/settings/cloudflare",
    (req, _res, next) => {
      try {
        assertCanManageInstanceSettings(req);
        next();
      } catch (error) {
        next(error);
      }
    },
    validate(patchCloudflareProvisioningSettingsSchema),
    async (req, res) => {
      res.json(await updateCloudflareProvisioningSettings(req.body));
    },
  );

  router.post("/instance/settings/cloudflare/validate", async (req, res) => {
    assertCanManageInstanceSettings(req);
    const current = await getCloudflareProvisioningSettings();
    const tokenConfigured = cloudflareTokenConfigured();
    const missing = [
      current.enabled && !tokenConfigured ? "api token" : null,
      current.enabled && !current.accountId ? "account id" : null,
      current.enabled && !current.zoneId ? "zone id" : null,
      current.enabled && !current.dispatchNamespace ? "dispatch namespace" : null,
      current.enabled && !current.routingKvNamespaceId ? "routing KV namespace" : null,
    ].filter((item): item is string => Boolean(item));
    const message = current.enabled
      ? missing.length > 0
        ? `Missing ${missing.join(", ")}.`
        : null
      : "Cloudflare provisioning is disabled.";
    const checkedAt = new Date();
    const updated = await updateCloudflareProvisioningSettings({
      apiTokenConfigured: tokenConfigured,
      lastValidatedAt: checkedAt,
      lastValidationError: current.enabled && missing.length > 0 ? message : null,
    });
    res.json({
      ok: !current.enabled || missing.length === 0,
      checkedAt,
      accountReachable: !current.enabled || Boolean(updated.accountId),
      zoneReachable: !current.enabled || Boolean(updated.zoneId),
      dispatchNamespaceReachable: !current.enabled || Boolean(updated.dispatchNamespace),
      routingKvReachable: !current.enabled || Boolean(updated.routingKvNamespaceId),
      message,
    });
  });

  router.get("/instance/settings/admin-overview", async (req, res) => {
    assertBoardOrgAccess(req, "instance");
    const [tenants, cloudflare, jobs] = await Promise.all([
      listTenantResponses(),
      getCloudflareProvisioningSettings(),
      db.select().from(tenantProvisioningJobs).orderBy(desc(tenantProvisioningJobs.createdAt)),
    ]);
    const warnings = [
      cloudflare.enabled && !cloudflare.apiTokenConfigured ? "Cloudflare provisioning is enabled but no API token is configured." : null,
      cloudflare.enabled && !cloudflare.accountId ? "Cloudflare account ID is missing." : null,
      cloudflare.enabled && !cloudflare.zoneId ? "Cloudflare zone ID is missing." : null,
      cloudflare.lastValidationError,
    ].filter((warning): warning is string => Boolean(warning));
    const tenantById = new Map(tenants.map((tenant) => [tenant.id, tenant]));
    const overview: InstanceAdminOverview = {
      generatedAt: new Date(),
      cloudflare: {
        enabled: cloudflare.enabled,
        accountId: cloudflare.accountId,
        zoneName: cloudflare.zoneName,
        publicHostname: cloudflare.publicHostname,
        adminHostname: cloudflare.adminHostname,
        landingHostname: cloudflare.landingHostname,
        dispatchNamespace: cloudflare.dispatchNamespace,
        apiTokenConfigured: cloudflare.apiTokenConfigured,
        lastValidatedAt: cloudflare.lastValidatedAt,
        lastValidationError: cloudflare.lastValidationError,
      },
      tenants: {
        total: tenants.length,
        active: tenants.filter((tenant) => tenant.status === "active").length,
        provisioning: tenants.filter((tenant) => tenant.status === "provisioning").length,
        error: tenants.filter((tenant) => tenant.status === "error").length,
        paused: tenants.filter((tenant) => tenant.status === "paused").length,
        archived: tenants.filter((tenant) => tenant.status === "archived").length,
        bootstrapPending: tenants.filter((tenant) => tenant.bootstrapStatus === "pending").length,
      },
      jobs: {
        queued: jobs.filter((job) => job.status === "queued").length,
        running: jobs.filter((job) => job.status === "running").length,
        failed: jobs.filter((job) => job.status === "failed").length,
      },
      warnings,
      recentJobs: jobs.slice(0, 8).map((job) => ({
        id: job.id,
        tenantId: job.tenantId,
        tenantName: tenantById.get(job.tenantId)?.name ?? "Unknown tenant",
        status: job.status,
        step: job.step,
        errorMessage: job.errorMessage,
        createdAt: job.createdAt,
      })),
    };
    res.json(overview);
  });

  router.get("/instance/settings/tenants", async (req, res) => {
    assertBoardOrgAccess(req, "instance");
    res.json(await listTenantResponses());
  });

  router.post(
    "/instance/settings/tenants",
    (req, _res, next) => {
      try {
        assertCanManageInstanceSettings(req);
        next();
      } catch (error) {
        next(error);
      }
    },
    validate(createTenantInstanceSchema),
    async (req, res) => {
      const [provisioning, cloudflare] = await Promise.all([
        getTenantProvisioningSettings(),
        getCloudflareProvisioningSettings(),
      ]);
      const route = deriveTenantRoute(req.body, {
        pathTemplate: provisioning.pathTemplate,
        workerNameTemplate: provisioning.workerNameTemplate,
      });
      const now = new Date();
      const queued = cloudflare.enabled;
      const [created] = await db
        .insert(tenantInstances)
        .values({
          name: req.body.name,
          municipalityName: req.body.municipalityName,
          countryCode: route.countryCode,
          jurisdictionType: route.jurisdictionType,
          postalCode: route.postalCode,
          citySlug: route.citySlug,
          shortCode: route.shortCode,
          parentSubdivisionCode: route.parentSubdivisionCode,
          parentSubdivisionName: route.parentSubdivisionName,
          routingMode: req.body.routingMode ?? provisioning.defaultRoutingMode,
          status: queued ? "provisioning" : "active",
          pathPrefix: route.pathPrefix,
          dispatcherKey: route.dispatcherKey,
          hostname: req.body.hostname || null,
          workerName: route.workerName,
          dispatchScriptName: `${cloudflare.tenantWorkerScriptPrefix}-${route.countryCode}-${route.jurisdictionType}-${route.routeSegment}`,
          bootstrapStatus: "pending",
          lastDeploymentStartedAt: now,
          lastDeploymentFinishedAt: queued ? null : now,
          notes: req.body.notes || null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!created) throw new Error("Failed to create tenant");
      const job = await createProvisioningJob({
        tenantId: created.id,
        kind: "initial_provision",
        trigger: "tenant_created",
        queued,
      });
      res.status(201).json(toTenant(created, job, provisioning));
    },
  );

  router.patch(
    "/instance/settings/tenants/:tenantId",
    (req, _res, next) => {
      try {
        assertCanManageInstanceSettings(req);
        next();
      } catch (error) {
        next(error);
      }
    },
    validate(updateTenantInstanceSchema),
    async (req, res) => {
      const tenantId = req.params.tenantId as string;
      const existing = await loadTenantOrThrow(tenantId);
      const provisioning = await getTenantProvisioningSettings();
      const merged = {
        countryCode: req.body.countryCode ?? existing.countryCode,
        jurisdictionType: req.body.jurisdictionType ?? existing.jurisdictionType,
        postalCode: req.body.postalCode === undefined ? existing.postalCode : req.body.postalCode,
        citySlug: req.body.citySlug ?? existing.citySlug,
        shortCode: req.body.shortCode === undefined ? existing.shortCode : req.body.shortCode,
        parentSubdivisionCode: req.body.parentSubdivisionCode === undefined ? existing.parentSubdivisionCode : req.body.parentSubdivisionCode,
        parentSubdivisionName: req.body.parentSubdivisionName === undefined ? existing.parentSubdivisionName : req.body.parentSubdivisionName,
      };
      const route = deriveTenantRoute(merged, {
        pathTemplate: provisioning.pathTemplate,
        workerNameTemplate: provisioning.workerNameTemplate,
      });
      const [updated] = await db
        .update(tenantInstances)
        .set({
          name: req.body.name ?? existing.name,
          municipalityName: req.body.municipalityName ?? existing.municipalityName,
          countryCode: route.countryCode,
          jurisdictionType: route.jurisdictionType,
          postalCode: route.postalCode,
          citySlug: route.citySlug,
          shortCode: route.shortCode,
          parentSubdivisionCode: route.parentSubdivisionCode,
          parentSubdivisionName: route.parentSubdivisionName,
          routingMode: req.body.routingMode ?? existing.routingMode,
          status: req.body.status ?? existing.status,
          pathPrefix: route.pathPrefix,
          dispatcherKey: route.dispatcherKey,
          hostname: req.body.hostname === undefined ? existing.hostname : req.body.hostname || null,
          workerName: route.workerName,
          dispatchScriptName: existing.dispatchScriptName,
          notes: req.body.notes === undefined ? existing.notes : req.body.notes || null,
          updatedAt: new Date(),
        })
        .where(eq(tenantInstances.id, tenantId))
        .returning();
      const latest = (await latestJobsByTenant()).get(tenantId) ?? null;
      res.json(toTenant(updated ?? existing, latest, provisioning));
    },
  );

  router.get("/instance/settings/tenants/:tenantId/jobs", async (req, res) => {
    assertBoardOrgAccess(req, "instance");
    const tenantId = req.params.tenantId as string;
    await loadTenantOrThrow(tenantId);
    const jobs = await db
      .select()
      .from(tenantProvisioningJobs)
      .where(eq(tenantProvisioningJobs.tenantId, tenantId))
      .orderBy(desc(tenantProvisioningJobs.createdAt));
    res.json(jobs.map(toJob));
  });

  router.post("/instance/settings/tenants/:tenantId/redeploy", async (req, res) => {
    assertCanManageInstanceSettings(req);
    const tenantId = req.params.tenantId as string;
    const existing = await loadTenantOrThrow(tenantId);
    const [provisioning, cloudflare] = await Promise.all([
      getTenantProvisioningSettings(),
      getCloudflareProvisioningSettings(),
    ]);
    const now = new Date();
    const queued = cloudflare.enabled;
    const [updated] = await db
      .update(tenantInstances)
      .set({
        status: queued ? "provisioning" : "active",
        lastDeploymentStartedAt: now,
        lastDeploymentFinishedAt: queued ? null : now,
        lastDeploymentError: null,
        updatedAt: now,
      })
      .where(eq(tenantInstances.id, tenantId))
      .returning();
    const job = await createProvisioningJob({
      tenantId,
      kind: "redeploy",
      trigger: "manual_redeploy",
      queued,
    });
    res.json(toTenant(updated ?? existing, job, provisioning));
  });

  router.post("/instance/settings/tenants/:tenantId/pause", async (req, res) => {
    assertCanManageInstanceSettings(req);
    const tenantId = req.params.tenantId as string;
    const existing = await loadTenantOrThrow(tenantId);
    const provisioning = await getTenantProvisioningSettings();
    const [updated] = await db
      .update(tenantInstances)
      .set({ status: "paused", updatedAt: new Date() })
      .where(eq(tenantInstances.id, tenantId))
      .returning();
    const government = await db
      .select({ id: governments.id })
      .from(governments)
      .where(eq(governments.tenantInstanceId, tenantId))
      .then((rows) => rows[0] ?? null);
    const actor = getActorInfo(req);
    await logAudit(db, {
      governmentId: government?.id ?? null,
      actorType: "user",
      actorId: actor.actorId,
      action: "government.paused",
      entityType: "tenant_instance",
      entityId: tenantId,
      details: { status: "paused" },
    });
    const latest = (await latestJobsByTenant()).get(tenantId) ?? null;
    res.json(toTenant(updated ?? existing, latest, provisioning));
  });

  router.post("/instance/settings/tenants/:tenantId/archive", async (req, res) => {
    assertCanManageInstanceSettings(req);
    const tenantId = req.params.tenantId as string;
    const existing = await loadTenantOrThrow(tenantId);
    const provisioning = await getTenantProvisioningSettings();
    const [updated] = await db
      .update(tenantInstances)
      .set({ status: "archived", updatedAt: new Date() })
      .where(eq(tenantInstances.id, tenantId))
      .returning();
    const government = await db
      .select({ id: governments.id })
      .from(governments)
      .where(eq(governments.tenantInstanceId, tenantId))
      .then((rows) => rows[0] ?? null);
    const actor = getActorInfo(req);
    await logAudit(db, {
      governmentId: government?.id ?? null,
      actorType: "user",
      actorId: actor.actorId,
      action: "government.archived",
      entityType: "tenant_instance",
      entityId: tenantId,
      details: { status: "archived" },
    });
    const job = await createProvisioningJob({
      tenantId,
      kind: "archive",
      trigger: "manual_archive",
      queued: false,
    });
    res.json(toTenant(updated ?? existing, job, provisioning));
  });

  return router;
}
