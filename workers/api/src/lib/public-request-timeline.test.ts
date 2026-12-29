// The public timeline of a request: same updates, same events, same order.
// Run: cd workers/api && pnpm exec vitest run src/lib/public-request-timeline.test.ts
import { describe, expect, it } from "vitest";
import type { PublicRequestUpdate } from "@ciutatis/civic-shared";
import {
  AGENT_TRIAGE_BODY,
  HUMAN_TRIAGE_BODY,
  RECEIVED_BODY,
  buildPublicRequestTimeline,
} from "./public-request-timeline.js";

const CREATED = "2026-12-23T12:00:00.000Z";
const NOW = "2026-12-23T14:00:00.000Z";

function update(over: Partial<PublicRequestUpdate> & Pick<PublicRequestUpdate, "id" | "kind" | "body" | "createdAt">): PublicRequestUpdate {
  return { actorLabel: "Ciutatis Portal", ...over };
}

describe("buildPublicRequestTimeline", () => {
  it("orders reception, human triage and a later comment, and leaves first response empty until the institution answers", () => {
    const built = buildPublicRequestTimeline({
      publicId: "tan-1",
      publicStatus: "received",
      createdAt: CREATED,
      updatedAt: "2026-12-23T12:30:00.000Z",
      now: NOW,
      updates: [
        update({ id: "u2", kind: "system", body: HUMAN_TRIAGE_BODY, createdAt: CREATED }),
        update({ id: "u1", kind: "system", body: RECEIVED_BODY, createdAt: CREATED }),
        update({
          id: "u3",
          kind: "citizen_follow_up",
          actorLabel: "Citizen follow-up",
          body: "Sigue igual esta semana.",
          createdAt: "2026-12-23T12:30:00.000Z",
        }),
      ],
    });

    expect(built.timeline.map((event) => event.kind)).toEqual(["received", "human_triage", "comment"]);
    expect(built.timeline.map((event) => event.id)).toEqual(["u1", "u2", "u3"]);
    expect(built.metrics).toEqual({
      elapsedMs: 2 * 60 * 60 * 1000,
      firstResponseMs: null,
      resolvedMs: null,
    });
  });

  it("treats a status change as the first response, and a later close as the resolution", () => {
    const built = buildPublicRequestTimeline({
      publicId: "tan-2",
      publicStatus: "closed",
      createdAt: CREATED,
      updatedAt: "2026-12-23T13:00:00.000Z",
      now: NOW,
      updates: [
        update({ id: "a", kind: "system", body: RECEIVED_BODY, createdAt: CREATED }),
        update({ id: "b", kind: "system", actorLabel: "Routing Agent", body: AGENT_TRIAGE_BODY, createdAt: CREATED }),
        update({
          id: "c",
          kind: "status_change",
          actorLabel: "Ciutatis Workflow",
          body: "Work is actively in progress.",
          createdAt: "2026-12-23T12:20:00.000Z",
        }),
        update({
          id: "d",
          kind: "status_change",
          actorLabel: "Ciutatis Workflow",
          body: "The request was closed.",
          createdAt: "2026-12-23T13:00:00.000Z",
        }),
      ],
    });

    expect(built.timeline.map((event) => event.kind)).toEqual(["received", "triage", "status_change", "closed"]);
    expect(built.metrics).toEqual({
      elapsedMs: 60 * 60 * 1000,
      firstResponseMs: 20 * 60 * 1000,
      resolvedMs: 60 * 60 * 1000,
    });
  });

  it("adds a received event when the stored updates have none, and a close when the status is finished without one", () => {
    const built = buildPublicRequestTimeline({
      publicId: "tan-3",
      publicStatus: "resolved",
      createdAt: CREATED,
      updatedAt: "2026-12-23T15:00:00.000Z",
      now: NOW,
      updates: [],
    });

    expect(built.timeline.map((event) => [event.id, event.kind, event.at])).toEqual([
      ["received:tan-3", "received", CREATED],
      ["resolved:tan-3", "responded", "2026-12-23T15:00:00.000Z"],
    ]);
    expect(built.metrics.elapsedMs).toBe(3 * 60 * 60 * 1000);
    expect(built.metrics.firstResponseMs).toBe(3 * 60 * 60 * 1000);
    expect(built.metrics.resolvedMs).toBe(3 * 60 * 60 * 1000);
  });

  it("is deterministic: the same updates in another order give the same timeline", () => {
    const updates: PublicRequestUpdate[] = [
      update({ id: "z", kind: "system", body: RECEIVED_BODY, createdAt: CREATED }),
      update({ id: "m", kind: "system", body: HUMAN_TRIAGE_BODY, createdAt: CREATED }),
    ];
    const once = buildPublicRequestTimeline({
      publicId: "tan-4",
      publicStatus: "received",
      createdAt: CREATED,
      updatedAt: CREATED,
      now: NOW,
      updates,
    });
    const again = buildPublicRequestTimeline({
      publicId: "tan-4",
      publicStatus: "received",
      createdAt: CREATED,
      updatedAt: CREATED,
      now: NOW,
      updates: [...updates].reverse(),
    });
    expect(again).toEqual(once);
  });
});
