import { and, eq, inArray, notInArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  authSessions,
  authUsers,
  authVerifications,
  issueComments,
  issues,
  joinRequests,
  publicContributions,
  publicRequests,
  publicRequestUpdates,
  type Db,
} from "@ciutatis/db-cloudflare";
import { logRequesterGone, withoutContact, withoutReport } from "../lib/public-portal.js";
import { forgetContributor } from "../routes/collaborate.js";
import { tokenOwner } from "./one-time-tokens.js";

/**
 * Deleting a citizen account. The rows that hang from the account by a foreign key go with it: sessions, password,
 * saved panels, shared links, public name and subscriptions. This module is about what does not:
 *
 * - the requests the person made stay with the institution, and stop saying who made them;
 * - the documents they sent stay, and the row and the manifest that said who sent them stop saying it;
 * - the links sent by email and a request to join an institution stop naming them.
 *
 * What the activity log wrote keeps the id of the account as its actor: with the account gone it names nobody, and
 * the log is the record of what was done. docs/economy-dashboard/BAJA-DE-CUENTA.md has the whole list.
 */

/** What is left where the person's words were, when they ask for them to go too. */
export const WITHDRAWN_TEXT = "Texto retirado a pedido de quien lo escribió";

/** A request the institution is done with. Any other one is still open. */
const DONE_STATUSES = ["resolved", "closed"];
const PENDING_REVIEW = "pending_review";
/** The words of the trigger `user_keep_while_charged` (migration 0018). */
const KEPT_WHILE_CHARGED = "cancel it at the provider first";

export interface Leaving {
  /** Requests in the name of the account. They stay, without it. */
  requests: number;
  /** The ones the institution has not closed: nobody there can write back about them afterwards. */
  openRequests: number;
  /** Documents sent in the name of the account. */
  contributions: number;
}

/** What the page tells the person before it asks for the password. */
export async function whatStays(db: Db, userId: string): Promise<Leaving> {
  const [requests, open, contributions] = await Promise.all([
    db.$count(publicRequests, eq(publicRequests.ownerUserId, userId)),
    db.$count(publicRequests, and(eq(publicRequests.ownerUserId, userId), notInArray(publicRequests.publicStatus, DONE_STATUSES))),
    db.$count(publicContributions, eq(publicContributions.userId, userId)),
  ]);
  return { requests, openRequests: open, contributions };
}

/**
 * The manifests in the bucket of the documents the person sent and nobody reviewed yet. It runs before the rows
 * are deleted, because the rows are what says which manifests are theirs. It throws when one cannot be written.
 */
export async function forgetInManifests(db: Db, bucket: R2Bucket | undefined, userId: string): Promise<void> {
  const pending = await db
    .select({ documentId: publicContributions.documentId })
    .from(publicContributions)
    .where(and(eq(publicContributions.userId, userId), eq(publicContributions.status, PENDING_REVIEW)));
  const submissions = pending.flatMap((row) => (row.documentId ? [row.documentId] : []));
  if (submissions.length === 0) return;
  if (!bucket) throw new Error("the bucket of the contributions is not bound");
  for (const submissionId of submissions) await forgetContributor(bucket, submissionId);
}

/** The account has a subscription that charges, or a checkout that can still be paid: the table refused to let it go. */
export class SubscriptionOpenError extends Error {}

function refusedByTrigger(error: unknown): boolean {
  for (let at: unknown = error, depth = 0; at && depth < 5; depth += 1) {
    if (String((at as { message?: unknown }).message ?? at).includes(KEPT_WHILE_CHARGED)) return true;
    at = (at as { cause?: unknown }).cause;
  }
  return false;
}

/** The description of an issue with nothing of the person who sent it: no contact, and no report when they asked for that. */
function withoutThePerson(description: string | null, withdrawText: boolean): string | null {
  const kept = description === null ? null : withoutContact(description);
  return withdrawText ? withoutReport(kept ?? "", WITHDRAWN_TEXT) : kept;
}

/**
 * Everything the database changes, in one batch: all of it happens or none of it does. The sessions that were open
 * come back, for their copies to be dropped. The account's own row goes last, and a trigger refuses it while a
 * subscription is open: then nothing above it happened either, and `SubscriptionOpenError` says why.
 *
 * The batch finds the requests of the account when it runs, so one sent while this was reading is un-named with the
 * others. It does not grow with them: the only statement a request gets is the one that rewrites its description,
 * when something of the person leaves it. A batch cannot read, so that text is worked out before it. A request that
 * was not there to be read has its description rewritten right after: see `scrubLate`. A request written once the
 * account is gone is un-named by whoever writes it: `createPublicRequest`.
 */
