import { Router, type Request } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { governments, instanceUserRoles } from "@paperclipai/db";
import { forbidden, notFound } from "../errors.js";
import { listUsageDaily, rebuildUsageDaily, usageDailyCsv } from "../services/usage-daily.js";

const REBUILD_ROLES = new Set(["instance_admin", "platform_owner", "platform_operator"]);
const READ_ROLES = new Set([...REBUILD_ROLES, "platform_support", "platform_auditor"]);

async function platformRole(db: Db, req: Request) {
  if (req.actor.type !== "board") return null;
  if (req.actor.source === "local_implicit" || req.actor.isInstanceAdmin) return "instance_admin";
  const userId = req.actor.userId;
  if (!userId) return null;
  const row = await db
    .select({ role: instanceUserRoles.role })
    .from(instanceUserRoles)
    .where(eq(instanceUserRoles.userId, userId))
    .then((rows) => rows[0] ?? null);
  return row?.role ?? null;
}

export function usageDailyRoutes(db: Db) {
  const router = Router();

  router.get("/platform/governments/:governmentId/usage-daily", async (req, res) => {
    const role = await platformRole(db, req);
    if (!role || !READ_ROLES.has(role)) throw forbidden("Missing government:usage.read");
    const governmentId = req.params.governmentId as string;
    const government = await db.select({ id: governments.id }).from(governments).where(eq(governments.id, governmentId)).then((rows) => rows[0] ?? null);
    if (!government) throw notFound("Government not found");
    const from = typeof req.query.from === "string" ? req.query.from : undefined;
    const to = typeof req.query.to === "string" ? req.query.to : undefined;
    const rows = await listUsageDaily(db, governmentId, from, to);
    if (req.query.format === "csv") {
      res.type("text/csv").send(usageDailyCsv(rows));
      return;
    }
    res.json(rows);
  });

  router.post("/platform/governments/:governmentId/usage-daily/rebuild", async (req, res) => {
    const role = await platformRole(db, req);
    if (!role || !REBUILD_ROLES.has(role)) throw forbidden("Missing platform permission to rebuild usage");
    const governmentId = req.params.governmentId as string;
    const government = await db.select({ id: governments.id }).from(governments).where(eq(governments.id, governmentId)).then((rows) => rows[0] ?? null);
    if (!government) throw notFound("Government not found");
    const from = typeof req.query.from === "string" ? req.query.from : undefined;
    const to = typeof req.query.to === "string" ? req.query.to : undefined;
    const window = await rebuildUsageDaily(db, governmentId, from, to);
    res.json({ governmentId, ...window });
  });

  return router;
}
