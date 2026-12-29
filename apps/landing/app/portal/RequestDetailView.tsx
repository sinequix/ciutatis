// What the tracking page of one public request draws. It holds no state: `RequestDetail` reads the API.
import { AlertCircle, ArrowLeft, Check, Copy, Rss } from "lucide-react";

import { portalPath, routePath, type Locale } from "../../lib/routes";
import {
  isRequestFinished,
  requestCategoryLabel,
  requestStatusLabel,
  type RequestLookup,
} from "../../lib/institution-portal";
import {
  formatDuration,
  formatTimestamp,
  publicComments,
  requestFeedHref,
  requestPermalink,
  timelineKindLabel,
  timelineMilestones,
} from "../../lib/request-timeline";

const copy = {
  es: {
    portal: "Portal público",
    tracking: "Seguimiento",
    loading: "Cargando el pedido…",
    missingTitle: "No encontramos este pedido",
    missingBody: (publicId: string) => `No hay un pedido público con el número «${publicId}» en este portal.`,
    failedTitle: "No pudimos cargar el pedido",
    failedBody: "No se pudo leer el pedido. Probá de nuevo en un momento.",
    retry: "Reintentar",
    back: "Volver al portal",
    copy: "Copiar enlace",
    copied: "Enlace copiado",
    feed: "Feed Atom de la institución",
    timeline: "Línea de tiempo",
    comments: "Comentarios públicos",
    noComments: "Todavía no hay comentarios públicos.",
    elapsed: "Tiempo transcurrido",
    firstResponse: "Primera respuesta",
    resolved: "Hasta el cierre",
    pending: "Todavía no",
    description: "Pedido publicado",
  },
  en: {
    portal: "Public portal",
    tracking: "Tracking",
    loading: "Loading the request…",
    missingTitle: "We could not find this request",
    missingBody: (publicId: string) => `There is no public request with the number “${publicId}” on this portal.`,
    failedTitle: "We could not load the request",
    failedBody: "The request could not be read. Try again in a moment.",
    retry: "Try again",
    back: "Back to the portal",
    copy: "Copy link",
    copied: "Link copied",
    feed: "Atom feed of the institution",
    timeline: "Timeline",
    comments: "Public comments",
    noComments: "There are no public comments yet.",
    elapsed: "Elapsed time",
    firstResponse: "First response",
    resolved: "Until close",
    pending: "Not yet",
    description: "Published request",
  },
} as const;

