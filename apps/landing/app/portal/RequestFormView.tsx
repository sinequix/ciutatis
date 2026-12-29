// What the form to send a public request draws. It holds no state: `RequestForm` does.
import { portalRequestPath, type Locale } from "../../lib/routes";
import {
  REQUEST_CATEGORIES,
  REQUEST_LIMITS,
  requestCategoryLabel,
  type PublicIntakeMode,
  type RequestDraft,
  type RequestField,
  type RequestFieldError,
  type RequestMode,
  type SubmitOutcome,
} from "../../lib/institution-portal";
import { Message, SubmitButton, TextButton } from "../account/fields";

type Failure = Exclude<SubmitOutcome, { ok: true }>;

const copy = {
  es: {
    title: "Enviar un pedido",
    intro: (name: string) => `Contale a ${name} qué pasa. El pedido queda publicado en esta página.`,
    humanTriageIntro: (name: string) =>
      `Contale a ${name} qué pasa. Una persona de la institución lo revisa. El pedido queda publicado en esta página, con un número de seguimiento.`,
    fields: {
      title: { label: "Título", hint: "En pocas palabras, qué pasa." },
      description: { label: "Descripción", hint: "Qué pasa, dónde y desde cuándo." },
      category: { label: "Categoría", hint: "", placeholder: "Elegí una categoría" },
      locationLabel: { label: "Lugar (opcional)", hint: "Un barrio, una esquina o una referencia. Una dirección que escribas acá se publica." },
    },
    errors: {
      title: { tooShort: `Escribí al menos ${REQUEST_LIMITS.title.min} caracteres.`, tooLong: `Hasta ${REQUEST_LIMITS.title.max} caracteres.`, required: "Escribí un título." },
      description: {
        tooShort: `Escribí al menos ${REQUEST_LIMITS.description.min} caracteres.`,
        tooLong: `Hasta ${REQUEST_LIMITS.description.max} caracteres.`,
        required: "Escribí una descripción.",
      },
      category: { tooShort: "Elegí una categoría.", tooLong: "Elegí una categoría.", required: "Elegí una categoría." },
      locationLabel: {
        tooShort: `Hasta ${REQUEST_LIMITS.locationLabel.max} caracteres.`,
        tooLong: `Hasta ${REQUEST_LIMITS.locationLabel.max} caracteres.`,
        required: `Hasta ${REQUEST_LIMITS.locationLabel.max} caracteres.`,
      },
    },
    mode: {
      legend: "Quién lo envía",
      account: (who: string) => `Con mi cuenta (${who})`,
      accountHint: "Queda en tu cuenta y podés ver ahí en qué estado está.",
      anonymous: "Sin identificarme",
      anonymousHint: "No queda asociado a nadie y después no se le puede agregar información.",
      signedOut: "Lo enviás sin identificarte. Si iniciás sesión antes, el pedido queda en tu cuenta.",
      signIn: "Iniciar sesión",
    },
    notice:
      "La institución recibe el texto tal como lo escribís. En esta página se publica una copia: del título y la descripción, un filtro automático quita correos, teléfonos, enlaces y direcciones de calle; del lugar quita correos, teléfonos y enlaces, pero no una dirección. El filtro puede no encontrar todo: no escribas datos personales que no quieras ver publicados.",
    submit: "Enviar pedido",
    sending: "Enviando…",
    failures: {
      invalid: () => "La institución no aceptó el pedido como está escrito. Revisá los campos y probá de nuevo.",
      missing: () => "Esta institución ya no está disponible.",
      unavailable: () => "Esta institución no puede recibir pedidos en este momento.",
      signIn: () => "Tu sesión venció. Iniciá sesión de nuevo o envialo sin identificarte.",
      rateLimited: (minutes: number) =>
        `Se enviaron muchos pedidos desde esta conexión. Probá de nuevo en ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
      refused: () => "No se pudo enviar el pedido y no se creó nada. Probá de nuevo más tarde.",
      failed: () => "No pudimos confirmar el envío. Antes de enviarlo de nuevo, fijate si ya aparece en la lista de pedidos.",
    },
    sent: {
      title: "Pedido enviado",
      reference: "Referencia",
      listed: "Ya está en la lista de pedidos de esta institución.",
      track: "Ver el seguimiento",
      humanTriage: "Una persona de la institución lo va a revisar. Guardá este número de seguimiento.",
      inAccount: "También lo vas a ver en tu cuenta.",
      account: "Ir a mi cuenta",
      another: "Enviar otro pedido",
    },
  },
  en: {
    title: "Send a request",
    intro: (name: string) => `Tell ${name} what is happening. The request is published on this page.`,
    humanTriageIntro: (name: string) =>
      `Tell ${name} what is happening. A person of the institution reviews it. The request is published on this page, with a tracking number.`,
    fields: {
      title: { label: "Title", hint: "In a few words, what is happening." },
      description: { label: "Description", hint: "What is happening, where and since when." },
      category: { label: "Category", hint: "", placeholder: "Choose a category" },
      locationLabel: { label: "Place (optional)", hint: "A neighbourhood, a corner or a landmark. An address that you write here is published." },
    },
    errors: {
      title: { tooShort: `Write at least ${REQUEST_LIMITS.title.min} characters.`, tooLong: `Up to ${REQUEST_LIMITS.title.max} characters.`, required: "Write a title." },
      description: {
        tooShort: `Write at least ${REQUEST_LIMITS.description.min} characters.`,
        tooLong: `Up to ${REQUEST_LIMITS.description.max} characters.`,
        required: "Write a description.",
      },
      category: { tooShort: "Choose a category.", tooLong: "Choose a category.", required: "Choose a category." },
      locationLabel: {
        tooShort: `Up to ${REQUEST_LIMITS.locationLabel.max} characters.`,
        tooLong: `Up to ${REQUEST_LIMITS.locationLabel.max} characters.`,
        required: `Up to ${REQUEST_LIMITS.locationLabel.max} characters.`,
      },
    },
    mode: {
      legend: "Who sends it",
      account: (who: string) => `With my account (${who})`,
      accountHint: "It stays in your account, where you can see its status.",
      anonymous: "Without identifying myself",
      anonymousHint: "It is tied to nobody, and nothing can be added to it later.",
      signedOut: "You send it without identifying yourself. If you sign in first, the request stays in your account.",
      signIn: "Sign in",
    },
    notice:
      "The institution receives the text as you write it. This page publishes a copy: from the title and the description, an automatic filter removes emails, phone numbers, links and street addresses; from the place it removes emails, phone numbers and links, but not an address. The filter may not find everything: do not write personal data you do not want to see published.",
    submit: "Send request",
    sending: "Sending…",
    failures: {
      invalid: () => "The institution did not accept the request as written. Check the fields and try again.",
      missing: () => "This institution is no longer available.",
      unavailable: () => "This institution cannot take requests right now.",
      signIn: () => "Your session expired. Sign in again or send it without identifying yourself.",
      rateLimited: (minutes: number) => `Many requests were sent from this connection. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
      refused: () => "The request could not be sent, and nothing was created. Try again later.",
      failed: () => "We could not confirm that it was sent. Before sending it again, check whether it is already in the list of requests.",
    },
    sent: {
      title: "Request sent",
      reference: "Reference",
      listed: "It is now in the list of requests of this institution.",
      track: "See the tracking page",
      humanTriage: "A person of the institution will review it. Keep this tracking number.",
      inAccount: "You will also see it in your account.",
      account: "Go to my account",
      another: "Send another request",
    },
  },
} as const;

