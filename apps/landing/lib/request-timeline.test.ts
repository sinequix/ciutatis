// Timestamps, durations and the comments of a public tracking page.
// Run: cd apps/landing && pnpm exec tsx --test lib/request-timeline.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatDuration,
  formatTimestamp,
  publicComments,
  requestFeedHref,
  requestPermalink,
  timelineKindLabel,
  timelineMilestones,
} from "./request-timeline";
import type { PublicRequestDetail } from "./institution-portal";

test("a timestamp is shown in UTC, and a value that is not a date is left empty", () => {
  assert.match(formatTimestamp("2026-12-23T12:00:00.000Z", "es"), /2026/);
  assert.match(formatTimestamp("2026-12-23T12:00:00.000Z", "en"), /2026/);
  assert.equal(formatTimestamp("not-a-date", "es"), "");
});

test("a duration is said in minutes, hours or days", () => {
  assert.equal(formatDuration(0, "es"), "menos de un minuto");
  assert.equal(formatDuration(90_000, "en"), "1 minute");
  assert.equal(formatDuration(20 * 60_000, "es"), "20 minutos");
  assert.equal(formatDuration(2 * 60 * 60_000, "en"), "2 hours");
  assert.equal(formatDuration(3 * 24 * 60 * 60_000, "es"), "3 días");
  assert.equal(formatDuration(-1, "es"), "");
});

test("milestones leave comments out, and comments stay in chronological order", () => {
  const request = {
    timeline: [
      { id: "1", kind: "received", at: "2026-12-23T12:00:00.000Z", actorLabel: "Ciutatis Portal", body: "received", status: "received" },
      { id: "3", kind: "comment", at: "2026-12-23T13:00:00.000Z", actorLabel: "Citizen follow-up", body: "later", status: null },
      { id: "2", kind: "human_triage", at: "2026-12-23T12:00:00.000Z", actorLabel: "Ciutatis Portal", body: "wait", status: "received" },
    ],
    updates: [],
  } as Pick<PublicRequestDetail, "timeline" | "updates">;
  assert.deepEqual(
    timelineMilestones(request.timeline).map((event) => event.kind),
    ["received", "human_triage"],
  );
  assert.deepEqual(
    publicComments(request).map((event) => event.body),
    ["later"],
  );
});

test("when the API has no timeline yet, comments are read from the stored updates", () => {
  const request = {
    timeline: [],
    updates: [
      { id: "b", kind: "citizen_follow_up", actorLabel: "Citizen follow-up", body: "second", createdAt: "2026-12-23T13:00:00.000Z" },
      { id: "a", kind: "citizen_follow_up", actorLabel: "Citizen follow-up", body: "first", createdAt: "2026-12-23T12:30:00.000Z" },
      { id: "s", kind: "system", actorLabel: "Ciutatis Portal", body: "received", createdAt: "2026-12-23T12:00:00.000Z" },
    ],
  } as Pick<PublicRequestDetail, "timeline" | "updates">;
  assert.deepEqual(
    publicComments(request).map((event) => event.body),
    ["first", "second"],
  );
});

test("the permalink and the institution feed are the public addresses of the request", () => {
  assert.equal(requestPermalink("es", "tan-municipalidad-de-tandil", "tan-1"), "/es/portal/tan-municipalidad-de-tandil/r/tan-1");
  assert.equal(requestPermalink("en", "tan-municipalidad-de-tandil", "tan-1"), "/portal/tan-municipalidad-de-tandil/r/tan-1");
  assert.equal(requestFeedHref("tan-municipalidad-de-tandil"), "/api/public/institutions/tan-municipalidad-de-tandil/feed.xml");
  assert.equal(timelineKindLabel("es", "human_triage"), "Triaje humano");
  assert.equal(timelineKindLabel("en", "responded"), "Responded");
});