export function RequestDetailView({
  locale,
  slug,
  publicId,
  lookup,
  copied,
  onRetry,
  onCopy,
}: {
  locale: Locale;
  slug: string;
  publicId: string;
  lookup: RequestLookup | null;
  copied: boolean;
  onRetry: () => void;
  onCopy: () => void;
}) {
  const t = copy[locale];

  if (!lookup) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center" role="status">
        <div className="text-center">
          <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" aria-hidden="true" />
          <p className="text-sm text-[var(--muted-strong)]">{t.loading}</p>
        </div>
      </div>
    );
  }

  if (lookup.status !== "found") {
    const missing = lookup.status === "missing";
    return (
      <div className="space-y-10">
        <a href={portalPath(locale, slug)} className="flex items-center gap-1 text-sm text-[var(--muted-strong)] hover:text-[var(--ink)]">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {t.back}
        </a>
        <section className="mx-auto flex max-w-xl flex-col items-center gap-4 py-10 text-center" role={missing ? undefined : "alert"}>
          <AlertCircle className="h-8 w-8 text-[var(--muted-strong)]" aria-hidden="true" />
          <h1 className="text-3xl font-normal text-[var(--ink)] font-serif">{missing ? t.missingTitle : t.failedTitle}</h1>
          <p className="text-base leading-relaxed text-[var(--muted-strong)]">{missing ? t.missingBody(publicId) : t.failedBody}</p>
          {missing ? null : (
            <button type="button" className="hero-button-solid" onClick={onRetry}>
              {t.retry}
            </button>
          )}
        </section>
      </div>
    );
  }

  const request = lookup.request;
  const permalink = requestPermalink(locale, slug, request.publicId);
  const milestones = timelineMilestones(request.timeline);
  const comments = publicComments(request);
  const finished = isRequestFinished(request.publicStatus);

  return (
    <div className="space-y-10">
      <nav aria-label={locale === "es" ? "Migas de pan" : "Breadcrumb"} className="flex flex-wrap items-center gap-2 text-sm">
        <a href={routePath(locale, "portal")} className="text-[var(--muted-strong)] hover:text-[var(--ink)]">
          {t.portal}
        </a>
        <span className="text-[var(--muted)]">/</span>
        <a href={portalPath(locale, slug)} className="text-[var(--muted-strong)] hover:text-[var(--ink)]">
          {request.institutionName}
        </a>
        <span className="text-[var(--muted)]">/</span>
        <span className="font-medium text-[var(--ink)]" aria-current="page">
          {t.tracking}
        </span>
      </nav>

      <header className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">{t.tracking}</p>
        <h1 className="text-4xl font-normal leading-tight text-[var(--ink)] font-serif">{request.publicTitle}</h1>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[var(--muted-strong)]">
          <span>
            {locale === "es" ? "Número" : "Number"}: <span className="font-mono text-[var(--ink)]">{request.publicId}</span>
          </span>
          <span>{request.institutionName}</span>
          <span
            className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${
              finished ? "border-[var(--border-strong)] text-[var(--muted-strong)]" : "border-[var(--accent)] text-[var(--ink)]"
            }`}
          >
            {requestStatusLabel(locale, request.publicStatus)}
          </span>
          <span>{requestCategoryLabel(locale, request.category)}</span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="ghost-button" onClick={onCopy}>
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copied ? t.copied : t.copy}
          </button>
          <a className="ghost-button" href={requestFeedHref(slug)}>
            <Rss className="h-4 w-4" aria-hidden="true" />
            {t.feed}
          </a>
          <a className="sr-only" href={permalink}>
            {permalink}
          </a>
        </div>
      </header>

      <section aria-labelledby="request-metrics" className="grid gap-3 sm:grid-cols-3">
        <h2 id="request-metrics" className="sr-only">
          {t.elapsed}
        </h2>
        <Metric label={t.elapsed} value={formatDuration(request.metrics.elapsedMs, locale)} />
        <Metric
          label={t.firstResponse}
          value={request.metrics.firstResponseMs == null ? t.pending : formatDuration(request.metrics.firstResponseMs, locale)}
        />
        <Metric
          label={t.resolved}
          value={request.metrics.resolvedMs == null ? t.pending : formatDuration(request.metrics.resolvedMs, locale)}
        />
      </section>

      <section aria-labelledby="request-body" className="space-y-3">
        <h2 id="request-body" className="text-2xl font-normal text-[var(--ink)] font-serif">
          {t.description}
        </h2>
        <p className="whitespace-pre-wrap text-base leading-relaxed text-[var(--muted-strong)]">{request.publicDescription}</p>
      </section>

      <section aria-labelledby="request-timeline" className="space-y-4">
        <h2 id="request-timeline" className="text-2xl font-normal text-[var(--ink)] font-serif">
          {t.timeline}
        </h2>
        <ol className="space-y-3">
          {milestones.map((event) => (
            <li key={event.id} className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
              <p className="text-sm font-semibold text-[var(--ink)]">{timelineKindLabel(locale, event.kind)}</p>
              <p className="mt-1 text-sm leading-relaxed text-[var(--muted-strong)]">{event.body}</p>
              <p className="mt-2 text-xs text-[var(--muted-strong)]">
                {formatTimestamp(event.at, locale)}
                {event.actorLabel ? ` · ${event.actorLabel}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="request-comments" className="space-y-4">
        <h2 id="request-comments" className="text-2xl font-normal text-[var(--ink)] font-serif">
          {t.comments}
        </h2>
        {comments.length === 0 ? (
          <p className="text-sm text-[var(--muted-strong)]">{t.noComments}</p>
        ) : (
          <ol className="space-y-3">
            {comments.map((event) => (
              <li key={event.id} className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                <p className="text-sm leading-relaxed text-[var(--ink)]">{event.body}</p>
                <p className="mt-2 text-xs text-[var(--muted-strong)]">
                  {formatTimestamp(event.at, locale)}
                  {event.actorLabel ? ` · ${event.actorLabel}` : ""}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted-strong)]">{label}</p>
      <p className="mt-2 text-lg text-[var(--ink)]">{value}</p>
    </div>
  );
}