export async function eraseAccount(db: Db, userId: string, { withdrawText }: { withdrawText: boolean }): Promise<{ sessions: string[] }> {
  const now = new Date().toISOString();
  const read = await db
    .select({ issueId: publicRequests.issueId, description: issues.description })
    .from(publicRequests)
    .innerJoin(issues, eq(issues.id, publicRequests.issueId))
    .where(eq(publicRequests.ownerUserId, userId));
  const theirs = eq(publicRequests.ownerUserId, userId);
  const theirIssues = db.select({ id: publicRequests.issueId }).from(publicRequests).where(theirs);
  const theirRequests = db
    .select({ id: publicRequests.id })
    .from(publicRequests)
    .where(and(theirs, eq(publicRequests.submissionMode, "account")));

  // These find the requests by their owner, so they go before the statement that takes the owner away.
  const whileTheirs: BatchItem<"sqlite">[] = [
    // The public copy of each follow-up has no author: it is theirs because the request is.
    ...(withdrawText
      ? [
          db
            .update(publicRequestUpdates)
            .set({ body: WITHDRAWN_TEXT, updatedAt: now })
            .where(and(eq(publicRequestUpdates.kind, "citizen_follow_up"), inArray(publicRequestUpdates.publicRequestId, theirRequests))),
        ]
      : []),
    // Written only when something of the person leaves it. The description was read before this batch, and writing
    // the same text back would undo what the institution saved in between.
    ...read.flatMap((request) => {
      const description = withoutThePerson(request.description, withdrawText);
      return description === request.description ? [] : [db.update(issues).set({ description }).where(eq(issues.id, request.issueId))];
    }),
    db
      .update(issues)
      .set({ createdByUserId: null, ...(withdrawText ? { title: WITHDRAWN_TEXT } : {}), updatedAt: now })
      .where(inArray(issues.id, theirIssues)),
    logRequesterGone(db, theirs, { withdrawText, now }),
  ];
  const unnamed = db
    .update(publicRequests)
    .set({
      ownerUserId: null,
      contactName: null,
      contactEmail: null,
      ...(withdrawText ? { publicTitle: WITHDRAWN_TEXT, publicSummary: WITHDRAWN_TEXT, publicDescription: WITHDRAWN_TEXT } : {}),
      updatedAt: now,
    })
    .where(theirs)
    .returning({ issueId: publicRequests.issueId });
  const rest: BatchItem<"sqlite">[] = [
    db
      .update(issueComments)
      .set({ authorUserId: null, ...(withdrawText ? { body: WITHDRAWN_TEXT, updatedAt: now } : {}) })
      .where(eq(issueComments.authorUserId, userId)),
    db.delete(publicContributions).where(eq(publicContributions.userId, userId)),
    db.update(joinRequests).set({ requestingUserId: null, requestEmailSnapshot: null, updatedAt: now }).where(eq(joinRequests.requestingUserId, userId)),
    db
      .delete(authVerifications)
      .where(inArray(authVerifications.identifier, [tokenOwner("citizen-reset-password", userId), tokenOwner("citizen-verify-email", userId)])),
    db.delete(authUsers).where(eq(authUsers.id, userId)),
  ];

  const closed = db.delete(authSessions).where(eq(authSessions.userId, userId)).returning({ id: authSessions.id });
  const statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [closed, ...whileTheirs, unnamed, ...rest];

  let results: unknown[];
  try {
    results = await db.batch(statements);
  } catch (error) {
    if (refusedByTrigger(error)) throw new SubscriptionOpenError("a subscription of the account is still open");
    throw error;
  }
  // What a statement of the batch returned, found by the statement and not by where it sits in the batch.
  const returned = <Rows>(statement: BatchItem<"sqlite"> & PromiseLike<Rows>) => results[statements.indexOf(statement)] as Rows;

  // The account is gone. What is left is the description of a request nobody had read, and it is reported, not raised.
  const known = new Set(read.map((request) => request.issueId));
  const late = returned(unnamed).flatMap((request) => (known.has(request.issueId) ? [] : [request.issueId]));
  try {
    await scrubLate(db, late, withdrawText);
  } catch (error) {
    console.error("[account-deletion] the description of a late request keeps what the person wrote", error instanceof Error ? error.message : error);
  }
  return { sessions: returned(closed).map((session) => session.id) };
}

/**
 * The descriptions of the requests that were sent between the read and the batch of `eraseAccount`. The batch took
 * everything else of the person from them.
 */
async function scrubLate(db: Db, issueIds: string[], withdrawText: boolean): Promise<void> {
  for (const issueId of issueIds) {
    const [issue] = await db.select({ description: issues.description }).from(issues).where(eq(issues.id, issueId));
    if (!issue) continue;
    const description = withoutThePerson(issue.description, withdrawText);
    if (description !== issue.description) await db.update(issues).set({ description }).where(eq(issues.id, issueId));
  }
}
