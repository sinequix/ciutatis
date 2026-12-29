// What the Phase 1 admin shell draws. It holds no state: `AdminConsole` reads the APIs and hands it what was read.
import type { ReactNode } from "react";
import { AlertCircle, ExternalLink, FileJson, Landmark, ShieldCheck } from "lucide-react";

import {
  OPENAPI_HREF,
  STATUS_PAGE_HREF,
  adminViewMode,
  intakeModeLabel,
  isPendingHumanTriage,
  requestStatusLabel,
  type AdminViewer,
  type ApiHealthRead,
  type InstitutionStatus,
  type ListRead,
  type PublicInstitutionSummary,
  type PublicRequestSummary,
} from "../../../lib/admin-console";
import { brandColor } from "../../../lib/institution-portal";

export type AdminConsoleFilters = {
  institutionQuery: string;
  requestQuery: string;
  requestStatus: string;
};

export function AdminConsoleView({
  viewer,
  health,
  institutions,
  institutionStatuses,
  recentRequests,
  triageRequests,
  receivedRequests,
  filters,
  signInError,
  signInBusy,
  signOutError,
  startOnAuth,
  onRetrySession,
  onRetryData,
  onSignIn,
  onSignOut,
  onFilterChange,
  onInstitutionPage,
  onRequestPage,
}: {
  viewer: AdminViewer | null;
  health: ApiHealthRead | null;
  institutions: ListRead<PublicInstitutionSummary> | null;
  institutionStatuses: Record<string, InstitutionStatus>;
  recentRequests: ListRead<PublicRequestSummary> | null;
  triageRequests: ListRead<PublicRequestSummary> | null;
  receivedRequests: ListRead<PublicRequestSummary> | null;
  filters: AdminConsoleFilters;
  signInError: string | null;
  signInBusy: boolean;
  signOutError: string | null;
  startOnAuth: boolean;
  onRetrySession: () => void;
  onRetryData: () => void;
  onSignIn: (email: string, password: string) => void;
  onSignOut: () => void;
  onFilterChange: (next: Partial<AdminConsoleFilters>) => void;
  onInstitutionPage: (cursor: number) => void;
  onRequestPage: (cursor: number) => void;
}) {
  if (!viewer) {
    return (
      <Shell>
        <p className="text-sm text-[var(--muted-strong)]" role="status">
          Leyendo la sesión…
        </p>
      </Shell>
    );
  }

  if (viewer.kind === "unknown") {
    return (
      <Shell>
        <AccessCard
          title="No pudimos comprobar la sesión"
          body="La consola no sabe si hay una sesión abierta. No es lo mismo que haber salido."
          alert
        >
          <button type="button" className="hero-button-solid" onClick={onRetrySession}>
            Reintentar
          </button>
        </AccessCard>
      </Shell>
    );
  }

  if (viewer.kind === "anonymous") {
    return (
      <Shell>
        <AccessCard
          title="Acceso a la consola"
          body="Entrá con una cuenta de operador o ciudadana. Sin sesión esta pantalla no muestra el resumen. Las listas que se leen después son públicas."
        >
          <SignInForm busy={signInBusy} error={signInError} autoFocus={startOnAuth} onSignIn={onSignIn} />
          <p className="text-sm text-[var(--muted-strong)]">
            ¿Cuenta ciudadana? También podés entrar desde{" "}
            <a className="underline" href="/cuenta">
              /cuenta
            </a>
            .
          </p>
        </AccessCard>
      </Shell>
    );
  }

  const mode = adminViewMode(viewer);
  const pendingTotal =
    (triageRequests?.status === "ok" ? triageRequests.page.total : 0) +
    (receivedRequests?.status === "ok" ? receivedRequests.page.total : 0);

  return (
    <Shell>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Ciutatis</p>
          <h1 className="mt-1 font-serif text-3xl text-[var(--ink)]">Consola de administración</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--muted-strong)]">
            {mode === "triage"
              ? "Vista de lectura de instituciones y pedidos públicos. El triaje humano queda a cargo de un operador."
              : "Resumen operativo de instituciones, pedidos recientes y la cola de triaje humano."}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2 text-sm">
          <p className="text-[var(--ink)]">
            {viewer.name || viewer.email || viewer.userId}
            {viewer.isInstanceAdmin ? " · admin de instancia" : mode === "triage" ? " · lectura" : " · operador"}
          </p>
          <button type="button" className="hero-button" onClick={onSignOut}>
            Salir
          </button>
          {signOutError ? (
            <p className="text-sm text-[var(--ink)]" role="alert">
              {signOutError}
            </p>
          ) : null}
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Accesos y estado">
        <StatusCard
          label="API"
          value={health == null ? "Leyendo…" : health.status === "ok" ? `En servicio${health.version ? ` · ${health.version}` : ""}` : "No disponible"}
        />
        <a className="service-card gap-2" href={STATUS_PAGE_HREF} rel="noreferrer">
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Estado público</span>
          <span className="inline-flex items-center gap-2 text-sm text-[var(--ink)]">
            status.ciutatis.com <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </span>
        </a>
        <a className="service-card gap-2" href={OPENAPI_HREF}>
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">API pública</span>
          <span className="inline-flex items-center gap-2 text-sm text-[var(--ink)]">
            OpenAPI <FileJson className="h-4 w-4" aria-hidden="true" />
          </span>
        </a>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <StatusCard label="Instituciones" value={countLabel(institutions)} />
        <StatusCard label="Pedidos recientes" value={countLabel(recentRequests)} />
        <StatusCard
          label="Pendientes de triaje humano"
          value={
            triageRequests == null || receivedRequests == null
              ? "Leyendo…"
              : triageRequests.status === "failed" || receivedRequests.status === "failed"
                ? "No leído"
                : String(pendingTotal)
          }
        />
      </section>

      <InstitutionsPanel
        institutions={institutions}
        statuses={institutionStatuses}
        query={filters.institutionQuery}
        onQuery={(institutionQuery) => onFilterChange({ institutionQuery })}
        onPage={onInstitutionPage}
        onRetry={onRetryData}
      />

      <RequestsPanel
        title="Cola de triaje humano"
        empty="No hay pedidos recibidos ni en clasificación."
        lists={[receivedRequests, triageRequests]}
        onRetry={onRetryData}
      />

      <RequestsPanel
        title="Pedidos recientes"
        empty="No hay pedidos públicos con estos filtros."
        lists={[recentRequests]}
        query={filters.requestQuery}
        status={filters.requestStatus}
        onQuery={(requestQuery) => onFilterChange({ requestQuery })}
        onStatus={(requestStatus) => onFilterChange({ requestStatus })}
        onPage={onRequestPage}
        onRetry={onRetryData}
      />
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-6xl flex-col gap-8 px-6 py-10">
      {children}
    </main>
  );
}

