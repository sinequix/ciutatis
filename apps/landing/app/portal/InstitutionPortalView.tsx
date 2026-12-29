// What the portal of one institution draws: who it is and the public requests it has received.
// It holds no state: `InstitutionPortal` reads the API and hands it what was read.
import { AlertCircle, ArrowLeft, ArrowRight, ChevronRight, Landmark, MapPin, ScrollText, ShieldCheck } from "lucide-react";

import { INSTITUTION_LOGO_SIZE } from "../../lib/critical-assets";
import { portalRequestPath, routePath, type Locale } from "../../lib/routes";
import {
  brandColor,
  isRequestFinished,
  logoPath,
  requestCategoryLabel,
  requestStatusLabel,
  type InstitutionLookup,
  type PublicInstitutionSummary,
  type PublicRequestSummary,
} from "../../lib/institution-portal";
import RequestForm from "./RequestForm";

const copy = {
  es: {
    portal: "Portal público",
    loading: "Cargando el portal…",
    missingTitle: "No encontramos esta institución",
    missingBody: (slug: string) => `No hay un portal público en la dirección «${slug}». La institución puede haber cambiado de nombre o no estar más activa.`,
    failedTitle: "No pudimos cargar el portal",
    failedBody: "No se pudo leer la institución. Probá de nuevo en un momento.",
    retry: "Reintentar",
    find: "Buscar una institución",
    noDescription: "Esta institución todavía no publicó una descripción.",
    prefix: "Prefijo de sus pedidos",
    requestsTitle: "Pedidos públicos",
    requestsCount: (total: number, open: number) =>
      total === 1 ? `1 pedido, ${open === 1 ? "abierto" : "terminado"}` : `${total} pedidos, ${open} ${open === 1 ? "abierto" : "abiertos"}`,
    requestsLoading: "Cargando los pedidos…",
    requestsEmpty: "Esta institución todavía no tiene pedidos públicos.",
    requestsFailed: "No pudimos cargar los pedidos de esta institución.",
    updated: "Actualizado el",
    reference: "Referencia",
    privacyTitle: "Qué se publica",
    privacyBody:
      "Antes de publicar el texto de un pedido, un filtro automático le quita correos, teléfonos, enlaces, direcciones de calle, números largos y frases como «me llamo…». Del lugar quita solo correos, teléfonos y enlaces: una dirección escrita ahí se publica. El filtro puede no encontrar todo. El nombre y el contacto de quien lo envía no se muestran.",
    send: "Enviar un pedido",
    closedTitle: "Por ahora no toma pedidos nuevos",
    closedBody: "Esta institución no tiene en este momento quien responda los pedidos, así que el formulario está cerrado. Los pedidos que ya recibió siguen publicados arriba.",
    humanTriageTitle: "Triaje humano",
    humanTriageBody:
      "Esta institución recibe el pedido ahora. Una persona lo revisa; no hay un agente automático. Al enviarlo vas a recibir un número de seguimiento.",
  },
  en: {
    portal: "Public portal",
    loading: "Loading the portal…",
    missingTitle: "We could not find this institution",
    missingBody: (slug: string) => `There is no public portal at “${slug}”. The institution may have changed its name or may no longer be active.`,
    failedTitle: "We could not load the portal",
    failedBody: "The institution could not be read. Try again in a moment.",
    retry: "Try again",
    find: "Find an institution",
    noDescription: "This institution has not published a description yet.",
    prefix: "Prefix of its requests",
    requestsTitle: "Public requests",
    requestsCount: (total: number, open: number) => (total === 1 ? `1 request, ${open === 1 ? "open" : "finished"}` : `${total} requests, ${open} open`),
    requestsLoading: "Loading the requests…",
    requestsEmpty: "This institution has no public requests yet.",
    requestsFailed: "We could not load the requests of this institution.",
    updated: "Updated",
    reference: "Reference",
    privacyTitle: "What is published",
    privacyBody:
      "Before the text of a request is published, an automatic filter removes emails, phone numbers, links, street addresses, long numbers and phrases like “my name is…”. From the place it removes only emails, phone numbers and links: an address written there is published. The filter may not find everything. The name and the contact of the person who sent it are not shown.",
    send: "Send a request",
    closedTitle: "Not taking new requests for now",
    closedBody: "This institution has nobody to answer requests right now, so the form is closed. The requests it already received are still listed above.",
    humanTriageTitle: "Human triage",
    humanTriageBody:
      "This institution takes the request now. A person reviews it; there is no automatic agent. When you send it you receive a tracking number.",
  },
} as const;

