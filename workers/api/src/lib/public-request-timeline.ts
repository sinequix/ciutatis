import type {
  PublicRequestMetrics,
  PublicRequestStatus,
  PublicRequestTimelineEvent,
  PublicRequestTimelineKind,
  PublicRequestUpdate,
} from "@ciutatis/civic-shared";

/** Same order for two events of the same instant: reception first, then triage, then later work. */
export const TIMELINE_KIND_ORDER: PublicRequestTimelineKind[] = [
  "received",
  "human_triage",
  "triage",
  "status_change",
  "comment",
  "responded",
  "closed",
];

export const RECEIVED_BODY = "Request received and published after privacy protection.";
export const HUMAN_TRIAGE_BODY = "The request is waiting for a person of the institution to review it.";
export const AGENT_TRIAGE_BODY = "Agent triage started and routing is being prepared.";

const STATUS_FROM_BODY: Record<string, PublicRequestStatus> = {
  "The request was received.": "received",
  "Routing agents are classifying the request.": "triage",
  "The request has been routed for review.": "routed",
  "Work is actively in progress.": "in_progress",
  "The request is waiting on a city-side dependency.": "waiting_on_city",
  "The request was marked resolved.": "resolved",
  "The request was closed.": "closed",
};

function parseTime(value: string): number | null {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function elapsed(from: string, to: string): number {
  const start = parseTime(from);
  const end = parseTime(to);
  if (start === null || end === null) return 0;
  return Math.max(0, end - start);
}

function classify(update: PublicRequestUpdate): { kind: PublicRequestTimelineKind; status: PublicRequestStatus | null } {
  switch (update.kind) {
    case "citizen_follow_up":
      return { kind: "comment", status: null };
    case "status_change": {
      const status = STATUS_FROM_BODY[update.body] ?? null;
      if (status === "resolved") return { kind: "responded", status };
      if (status === "closed") return { kind: "closed", status };
      return { kind: "status_change", status };
    }
    case "system":
      if (update.body === RECEIVED_BODY) return { kind: "received", status: "received" };
      if (update.body === HUMAN_TRIAGE_BODY) return { kind: "human_triage", status: "received" };
      if (update.body === AGENT_TRIAGE_BODY) return { kind: "triage", status: "triage" };
      return { kind: "status_change", status: null };
    default: {
      const exhaustive: never = update.kind;
      return exhaustive;
    }
  }
}

function compareEvents(left: PublicRequestTimelineEvent, right: PublicRequestTimelineEvent) {
  const byTime = (parseTime(left.at) ?? 0) - (parseTime(right.at) ?? 0);
  if (byTime !== 0) return byTime;
  const byKind = TIMELINE_KIND_ORDER.indexOf(left.kind) - TIMELINE_KIND_ORDER.indexOf(right.kind);
  if (byKind !== 0) return byKind;
  return left.id.localeCompare(right.id);
}

/**
 * The public timeline of a request, from the updates the portal already stores.
 * The same input always yields the same events, in the same order.
 */
export function buildPublicRequestTimeline(input: {
  publicId: string;
  publicStatus: PublicRequestStatus | string;
  createdAt: string;
  updatedAt: string;
  updates: PublicRequestUpdate[];
  now: string;
}): { timeline: PublicRequestTimelineEvent[]; metrics: PublicRequestMetrics } {
  const events: PublicRequestTimelineEvent[] = input.updates.map((update) => {
    const classified = classify(update);
    return {
      id: update.id,
      kind: classified.kind,
      at: update.createdAt,
      actorLabel: update.actorLabel,
      body: update.body,
      status: classified.status,
    };
  });

  if (!events.some((event) => event.kind === "received")) {
    events.push({
      id: `received:${input.publicId}`,
      kind: "received",
      at: input.createdAt,
      actorLabel: "Ciutatis Portal",
      body: RECEIVED_BODY,
      status: "received",
    });
  }

  const finished = input.publicStatus === "resolved" || input.publicStatus === "closed";
  if (finished && !events.some((event) => event.kind === "responded" || event.kind === "closed")) {
    const closed = input.publicStatus === "closed";
    events.push({
      id: `${input.publicStatus}:${input.publicId}`,
      kind: closed ? "closed" : "responded",
      at: input.updatedAt,
      actorLabel: "Ciutatis Workflow",
      body: closed ? "The request was closed." : "The request was marked resolved.",
      status: closed ? "closed" : "resolved",
    });
  }

  events.sort(compareEvents);

  const firstResponse = events.find(
    (event) => event.kind === "status_change" || event.kind === "responded" || event.kind === "closed",
  );
  const resolved = events.find((event) => event.kind === "responded" || event.kind === "closed");
  const end = finished ? (resolved?.at ?? input.updatedAt) : input.now;

  return {
    timeline: events,
    metrics: {
      elapsedMs: elapsed(input.createdAt, end),
      firstResponseMs: firstResponse ? elapsed(input.createdAt, firstResponse.at) : null,
      resolvedMs: resolved ? elapsed(input.createdAt, resolved.at) : null,
    },
  };
}