function AccessCard({
  title,
  body,
  alert,
  children,
}: {
  title: string;
  body: string;
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-4 py-16" role={alert ? "alert" : undefined}>
      <ShieldCheck className="h-8 w-8 text-[var(--muted-strong)]" aria-hidden="true" />
      <h1 className="font-serif text-3xl text-[var(--ink)]">{title}</h1>
      <p className="text-sm leading-relaxed text-[var(--muted-strong)]">{body}</p>
      {children}
    </section>
  );
}

function SignInForm({
  busy,
  error,
  autoFocus,
  onSignIn,
}: {
  busy: boolean;
  error: string | null;
  autoFocus: boolean;
  onSignIn: (email: string, password: string) => void;
}) {
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        onSignIn(String(data.get("email") ?? ""), String(data.get("password") ?? ""));
      }}
    >
      <label className="block">
        <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Correo</span>
        <input
          className="w-full rounded-lg border border-[var(--border-strong)] bg-white/60 px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)]"
          type="email"
          name="email"
          autoComplete="username"
          required
          autoFocus={autoFocus}
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Contraseña</span>
        <input
          className="w-full rounded-lg border border-[var(--border-strong)] bg-white/60 px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--accent)]"
          type="password"
          name="password"
          autoComplete="current-password"
          required
        />
      </label>
      {error ? (
        <p className="flex items-start gap-2 text-sm text-[var(--ink)]" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          {error}
        </p>
      ) : null}
      <button type="submit" className="hero-button-solid" disabled={busy}>
        {busy ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}

function StatusCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="principle-card gap-1">
      <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{label}</span>
      <span className="text-lg text-[var(--ink)]">{value}</span>
    </div>
  );
}

function countLabel(list: ListRead<unknown> | null): string {
  if (list == null) return "Leyendo…";
  if (list.status === "failed") return "No leído";
  return String(list.page.total);
}

function InstitutionsPanel({
  institutions,
  statuses,
  query,
  onQuery,
  onPage,
  onRetry,
}: {
  institutions: ListRead<PublicInstitutionSummary> | null;
  statuses: Record<string, InstitutionStatus>;
  query: string;
  onQuery: (value: string) => void;
  onPage: (cursor: number) => void;
  onRetry: () => void;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-serif text-2xl text-[var(--ink)]">Instituciones</h2>
        <label className="block min-w-56">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Buscar</span>
          <input
            className="w-full rounded-lg border border-[var(--border-strong)] bg-white/60 px-3 py-2 text-sm"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Nombre o slug"
          />
        </label>
      </div>
      {institutions == null ? (
        <p className="text-sm text-[var(--muted-strong)]">Cargando instituciones…</p>
      ) : institutions.status === "failed" ? (
        <FailedRead message="No pudimos cargar las instituciones." onRetry={onRetry} />
      ) : institutions.page.items.length === 0 ? (
        <p className="text-sm text-[var(--muted-strong)]">No hay instituciones publicadas con este filtro.</p>
      ) : (
        <>
          <ul className="grid gap-3">
            {institutions.page.items.map((institution) => {
              const status = statuses[institution.slug];
              const color = brandColor(institution.brandColor);
              return (
                <li key={institution.id} className="service-card gap-2" style={color ? { borderColor: color } : undefined}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="inline-flex items-center gap-2 text-base text-[var(--ink)]">
                        <Landmark className="h-4 w-4" aria-hidden="true" />
                        {institution.name}
                      </p>
                      <p className="mt-1 text-sm text-[var(--muted-strong)]">{institution.description || "Sin descripción publicada."}</p>
                    </div>
                    <span className="text-xs uppercase tracking-[0.12em] text-[var(--muted)]">{institution.issuePrefix}</span>
                  </div>
                  <p className="text-sm text-[var(--ink)]">{intakeModeLabel(status?.intakeMode ?? null, status?.acceptingRequests ?? null)}</p>
                  <a className="text-sm underline" href={`/es/portal/${encodeURIComponent(institution.slug)}`}>
                    Portal público
                  </a>
                </li>
              );
            })}
          </ul>
          <Pager page={institutions.page} onPage={onPage} />
        </>
      )}
    </section>
  );
}

