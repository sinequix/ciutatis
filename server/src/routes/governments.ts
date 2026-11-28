import { Router, type Request } from "express";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { costEvents, governmentEntitlements, governmentMemberships, governments, instanceUserRoles } from "@paperclipai/db";
import { badRequest, conflict, forbidden, notFound } from "../errors.js";
import { getActorInfo } from "./authz.js";
import { logAudit } from "../services/audit-log.js";
import {
  canPatchGovernmentMember,
  nextEnrollmentStatus,
  operationalStatusForEnrollment,
  platformCanReadGovernmentCosts,
  platformCanReplaceEntitlements,
  type EnrollmentAction,
} from "../services/enrollment.js";

async function platformRole(db: Db, userId: string | null | undefined) {
  if (!userId) return null;
  const row = await db
    .select({ role: instanceUserRoles.role })
    .from(instanceUserRoles)
    .where(eq(instanceUserRoles.userId, userId))
    .then((rows) => rows[0] ?? null);
  return row?.role ?? null;
}

async function governmentRole(db: Db, governmentId: string, userId: string | null | undefined) {
  if (!userId) return null;
  const row = await db
    .select({ membershipRole: governmentMemberships.membershipRole, status: governmentMemberships.status })
    .from(governmentMemberships)
    .where(and(
      eq(governmentMemberships.governmentId, governmentId),
      eq(governmentMemberships.principalType, "user"),
      eq(governmentMemberships.principalId, userId),
      eq(governmentMemberships.status, "active"),
    ))
    .then((rows) => rows[0] ?? null);
  return row?.membershipRole ?? null;
}

function boardUserId(req: Request) {
  return req.actor.type === "board" ? req.actor.userId ?? null : null;
}

function requireBoard(req: Request) {
  if (req.actor.type !== "board") throw forbidden("Board access required");
}

async function loadGovernment(db: Db, governmentId: string) {
  const government = await db.select().from(governments).where(eq(governments.id, governmentId)).then((rows) => rows[0] ?? null);
  if (!government) throw notFound("Government not found");
  return government;
}

