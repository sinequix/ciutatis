import { Router } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { companies } from "@paperclipai/db";
import {
  publicRequestCommentSchema,
  publicRequestCreateSchema,
} from "@paperclipai/shared";
import { validate } from "../middleware/validate.js";
import { heartbeatService, logActivity, publicPortalService } from "../services/index.js";
import { assertPortalPublicEnabled } from "../services/entitlements.js";
import { getActorInfo } from "./authz.js";
import { logger } from "../middleware/logger.js";

export function publicPortalRoutes(db: Db) {
  const router = Router();
  const portal = publicPortalService(db);
  const heartbeat = heartbeatService(db);

  router.get("/search", async (req, res) => {
    const results = await portal.searchPublic({ q: typeof req.query.q === "string" ? req.query.q : undefined });
    res.json(results);
  });

  router.get("/institutions", async (req, res) => {
    const institutions = await portal.listInstitutions({ q: typeof req.query.q === "string" ? req.query.q : undefined });
    res.json(institutions);
  });

  router.get("/institutions/:institutionSlug", async (req, res) => {
    const institution = await portal.getInstitutionBySlug(req.params.institutionSlug);
    if (!institution) {
      res.status(404).json({ error: "Institution not found" });
      return;
    }
    res.json(institution);
  });

  router.get("/places/:pathPrefix", async (req, res) => {
    const pathPrefix = decodeURIComponent(req.params.pathPrefix);
    const place = await portal.getPlaceByPathPrefix(pathPrefix);
    if (!place) {
      res.status(404).json({ error: "Place not found" });
      return;
    }
    res.json(place);
  });

  router.get("/nominatim/search", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const country = typeof req.query.country === "string" ? req.query.country : undefined;
    if (!q.trim()) {
      res.status(400).json({ error: "Query required" });
      return;
    }
    const results = await portal.searchNominatim(q.trim(), country);
    res.json(results);
  });

  router.get("/nominatim/lookup", async (req, res) => {
    const osmType = typeof req.query.osm_type === "string" ? req.query.osm_type : "";
    const osmId = typeof req.query.osm_id === "string" ? req.query.osm_id : "";
    if (!osmType || !osmId) {
      res.status(400).json({ error: "osm_type and osm_id required" });
      return;
    }
    const result = await portal.lookupNominatim(osmType, osmId);
    if (!result) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(result);
  });

  router.post("/places", async (req, res) => {
    try {
      const place = await portal.createPlaceFromNominatim(req.body);
      res.status(201).json(place);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Failed to create place" });
    }
  });

  router.get("/requests", async (req, res) => {
    const requests = await portal.listPublicRequests({
      institutionSlug:
        typeof req.query.institutionSlug === "string" ? req.query.institutionSlug : undefined,
      publicStatus:
        typeof req.query.publicStatus === "string" ? req.query.publicStatus : undefined,
      category:
        typeof req.query.category === "string" ? req.query.category : undefined,
      q: typeof req.query.q === "string" ? req.query.q : undefined,
    });
    res.json(requests);
  });

  router.get("/requests/:publicId", async (req, res) => {
    const detail = await portal.getPublicRequest(req.params.publicId, {
      userId: req.actor.type === "board" ? req.actor.userId ?? null : null,
    });

    if (!detail) {
      res.status(404).json({ error: "Public request not found" });
      return;
    }

    res.json(detail);
  });

  router.post("/requests", validate(publicRequestCreateSchema), async (req, res) => {
    const companyId = req.body.institutionId
      ?? await db
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.slug, req.body.institutionSlug))
        .then((rows) => rows[0]?.id ?? null);
    if (!companyId) {
      res.status(404).json({ error: "Institution not found" });
      return;
    }
    await assertPortalPublicEnabled(db, companyId);

    const submissionMode = req.body.submissionMode as string;
    const ownerUserId =
      submissionMode === "account" && req.actor.type === "board"
        ? req.actor.userId ?? null
        : null;

    const created = await portal.createPublicRequest({
      ...req.body,
      ownerUserId,
    });

    if (req.actor.type !== "none") {
      const actor = getActorInfo(req);
      await logActivity(db, {
        companyId: created.companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "issue.created",
        entityType: "issue",
        entityId: created.issueId,
        details: {
          source: "public_portal",
          publicId: created.result.publicId,
          submissionMode,
          category: req.body.category,
        },
      });
    } else {
      await logActivity(db, {
        companyId: created.companyId,
        actorType: "system",
        actorId: "public-portal",
        action: "issue.created",
        entityType: "issue",
        entityId: created.issueId,
        details: {
          source: "public_portal",
          publicId: created.result.publicId,
          submissionMode,
          category: req.body.category,
        },
      });
    }

    if (created.assigneeAgentId) {
      void heartbeat
        .wakeup(created.assigneeAgentId, {
          source: "assignment",
          triggerDetail: "system",
          reason: "public_portal_request",
          payload: {
            issueId: created.issueId,
            mutation: "create",
            source: "public_portal",
          },
          requestedByActorType: req.actor.type === "board" ? "user" : "system",
          requestedByActorId:
            req.actor.type === "board" ? (req.actor.userId ?? "public-portal") : "public-portal",
          contextSnapshot: {
            issueId: created.issueId,
            source: "public_portal",
          },
        })
        .catch((err) => {
          logger.warn({ err, issueId: created.issueId }, "failed to wake assignee for public portal request");
        });
    }

    res.status(201).json(created.result);
  });

  router.post("/requests/:publicId/comments", validate(publicRequestCommentSchema), async (req, res) => {
    const publicIdParam = Array.isArray(req.params.publicId) ? req.params.publicId[0] : req.params.publicId;
    const created = await portal.addPublicComment(publicIdParam, req.body, {
      userId: req.actor.type === "board" ? req.actor.userId ?? null : null,
    });

    if (req.actor.type !== "none") {
      const actor = getActorInfo(req);
      await logActivity(db, {
        companyId: created.companyId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        agentId: actor.agentId,
        runId: actor.runId,
        action: "issue.comment_added",
        entityType: "issue",
        entityId: created.issueId,
        details: {
          source: "public_portal",
          commentId: created.comment.id,
        },
      });
    } else {
      await logActivity(db, {
        companyId: created.companyId,
        actorType: "system",
        actorId: "public-portal",
        action: "issue.comment_added",
        entityType: "issue",
        entityId: created.issueId,
        details: {
          source: "public_portal",
          commentId: created.comment.id,
        },
      });
    }

    if (created.assigneeAgentId) {
      void heartbeat
        .wakeup(created.assigneeAgentId, {
          source: "automation",
          triggerDetail: "system",
          reason: "public_portal_follow_up",
          payload: {
            issueId: created.issueId,
            commentId: created.comment.id,
            mutation: "comment",
            source: "public_portal",
          },
          requestedByActorType: req.actor.type === "board" ? "user" : "system",
          requestedByActorId:
            req.actor.type === "board" ? (req.actor.userId ?? "public-portal") : "public-portal",
          contextSnapshot: {
            issueId: created.issueId,
            commentId: created.comment.id,
            source: "public_portal",
          },
        })
        .catch((err) => {
          logger.warn({ err, issueId: created.issueId }, "failed to wake assignee for public portal follow-up");
        });
    }

    res.status(201).json({ ok: true });
  });

  return router;
}
