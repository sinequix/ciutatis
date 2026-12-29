// Helpers of the public tracking page: timestamps, durations, comments and the permalink of a request.
import type { Locale } from "./routes";
import { institutionFeedPath, portalRequestPath } from "./routes";
import type { PublicRequestDetail, PublicRequestTimelineEvent } from "./institution-portal";

const DATE_LOCALE: Record<Locale, string> = { es: "es-AR", en: "en-US" };

/** A stored timestamp, in UTC so the same instant reads the same in a test and on the page. Empty when it is not a date. */
export function formatTimestamp(value: string, locale: Locale): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(DATE_LOCALE[locale], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  });
}

/** A duration in whole minutes, hours or days. Less than a minute is said as such. */
export function formatDuration(ms: number, locale: Locale): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return locale === "es" ? "menos de un minuto" : "less than a minute";
  if (minutes < 60) {
    return locale === "es" ? `${minutes} ${minutes === 1 ? "minuto" : "minutos"}` : `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    return locale === "es" ? `${hours} ${hours === 1 ? "hora" : "horas"}` : `${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  const days = Math.floor(hours / 24);
  return locale === "es" ? `${days} ${days === 1 ? "día" : "días"}` : `${days} ${days === 1 ? "day" : "days"}`;
}

const MILESTONE_KINDS = new Set(["received", "human_triage", "triage", "status_change", "responded", "closed"]);

/** The milestones of a request, without the public comments, in the order the API already sorted them. */
export function timelineMilestones(timeline: PublicRequestTimelineEvent[]): PublicRequestTimelineEvent[] {
  return timeline.filter((event) => MILESTONE_KINDS.has(event.kind));
}

/** Public comments, oldest first. Taken from the timeline when it is there, otherwise from the stored updates. */
export function publicComments(request: Pick<PublicRequestDetail, "timeline" | "updates">): PublicRequestTimelineEvent[] {
  const fromTimeline = request.timeline.filter((event) => event.kind === "comment");
  if (fromTimeline.length > 0) return fromTimeline;
  return request.updates
    .filter((update) => update.kind === "citizen_follow_up")
    .map((update) => ({
      id: update.id,
      kind: "comment" as const,
      at: update.createdAt,
      actorLabel: update.actorLabel,
      body: update.body,
      status: null,
    }))
    .sort((left, right) => left.at.localeCompare(right.at) || left.id.localeCompare(right.id));
}

export function requestPermalink(locale: Locale, slug: string, publicId: string): string {
  return portalRequestPath(locale, slug, publicId);
}

export function requestFeedHref(slug: string): string {
  return institutionFeedPath(slug);
}

export const TIMELINE_KIND_LABEL: Record<Locale, Record<string, string>> = {
  es: {
    received: "Recibida",
    human_triage: "Triaje humano",
    triage: "En análisis",
    status_change: "Cambio de estado",
    comment: "Comentario público",
    responded: "Respondida",
    closed: "Cerrada",
  },
  en: {
    received: "Received",
    human_triage: "Human triage",
    triage: "In analysis",
    status_change: "Status change",
    comment: "Public comment",
    responded: "Responded",
    closed: "Closed",
  },
};

export function timelineKindLabel(locale: Locale, kind: string): string {
  return TIMELINE_KIND_LABEL[locale][kind] ?? kind.replace(/_/g, " ");
}