function formatDate(value: string, locale: Locale): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale === "es" ? "es-AR" : "en-US", { year: "numeric", month: "short", day: "numeric" });
}

/**
 * What the page draws for what has been read so far. `lookup` null: the institution is being read.
 * `requests` undefined: they are being read; null: they could not be read.
 */
export function InstitutionPortalView({
  locale,
  slug,
  lookup,
  requests,
  onRetry: retry,
  onRetryRequests: retryRequests,
  onRequestsChanged: requestsChanged,
}: {
  locale: Locale;
  slug: string;
  lookup: InstitutionLookup | null;
  requests: PublicRequestSummary[] | null | undefined;
  onRetry: () => void;
  onRetryRequests: () => void;
  /** A request was sent, or may have been: the list is to be read again. */
  onRequestsChanged: () => void;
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
        <PortalBreadcrumb locale={locale} />
        <section className="mx-auto flex max-w-xl flex-col items-center gap-4 py-10 text-center" role={missing ? undefined : "alert"}>
          <AlertCircle className="h-8 w-8 text-[var(--muted-strong)]" aria-hidden="true" />
          <h1 className="text-3xl font-normal text-[var(--ink)] font-serif">{missing ? t.missingTitle : t.failedTitle}</h1>
          <p className="text-base leading-relaxed text-[var(--muted-strong)]">{missing ? t.missingBody(slug) : t.failedBody}</p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {missing ? null : (
              <button type="button" className="hero-button-solid" onClick={retry}>
                {t.retry}
              </button>
            )}
            <a className={missing ? "hero-button-solid" : "ghost-button"} href={routePath(locale, "scrutiny")}>
              {t.find}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        </section>
      </div>
    );
  }

  const institution = lookup.institution;
  return (
    <div className="space-y-12">
      <PortalBreadcrumb locale={locale} current={institution.name} />
      <InstitutionHeader locale={locale} institution={institution} />

      <div className="grid gap-10 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="space-y-10">
          <section aria-labelledby="portal-requests" className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="portal-requests" className="text-2xl font-normal text-[var(--ink)] font-serif">
                {t.requestsTitle}
              </h2>
              <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-[var(--muted-strong)]">
                {requests && requests.length > 0 ? (
                  <span>{t.requestsCount(requests.length, requests.filter((request) => !isRequestFinished(request.publicStatus)).length)}</span>
                ) : null}
                {institution.acceptingRequests === false ? null : (
                  <a className="flex items-center gap-1 font-medium text-[var(--ink)] underline hover:text-[var(--accent)]" href="#portal-send">
                    <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.send}
                  </a>
                )}
              </p>
            </div>

          {requests === undefined ? (
            <p className="text-sm text-[var(--muted-strong)]" role="status">
              {t.requestsLoading}
            </p>
          ) : requests === null ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-strong)] bg-white/50 px-4 py-4" role="alert">
              <p className="text-sm text-[var(--ink)]">{t.requestsFailed}</p>
              <button type="button" className="ghost-button" onClick={retryRequests}>
                {t.retry}
              </button>
            </div>
          ) : requests.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--border-strong)] bg-white/30 px-4 py-8 text-center text-sm text-[var(--muted-strong)]">
              {t.requestsEmpty}
            </p>
          ) : (
            <ul className="space-y-3">
              {requests.map((request) => (
                <RequestRow key={request.publicId} locale={locale} slug={institution.slug} request={request} />
              ))}
            </ul>
          )}
          </section>

          {institution.acceptingRequests === false ? (
            <section id="portal-send" className="scroll-mt-24 rounded-xl border border-dashed border-[var(--border-strong)] bg-white/30 p-5">
              <h2 className="text-sm font-semibold text-[var(--ink)]">{t.closedTitle}</h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{t.closedBody}</p>
            </section>
          ) : (
            <div className="space-y-4">
              {institution.intakeMode === "human_triage" ? (
                <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-5">
                  <h2 className="text-sm font-semibold text-[var(--ink)]">{t.humanTriageTitle}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{t.humanTriageBody}</p>
                </section>
              ) : null}
              <RequestForm
                locale={locale}
                slug={institution.slug}
                institutionName={institution.name}
                intakeMode={institution.intakeMode ?? null}
                onChanged={requestsChanged}
              />
            </div>
          )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              {t.privacyTitle}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{t.privacyBody}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function PortalBreadcrumb({ locale, current }: { locale: Locale; current?: string }) {
  return (
    <nav aria-label={locale === "es" ? "Migas de pan" : "Breadcrumb"} className="flex flex-wrap items-center gap-2 text-sm">
      <a href={routePath(locale, "portal")} className="flex items-center gap-1 text-[var(--muted-strong)] transition-colors hover:text-[var(--ink)]">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        {copy[locale].portal}
      </a>
      {current ? (
        <span className="flex items-center gap-2">
          <ChevronRight className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
          <span className="font-medium text-[var(--ink)]" aria-current="page">
            {current}
          </span>
        </span>
      ) : null}
    </nav>
  );
}

function InstitutionHeader({ locale, institution }: { locale: Locale; institution: PublicInstitutionSummary }) {
  const t = copy[locale];
  const color = brandColor(institution.brandColor);
  const logo = logoPath(institution.logoUrl);
  return (
    <header className="flex flex-col gap-6 sm:flex-row sm:items-start">
      <div
        className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--panel)]"
        style={color ? { borderColor: color } : undefined}
      >
        {logo ? (
          // The logo is a file of the institution served by the API, of unknown size: a plain image.
          <img
            src={logo}
            alt=""
            width={INSTITUTION_LOGO_SIZE}
            height={INSTITUTION_LOGO_SIZE}
            decoding="async"
            fetchPriority="high"
            className="h-full w-full object-contain"
          />
        ) : (
          <Landmark className="h-7 w-7 text-[var(--muted-strong)]" style={color ? { color } : undefined} aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 space-y-4">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">{t.portal}</p>
        <h1 className="text-4xl font-normal leading-tight text-[var(--ink)] sm:text-5xl font-serif">{institution.name}</h1>
        <p className="max-w-2xl text-lg leading-relaxed text-[var(--muted-strong)] font-serif">{institution.description?.trim() || t.noDescription}</p>
        {institution.issuePrefix ? (
          <p className="text-sm text-[var(--muted-strong)]">
            {t.prefix}: <span className="font-mono text-[var(--ink)]">{institution.issuePrefix}</span>
          </p>
        ) : null}
      </div>
    </header>
  );
}

function RequestRow({ locale, slug, request }: { locale: Locale; slug: string; request: PublicRequestSummary }) {
  const t = copy[locale];
  const finished = isRequestFinished(request.publicStatus);
  const updated = formatDate(request.updatedAt, locale);
  const href = portalRequestPath(locale, slug, request.publicId);
  return (
    <li className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="min-w-0 text-lg font-medium text-[var(--ink)] font-serif">
          <a className="hover:text-[var(--accent)]" href={href}>
            {request.publicTitle}
          </a>
        </h3>
        <span
          className={`shrink-0 rounded-full border px-3 py-0.5 text-xs font-semibold ${
            finished ? "border-[var(--border-strong)] text-[var(--muted-strong)]" : "border-[var(--accent)] text-[var(--ink)]"
          }`}
        >
          {requestStatusLabel(locale, request.publicStatus)}
        </span>
      </div>
      {request.publicSummary ? <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{request.publicSummary}</p> : null}
      <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--muted-strong)]">
        <span>{requestCategoryLabel(locale, request.category)}</span>
        {request.locationLabel ? (
          <span className="flex items-center gap-1">
            <MapPin className="h-3 w-3" aria-hidden="true" />
            {request.locationLabel}
          </span>
        ) : null}
        {updated ? (
          <span>
            {t.updated} {updated}
          </span>
        ) : null}
        <span>
          {t.reference}:{" "}
          <a className="font-mono underline hover:text-[var(--ink)]" href={href}>
            {request.publicId}
          </a>
        </span>
      </p>
    </li>
  );
}