function RequestsPanel({
  title,
  empty,
  lists,
  query,
  status,
  onQuery,
  onStatus,
  onPage,
  onRetry,
}: {
  title: string;
  empty: string;
  lists: Array<ListRead<PublicRequestSummary> | null>;
  query?: string;
  status?: string;
  onQuery?: (value: string) => void;
  onStatus?: (value: string) => void;
  onPage?: (cursor: number) => void;
  onRetry: () => void;
}) {
  const loading = lists.some((list) => list == null);
  const failed = lists.some((list) => list?.status === "failed");
  const items = lists.flatMap((list) => (list?.status === "ok" ? list.page.items : []));
  const page = lists.length === 1 && lists[0]?.status === "ok" ? lists[0].page : null;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-serif text-2xl text-[var(--ink)]">{title}</h2>
        {onQuery || onStatus ? (
          <div className="flex flex-wrap gap-3">
            {onQuery ? (
              <label className="block min-w-56">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Buscar</span>
                <input
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-white/60 px-3 py-2 text-sm"
                  value={query ?? ""}
                  onChange={(event) => onQuery(event.target.value)}
                  placeholder="Título o texto"
                />
              </label>
            ) : null}
            {onStatus ? (
              <label className="block">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Estado</span>
                <select
                  className="rounded-lg border border-[var(--border-strong)] bg-white/60 px-3 py-2 text-sm"
                  value={status ?? ""}
                  onChange={(event) => onStatus(event.target.value)}
                >
                  <option value="">Todos</option>
                  <option value="received">Recibido</option>
                  <option value="triage">En clasificación</option>
                  <option value="routed">Derivado</option>
                  <option value="in_progress">En curso</option>
                  <option value="waiting_on_city">Esperando a la institución</option>
                  <option value="resolved">Resuelto</option>
                  <option value="closed">Cerrado</option>
                </select>
              </label>
            ) : null}
          </div>
        ) : null}
      </div>
      {loading ? (
        <p className="text-sm text-[var(--muted-strong)]">Cargando pedidos…</p>
      ) : failed ? (
        <FailedRead message="No pudimos cargar los pedidos." onRetry={onRetry} />
      ) : items.length === 0 ? (
        <p className="text-sm text-[var(--muted-strong)]">{empty}</p>
      ) : (
        <>
          <ul className="grid gap-3">
            {items.map((request) => (
              <li key={request.publicId} className="principle-card gap-1">
                <p className="text-base text-[var(--ink)]">{request.publicTitle}</p>
                <p className="text-sm text-[var(--muted-strong)]">{request.publicSummary}</p>
                <p className="text-sm text-[var(--ink)]">
                  {request.institutionName} · {requestStatusLabel(request.publicStatus)}
                  {isPendingHumanTriage(request.publicStatus) ? " · pendiente de triaje humano" : ""}
                </p>
                <a className="text-sm underline" href={`/es/portal/${encodeURIComponent(request.institutionSlug)}/r/${encodeURIComponent(request.publicId)}`}>
                  {request.publicId}
                </a>
              </li>
            ))}
          </ul>
          {page && onPage ? <Pager page={page} onPage={onPage} /> : null}
        </>
      )}
    </section>
  );
}

function FailedRead({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3" role="alert">
      <p className="text-sm text-[var(--ink)]">{message}</p>
      <button type="button" className="hero-button" onClick={onRetry}>
        Reintentar
      </button>
    </div>
  );
}

function Pager({
  page,
  onPage,
}: {
  page: { cursor: number; limit: number; total: number; nextCursor: number | null };
  onPage: (cursor: number) => void;
}) {
  const previous = Math.max(0, page.cursor - page.limit);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--muted-strong)]">
      <span>
        {page.total === 0 ? "0" : `${page.cursor + 1}–${Math.min(page.cursor + page.limit, page.total)}`} de {page.total}
      </span>
      <button type="button" className="hero-button" disabled={page.cursor === 0} onClick={() => onPage(previous)}>
        Anterior
      </button>
      <button type="button" className="hero-button" disabled={page.nextCursor == null} onClick={() => onPage(page.nextCursor ?? page.cursor)}>
        Siguiente
      </button>
    </div>
  );
}