// scroll-mt: a field that gets the focus after a failed send is not left under the fixed header.
const inputClass =
  "w-full scroll-mt-32 rounded-lg border border-[var(--border-strong)] bg-white/60 px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)] aria-[invalid=true]:border-[var(--ink)]";

export interface RequestFormViewProps {
  locale: Locale;
  slug: string;
  institutionName: string;
  intakeMode?: PublicIntakeMode | null;
  draft: RequestDraft;
  /** Shown only for the fields listed: the form says nothing of a field before the person tries to send it. */
  errors: Partial<Record<RequestField, RequestFieldError>>;
  mode: RequestMode;
  /** The signed-in person as the form names them, or null when nobody is, or nobody could say. */
  account: string | null;
  accountHref: string;
  status: "idle" | "sending";
  failure: Failure | null;
  sent: { reference: string; mode: RequestMode } | null;
  onChange: (field: RequestField, value: string) => void;
  onMode: (mode: RequestMode) => void;
  onSubmit: () => void;
  onAnother: () => void;
}

export function RequestFormView(props: RequestFormViewProps) {
  const { locale, slug, draft, errors, mode, account, status, failure, sent } = props;
  const t = copy[locale];
  const busy = status === "sending";
  const humanTriage = props.intakeMode === "human_triage";

  if (sent) {
    return (
      <section id="portal-send" aria-labelledby="portal-send-heading" className="scroll-mt-24 space-y-4 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-6">
        <h2 id="portal-send-heading" className="text-2xl font-normal text-[var(--ink)] font-serif">
          {t.title}
        </h2>
        <Message tone="done">
          <strong className="font-semibold">{t.sent.title}.</strong> {t.sent.reference}: <span className="font-mono">{sent.reference}</span>. {t.sent.listed}
          {humanTriage ? ` ${t.sent.humanTriage}` : ""}
          {sent.mode === "account" ? ` ${t.sent.inAccount}` : ""}
        </Message>
        <div className="flex flex-wrap items-center gap-4">
          <a className="text-sm font-medium text-[var(--ink)] underline hover:text-[var(--accent)]" href={portalRequestPath(locale, slug, sent.reference)}>
            {t.sent.track}
          </a>
          <TextButton onClick={props.onAnother}>{t.sent.another}</TextButton>
          {sent.mode === "account" ? (
            <a className="text-sm font-medium text-[var(--ink)] underline hover:text-[var(--accent)]" href={props.accountHref}>
              {t.sent.account}
            </a>
          ) : null}
        </div>
      </section>
    );
  }

  const describedBy = (field: RequestField) =>
    [t.fields[field].hint ? `portal-send-${field}-hint` : null, errors[field] ? `portal-send-${field}-error` : null].filter(Boolean).join(" ") || undefined;

  const label = (field: RequestField) => (
    <label htmlFor={`portal-send-${field}`} className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted-strong)]">
      {t.fields[field].label}
    </label>
  );
  const notes = (field: RequestField) => (
    <>
      {t.fields[field].hint ? (
        <p id={`portal-send-${field}-hint`} className="mt-1 text-xs text-[var(--muted-strong)]">
          {t.fields[field].hint}
        </p>
      ) : null}
      {errors[field] ? (
        <p id={`portal-send-${field}-error`} className="mt-1 text-xs font-semibold text-[var(--ink)]">
          {t.errors[field][errors[field]!]}
        </p>
      ) : null}
    </>
  );

  return (
    <section id="portal-send" aria-labelledby="portal-send-heading" className="scroll-mt-24 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-6">
      <h2 id="portal-send-heading" className="text-2xl font-normal text-[var(--ink)] font-serif">
        {t.title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">
        {humanTriage ? t.humanTriageIntro(props.institutionName) : t.intro(props.institutionName)}
      </p>
      {/* Before the fields: the link leaves the page, and what was typed would go with it. */}
      {account ? null : (
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">
          {t.mode.signedOut}{" "}
          <a className="font-medium text-[var(--ink)] underline hover:text-[var(--accent)]" href={props.accountHref}>
            {t.mode.signIn}
          </a>
        </p>
      )}

      <form
        className="mt-6 space-y-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) props.onSubmit();
        }}
      >
        <div>
          {label("title")}
          <input
            id="portal-send-title"
            name="title"
            type="text"
            className={inputClass}
            value={draft.title}
            maxLength={REQUEST_LIMITS.title.max}
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={describedBy("title")}
            onChange={(event) => props.onChange("title", event.target.value)}
          />
          {notes("title")}
        </div>

        <div>
          {label("description")}
          <textarea
            id="portal-send-description"
            name="description"
            rows={6}
            className={inputClass}
            value={draft.description}
            maxLength={REQUEST_LIMITS.description.max}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={describedBy("description")}
            onChange={(event) => props.onChange("description", event.target.value)}
          />
          {notes("description")}
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            {label("category")}
            <select
              id="portal-send-category"
              name="category"
              className={inputClass}
              value={draft.category}
              aria-invalid={errors.category ? true : undefined}
              aria-describedby={describedBy("category")}
              onChange={(event) => props.onChange("category", event.target.value)}
            >
              <option value="">{t.fields.category.placeholder}</option>
              {REQUEST_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {requestCategoryLabel(locale, category)}
                </option>
              ))}
            </select>
            {notes("category")}
          </div>
          <div>
            {label("locationLabel")}
            <input
              id="portal-send-locationLabel"
              name="locationLabel"
              type="text"
              className={inputClass}
              value={draft.locationLabel}
              maxLength={REQUEST_LIMITS.locationLabel.max}
              aria-invalid={errors.locationLabel ? true : undefined}
              aria-describedby={describedBy("locationLabel")}
              onChange={(event) => props.onChange("locationLabel", event.target.value)}
            />
            {notes("locationLabel")}
          </div>
        </div>

        {account ? (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted-strong)]">{t.mode.legend}</legend>
            {(["account", "anonymous"] as const).map((option) => (
              <label key={option} className="flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--border)] px-3 py-2">
                <input
                  type="radio"
                  name="submissionMode"
                  value={option}
                  className="mt-1 accent-[var(--ink)]"
                  checked={mode === option}
                  onChange={() => props.onMode(option)}
                />
                <span>
                  <span className="block text-sm font-medium text-[var(--ink)]">{option === "account" ? t.mode.account(account) : t.mode.anonymous}</span>
                  <span className="block text-xs text-[var(--muted-strong)]">{option === "account" ? t.mode.accountHint : t.mode.anonymousHint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}

        <p className="rounded-lg border border-[var(--border-strong)] bg-[var(--panel-strong)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)]">{t.notice}</p>

        {failure ? <Message tone="error">{t.failures[failure.reason](failure.waitMinutes)}</Message> : null}

        <SubmitButton busy={busy} working={t.sending}>
          {t.submit}
        </SubmitButton>
      </form>
    </section>
  );
}
