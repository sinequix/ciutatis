import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import {
  agents,
  budgetIncidents,
  budgetPolicies,
  companies,
  costEvents,
  projects,
  type Db,
} from "@ciutatis/db-cloudflare";

type ScopeType = "company" | "agent" | "project";

type PolicyRow = typeof budgetPolicies.$inferSelect;

function utcMonthWindow(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start: start.toISOString(), end: end.toISOString() };
}

function windowFor(windowKind: string, now = new Date()) {
  if (windowKind === "lifetime") {
    return { start: new Date(Date.UTC(1970, 0, 1)).toISOString(), end: new Date(Date.UTC(9999, 0, 1)).toISOString() };
  }
  return utcMonthWindow(now);
}

export function budgetStatus(observedAmount: number, amount: number, warnPercent: number) {
  if (amount <= 0) return "ok" as const;
  if (observedAmount >= amount) return "hard_stop" as const;
  if (observedAmount >= Math.ceil((amount * warnPercent) / 100)) return "warning" as const;
  return "ok" as const;
}

async function observedBilledCents(db: Db, policy: Pick<PolicyRow, "companyId" | "scopeType" | "scopeId" | "windowKind" | "metric">) {
  if (policy.metric !== "billed_cents") return 0;
  const conditions = [eq(costEvents.companyId, policy.companyId)];
  if (policy.scopeType === "agent") conditions.push(eq(costEvents.agentId, policy.scopeId));
  if (policy.scopeType === "project") conditions.push(eq(costEvents.projectId, policy.scopeId));
  if (policy.windowKind === "calendar_month_utc") {
    const window = utcMonthWindow();
    conditions.push(gte(costEvents.occurredAt, window.start));
    conditions.push(lt(costEvents.occurredAt, window.end));
  }
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${costEvents.costCents}), 0)` })
    .from(costEvents)
    .where(and(...conditions));
  return Number(row?.total ?? 0);
}

async function pauseScope(db: Db, policy: Pick<PolicyRow, "scopeType" | "scopeId">) {
  const now = new Date().toISOString();
  if (policy.scopeType === "agent") {
    await db
      .update(agents)
      .set({ status: "paused", pauseReason: "budget", pausedAt: now, updatedAt: now })
      .where(and(eq(agents.id, policy.scopeId), inArray(agents.status, ["active", "idle", "running", "error"])));
    return;
  }
  if (policy.scopeType === "project") {
    await db
      .update(projects)
      .set({ pauseReason: "budget", pausedAt: now, updatedAt: now })
      .where(eq(projects.id, policy.scopeId));
    return;
  }
  await db
    .update(companies)
    .set({ status: "paused", pauseReason: "budget", pausedAt: now, updatedAt: now })
    .where(eq(companies.id, policy.scopeId));
  await db
    .update(agents)
    .set({ status: "paused", pauseReason: "budget", pausedAt: now, updatedAt: now })
    .where(and(eq(agents.companyId, policy.scopeId), inArray(agents.status, ["active", "idle", "running", "error"])));
}

async function openHardIncident(db: Db, policy: PolicyRow, observedAmount: number) {
  const window = windowFor(policy.windowKind);
  const existing = await db
    .select({ id: budgetIncidents.id })
    .from(budgetIncidents)
    .where(
      and(
        eq(budgetIncidents.policyId, policy.id),
        eq(budgetIncidents.windowStart, window.start),
        eq(budgetIncidents.thresholdType, "hard"),
      ),
    )
    .then((rows) => rows[0] ?? null);
  if (existing) return;
  const now = new Date().toISOString();
  await db.insert(budgetIncidents).values({
    id: crypto.randomUUID(),
    companyId: policy.companyId,
    policyId: policy.id,
    scopeType: policy.scopeType,
    scopeId: policy.scopeId,
    metric: policy.metric,
    windowKind: policy.windowKind,
    windowStart: window.start,
    windowEnd: window.end,
    thresholdType: "hard",
    amountLimit: policy.amount,
    amountObserved: observedAmount,
    status: "open",
    createdAt: now,
    updatedAt: now,
  });
}

async function enforcePolicy(db: Db, policy: PolicyRow) {
  if (!policy.isActive || !policy.hardStopEnabled || policy.amount <= 0) return;
  const observed = await observedBilledCents(db, policy);
  if (observed < policy.amount) return;
  await openHardIncident(db, policy, observed);
  await pauseScope(db, policy);
}

export async function enforceBudgetHardStop(
  db: Db,
  input: { companyId: string; agentId?: string | null; projectId?: string | null },
) {
  const policies = await db
    .select()
    .from(budgetPolicies)
    .where(and(eq(budgetPolicies.companyId, input.companyId), eq(budgetPolicies.isActive, true)));

  const relevant = policies.filter((policy) => {
    if (policy.scopeType === "company" && policy.scopeId === input.companyId) return true;
    if (input.agentId && policy.scopeType === "agent" && policy.scopeId === input.agentId) return true;
    if (input.projectId && policy.scopeType === "project" && policy.scopeId === input.projectId) return true;
    return false;
  });

  for (const policy of relevant) {
    await enforcePolicy(db, policy);
  }

  const hasCompanyPolicy = relevant.some((policy) => policy.scopeType === "company");
  if (!hasCompanyPolicy) {
    const company = await db
      .select({ budgetMonthlyCents: companies.budgetMonthlyCents })
      .from(companies)
      .where(eq(companies.id, input.companyId))
      .then((rows) => rows[0] ?? null);
    const limit = company?.budgetMonthlyCents ?? 0;
    if (limit > 0) {
      const observed = await observedBilledCents(db, {
        companyId: input.companyId,
        scopeType: "company",
        scopeId: input.companyId,
        windowKind: "calendar_month_utc",
        metric: "billed_cents",
      });
      if (observed >= limit) {
        await pauseScope(db, { scopeType: "company", scopeId: input.companyId });
      }
    }
  }

  if (input.agentId && !relevant.some((policy) => policy.scopeType === "agent")) {
    const agent = await db
      .select({ budgetMonthlyCents: agents.budgetMonthlyCents })
      .from(agents)
      .where(eq(agents.id, input.agentId))
      .then((rows) => rows[0] ?? null);
    const limit = agent?.budgetMonthlyCents ?? 0;
    if (limit > 0) {
      const observed = await observedBilledCents(db, {
        companyId: input.companyId,
        scopeType: "agent",
        scopeId: input.agentId,
        windowKind: "calendar_month_utc",
        metric: "billed_cents",
      });
      if (observed >= limit) {
        await pauseScope(db, { scopeType: "agent", scopeId: input.agentId });
      }
    }
  }
}

export async function listBudgetOverview(db: Db, companyId: string) {
  const policies = await db
    .select()
    .from(budgetPolicies)
    .where(eq(budgetPolicies.companyId, companyId));
  const summarized = await Promise.all(
    policies.map(async (policy) => {
      const observedAmount = await observedBilledCents(db, policy);
      return {
        ...policy,
        observedAmount,
        status: budgetStatus(observedAmount, policy.amount, policy.warnPercent),
      };
    }),
  );
  const activeIncidents = await db
    .select()
    .from(budgetIncidents)
    .where(and(eq(budgetIncidents.companyId, companyId), eq(budgetIncidents.status, "open")));
  return { policies: summarized, activeIncidents };
}

export async function upsertBudgetPolicy(
  db: Db,
  input: {
    companyId: string;
    scopeType: ScopeType;
    scopeId: string;
    amount: number;
    metric?: string;
    windowKind?: string;
    warnPercent?: number;
    hardStopEnabled?: boolean;
    actorUserId?: string | null;
  },
) {
  const metric = input.metric ?? "billed_cents";
  const windowKind = input.windowKind ?? (input.scopeType === "project" ? "lifetime" : "calendar_month_utc");
  const now = new Date().toISOString();
  const existing = await db
    .select()
    .from(budgetPolicies)
    .where(
      and(
        eq(budgetPolicies.companyId, input.companyId),
        eq(budgetPolicies.scopeType, input.scopeType),
        eq(budgetPolicies.scopeId, input.scopeId),
        eq(budgetPolicies.metric, metric),
        eq(budgetPolicies.windowKind, windowKind),
      ),
    )
    .then((rows) => rows[0] ?? null);

  const values = {
    amount: input.amount,
    warnPercent: input.warnPercent ?? existing?.warnPercent ?? 80,
    hardStopEnabled: input.hardStopEnabled ?? existing?.hardStopEnabled ?? true,
    isActive: true,
    updatedByUserId: input.actorUserId ?? null,
    updatedAt: now,
  };

  const row = existing
    ? await db
        .update(budgetPolicies)
        .set(values)
        .where(eq(budgetPolicies.id, existing.id))
        .returning()
        .then((rows) => rows[0]!)
    : await db
        .insert(budgetPolicies)
        .values({
          id: crypto.randomUUID(),
          companyId: input.companyId,
          scopeType: input.scopeType,
          scopeId: input.scopeId,
          metric,
          windowKind,
          createdByUserId: input.actorUserId ?? null,
          createdAt: now,
          ...values,
        })
        .returning()
        .then((rows) => rows[0]!);

  if (input.scopeType === "company" && windowKind === "calendar_month_utc") {
    await db
      .update(companies)
      .set({ budgetMonthlyCents: input.amount, updatedAt: now })
      .where(eq(companies.id, input.scopeId));
  }
  if (input.scopeType === "agent" && windowKind === "calendar_month_utc") {
    await db
      .update(agents)
      .set({ budgetMonthlyCents: input.amount, updatedAt: now })
      .where(eq(agents.id, input.scopeId));
  }

  await enforcePolicy(db, row);
  const observedAmount = await observedBilledCents(db, row);
  return { ...row, observedAmount, status: budgetStatus(observedAmount, row.amount, row.warnPercent) };
}