export function governmentRoutes(db: Db) {
  const router = Router();

  router.get("/governments", async (req, res) => {
    requireBoard(req);
    const userId = boardUserId(req);
    const role = await platformRole(db, userId);
    if (role || req.actor.source === "local_implicit" || req.actor.isInstanceAdmin) {
      res.json(await db.select().from(governments));
      return;
    }
    const rows = await db
      .select({ government: governments })
      .from(governmentMemberships)
      .innerJoin(governments, eq(governments.id, governmentMemberships.governmentId))
      .where(and(
        eq(governmentMemberships.principalType, "user"),
        eq(governmentMemberships.principalId, userId ?? ""),
        eq(governmentMemberships.status, "active"),
      ));
    res.json(rows.map((row) => row.government));
  });

  router.post("/governments", async (req, res) => {
    requireBoard(req);
    const userId = boardUserId(req);
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const countryCode = typeof req.body?.countryCode === "string" ? req.body.countryCode.trim().toUpperCase() : "";
    const jurisdictionType = typeof req.body?.jurisdictionType === "string" && req.body.jurisdictionType.trim()
      ? req.body.jurisdictionType.trim()
      : "municipality";
    if (!name || !countryCode) throw badRequest("name and countryCode are required");
    const [created] = await db.insert(governments).values({
      name,
      countryCode,
      jurisdictionType,
      status: "draft",
      enrollmentStatus: "draft",
      geoId: typeof req.body?.geoId === "string" ? req.body.geoId : null,
      claimedByUserId: userId,
    }).returning();
    const actor = getActorInfo(req);
    await logAudit(db, {
      governmentId: created.id,
      actorType: "user",
      actorId: actor.actorId,
      actorRole: await platformRole(db, userId),
      action: "government.claimed",
      entityType: "government",
      entityId: created.id,
      details: { enrollmentStatus: "draft" },
    });
    res.status(201).json(created);
  });

  router.get("/governments/:governmentId", async (req, res) => {
    requireBoard(req);
    const governmentId = req.params.governmentId as string;
    const government = await loadGovernment(db, governmentId);
    const userId = boardUserId(req);
    const role = await platformRole(db, userId);
    const memberRole = await governmentRole(db, governmentId, userId);
    if (!role && !memberRole && req.actor.source !== "local_implicit" && !req.actor.isInstanceAdmin) {
      throw notFound("Government not found");
    }
    res.json(government);
  });

  router.patch("/governments/:governmentId", async (req, res) => {
    requireBoard(req);
    const governmentId = req.params.governmentId as string;
    const government = await loadGovernment(db, governmentId);
    if (government.enrollmentStatus !== "draft") throw forbidden("Government draft is closed", { code: "government_not_ready" });
    const userId = boardUserId(req);
    const role = await platformRole(db, userId);
    const isClaimant = !!userId && government.claimedByUserId === userId;
    const isPlatform = platformCanReplaceEntitlements(role) || req.actor.source === "local_implicit";
    if (!isClaimant && !isPlatform) throw forbidden("Only the claimant can edit a draft government");
    const patch: { name?: string; legalName?: string | null; updatedAt: Date } = { updatedAt: new Date() };
    if (typeof req.body?.name === "string" && req.body.name.trim()) patch.name = req.body.name.trim();
    if (typeof req.body?.legalName === "string" || req.body?.legalName === null) patch.legalName = req.body.legalName;
    const [updated] = await db.update(governments).set(patch).where(eq(governments.id, governmentId)).returning();
    res.json(updated);
  });

  router.post("/governments/:governmentId/submit", async (req, res) => {
    await transitionEnrollment(db, req, "submit", "government.submitted");
    res.json({ ok: true });
  });

  router.post("/governments/:governmentId/reject", async (req, res) => {
    await transitionEnrollment(db, req, "reject", "government.rejected");
    res.json({ ok: true });
  });

  router.post("/governments/:governmentId/provision", async (req, res) => {
    await transitionEnrollment(db, req, "provision", "government.provision_queued");
    res.json({ ok: true });
  });

  router.post("/governments/:governmentId/resume", async (req, res) => {
    await transitionEnrollment(db, req, "resume", "government.resumed");
    res.json({ ok: true });
  });

  router.post("/governments/:governmentId/suspend", async (req, res) => {
    await transitionEnrollment(db, req, "suspend", "government.suspended");
    res.json({ ok: true });
  });

  router.get("/governments/:governmentId/costs/summary", async (req, res) => {
    requireBoard(req);
    const governmentId = req.params.governmentId as string;
    await loadGovernment(db, governmentId);
    const userId = boardUserId(req);
    const role = req.actor.source === "local_implicit" || req.actor.isInstanceAdmin
      ? "instance_admin"
      : await platformRole(db, userId);
    const memberRole = await governmentRole(db, governmentId, userId);
    if (!platformCanReadGovernmentCosts(role) && !memberRole) {
      throw notFound("Government not found");
    }
    const [row] = await db
      .select({
        costCents: sql<number>`coalesce(sum(${costEvents.costCents}), 0)::int`,
        eventCount: sql<number>`count(*)::int`,
      })
      .from(costEvents)
      .where(eq(costEvents.governmentId, governmentId));
    res.json({
      governmentId,
      costCents: Number(row?.costCents ?? 0),
      eventCount: Number(row?.eventCount ?? 0),
    });
  });

  router.patch("/governments/:governmentId/members/:principalId", async (req, res) => {
    requireBoard(req);
    const governmentId = req.params.governmentId as string;
    const principalId = req.params.principalId as string;
    await loadGovernment(db, governmentId);
    const userId = boardUserId(req);
    const role = await platformRole(db, userId);
    const memberRole = await governmentRole(db, governmentId, userId);
    if (!canPatchGovernmentMember(role, memberRole, req.actor.source === "local_implicit")) {
      throw forbidden("Missing government:members.manage");
    }
    const nextRole = typeof req.body?.membershipRole === "string" ? req.body.membershipRole : "";
    if (!nextRole) throw badRequest("membershipRole is required");
    const [updated] = await db
      .update(governmentMemberships)
      .set({ membershipRole: nextRole, updatedAt: new Date() })
      .where(and(
        eq(governmentMemberships.governmentId, governmentId),
        eq(governmentMemberships.principalType, "user"),
        eq(governmentMemberships.principalId, principalId),
      ))
      .returning();
    if (!updated) throw notFound("Government member not found");
    const actor = getActorInfo(req);
    await logAudit(db, {
      governmentId,
      actorType: "user",
      actorId: actor.actorId,
      actorRole: role ?? memberRole,
      action: "government.member_updated",
      entityType: "government_membership",
      entityId: updated.id,
      details: { principalId, membershipRole: nextRole },
    });
    res.json(updated);
  });

  router.put("/governments/:governmentId/entitlements", async (req, res) => {
    requireBoard(req);
    const governmentId = req.params.governmentId as string;
    await loadGovernment(db, governmentId);
    const userId = boardUserId(req);
    const role = await platformRole(db, userId);
    const memberRole = await governmentRole(db, governmentId, userId);
    const localPlatform = req.actor.source === "local_implicit" || req.actor.isInstanceAdmin;
    if (!platformCanReplaceEntitlements(role) && !localPlatform) {
      if (memberRole === "owner") throw forbidden("Government owners cannot replace entitlements");
      throw forbidden("Missing platform:entitlements.manage");
    }
    const entries = Array.isArray(req.body?.entitlements) ? req.body.entitlements : [];
    await db.delete(governmentEntitlements).where(eq(governmentEntitlements.governmentId, governmentId));
    if (entries.length > 0) {
      await db.insert(governmentEntitlements).values(entries.map((entry: {
        key: string;
        valueBool?: boolean | null;
        valueInt?: number | null;
        valueText?: string | null;
      }) => ({
        governmentId,
        key: entry.key,
        valueBool: entry.valueBool ?? null,
        valueInt: entry.valueInt ?? null,
        valueText: entry.valueText ?? null,
        updatedByUserId: userId,
      })));
    }
    const actor = getActorInfo(req);
    await logAudit(db, {
      governmentId,
      actorType: "user",
      actorId: actor.actorId,
      actorRole: role,
      action: "entitlement.replaced",
      entityType: "government",
      entityId: governmentId,
      details: { keys: entries.map((entry: { key: string }) => entry.key) },
    });
    res.json(await db.select().from(governmentEntitlements).where(eq(governmentEntitlements.governmentId, governmentId)));
  });

  router.post("/governments/:governmentId/pause", async (req, res) => {
    await transitionEnrollment(db, req, "pause", "government.paused");
    res.json({ ok: true });
  });

  router.post("/governments/:governmentId/archive", async (req, res) => {
    await transitionEnrollment(db, req, "archive", "government.archived");
    res.json({ ok: true });
  });

  return router;
}

async function transitionEnrollment(db: Db, req: Request, action: EnrollmentAction, auditAction: string) {
  requireBoard(req);
  const governmentId = req.params.governmentId as string;
  const government = await loadGovernment(db, governmentId);
  const userId = boardUserId(req);
  const role = await platformRole(db, userId);
  const memberRole = await governmentRole(db, governmentId, userId);
  assertEnrollmentActor(req, action, role, memberRole, government.claimedByUserId, userId);
  const enrollmentStatus = nextEnrollmentStatus(government.enrollmentStatus, action);
  if (!enrollmentStatus) {
    throw conflict("Enrollment transition is not allowed", { code: "government_not_ready", from: government.enrollmentStatus, action });
  }
  const [updated] = await db
    .update(governments)
    .set({
      enrollmentStatus,
      status: operationalStatusForEnrollment(enrollmentStatus),
      suspendedAt: action === "suspend" ? new Date() : government.suspendedAt,
      suspensionReason: action === "suspend" && typeof req.body?.reason === "string" ? req.body.reason : government.suspensionReason,
      updatedAt: new Date(),
    })
    .where(eq(governments.id, governmentId))
    .returning();
  if (!updated) throw notFound("Government not found");
  const actor = getActorInfo(req);
  await logAudit(db, {
    governmentId,
    actorType: "user",
    actorId: actor.actorId,
    actorRole: role ?? memberRole,
    action: auditAction,
    entityType: "government",
    entityId: governmentId,
    details: { enrollmentStatus, status: updated.status },
  });
}

function assertEnrollmentActor(
  req: Request,
  action: EnrollmentAction,
  role: string | null,
  memberRole: string | null,
  claimedByUserId: string | null,
  userId: string | null,
) {
  const local = req.actor.source === "local_implicit";
  const platformManager = platformCanReplaceEntitlements(role) || local;
  if (action === "submit") {
    if (platformManager || (userId && claimedByUserId === userId)) return;
    throw forbidden("Only the claimant can submit enrollment");
  }
  if (action === "reject" || action === "provision" || action === "suspend" || action === "archive") {
    if (platformManager) return;
    throw forbidden("Missing platform enrollment permission");
  }
  if (action === "pause" || action === "resume") {
    if (platformManager || memberRole === "owner") return;
    throw forbidden("Missing permission to change government status");
  }
  const unreachable: never = action;
  throw forbidden(`Unhandled enrollment action ${unreachable}`);
}
