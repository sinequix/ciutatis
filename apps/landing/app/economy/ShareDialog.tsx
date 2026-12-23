import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { MAX_DISPLAY_NAME, MAX_ORGANIZATION, MAX_ROLE, MAX_SHARE_NOTE, MAX_SHARE_TITLE, SHARE_EXPIRY_DAYS, SOURCES, cleanLine, planShare, type LeftOut, type WrittenText } from "@ciutatis/economy";
import { fetchAccountConfig, type AccountConfig } from "../../lib/account";
import { sharePath, type Locale } from "../../lib/routes";
import { VerifyEmailNotice } from "../account/AccountLinks";
import { titleFor } from "./Card";
import { CopyButton, shareUrl } from "./MyShares";
import type { PanelContext } from "./lib";
import { shareFieldsFor, type OpenSaved, type ShareFields } from "./saved";
import { publishPanel, readProfile, writeProfile, type PublicProfile, type ShareFailed, type ShareField, type ShareSummary } from "./share-api";
import { SHARE_COPY, textsToShow, whyLeftOut } from "./share-copy";
import { FOCUS_RING } from "./shell";
import type { SavedPanels } from "./useSavedPanels";

const FIELD = "w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-base text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] aria-invalid:border-[var(--accent)] sm:text-sm";
const LABEL = "block text-xs font-semibold text-[var(--ink)]";
const BOX = "rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)]";
const GHOST = "ghost-button !px-4 !py-2";
const SOLID = "hero-button-solid !px-4 !py-2 aria-disabled:opacity-60";

const MAX_HANDLE = 30;
const sourceName = (id: string) => SOURCES.find((source) => source.id === id)?.name;

const asTyped = (profile: PublicProfile | null): ShareFields["author"] => ({
  displayName: profile?.displayName ?? "",
  handle: profile?.handle ?? "",
  role: profile?.role ?? "",
  organization: profile?.organization ?? "",
});

/** What a person publishes is what they see here: the title, who signs, and what stays out and why. */
export function ShareDialog({
  saved,
  person,
  panel,
  locale,
  today,
  context,
}: {
  saved: SavedPanels;
  /** Who publishes: the person whose panel this is. */
  person: string;
  panel: OpenSaved;
  locale: Locale;
  /** The date of the data, in words. */
  today: string;
  context: Pick<PanelContext, "t" | "index">;
}) {
  const t = SHARE_COPY[locale];
  const [me, setMe] = useState<{ profile: PublicProfile | null; emailVerified: boolean } | null>(null);
  const [failed, setFailed] = useState<ShareFailed | null>(null);
  const [asked, setAsked] = useState(false);
  const [published, setPublished] = useState<ShareSummary | null>(null);

  const otherPerson = useRef(saved.otherPerson);
  useEffect(() => {
    otherPerson.current = saved.otherPerson;
  });

  const read = useCallback(async () => {
    setFailed(null);
    const answer = await readProfile(person);
    if (answer.ok) setMe(answer.data);
    else setFailed(answer);
    if (!answer.ok && answer.failure === "other-person") otherPerson.current();
    return answer;
  }, [person]);
  useEffect(() => void read(), [read]);

  if (published) return <Published share={published} locale={locale} onClose={saved.close} />;
  if (failed && !me) {
    return (
      <div className="space-y-4 text-sm">
        <p role="alert" className={BOX}>
          {t.failures[failed.failure]}
        </p>
        <footer className="flex flex-wrap justify-end gap-2">
          <button type="button" className={GHOST} onClick={saved.close}>
            {t.close}
          </button>
          {failed.failure === "signed-out" ? (
            <button type="button" className={SOLID} onClick={() => saved.signIn({ kind: "share" })}>
              {saved.t.signIn}
            </button>
          ) : (
            <button type="button" className={SOLID} onClick={() => void read()}>
              {t.retry}
            </button>
          )}
        </footer>
      </div>
    );
  }
  if (!me) {
    return (
      <p role="status" className="text-sm text-[var(--muted-strong)]">
        {t.loading}
      </p>
    );
  }
  if (!me.emailVerified) {
    return (
      <Unverified
        locale={locale}
        still={asked}
        failed={failed}
        onCheck={async () => {
          setAsked(false);
          // Without an answer nobody knows, and then what is said is that.
          setAsked((await read()).ok);
        }}
        onSignIn={() => saved.signIn({ kind: "share" })}
        signIn={saved.t.signIn}
        onClose={saved.close}
      />
    );
  }
  return (
    <ShareForm
      saved={saved}
      person={person}
      panel={panel}
      locale={locale}
      today={today}
      context={context}
      profile={me.profile}
      onProfile={(profile) => setMe({ ...me, profile })}
      onUnverified={() => setMe({ ...me, emailVerified: false })}
      onPublished={setPublished}
    />
  );
}

/** The account routes send the link. When the site cannot send email, the notice says so. */
function Unverified({
  locale,
  still,
  failed,
  onCheck,
  onSignIn,
  signIn,
  onClose,
}: {
  locale: Locale;
  still: boolean;
  failed: ShareFailed | null;
  onCheck: () => Promise<void>;
  onSignIn: () => void;
  signIn: string;
  onClose: () => void;
}) {
  const t = SHARE_COPY[locale];
  const [config, setConfig] = useState<AccountConfig | null>(null);
  useEffect(() => {
    let active = true;
    void fetchAccountConfig().then((settings) => {
      if (active) setConfig(settings);
    });
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className="space-y-4 text-sm">
      <p className="leading-relaxed">{t.unverified}</p>
      {config ? <VerifyEmailNotice locale={locale} emailAvailable={config.emailAvailable} signUpOutcome={null} onVerified={() => void onCheck()} /> : <p className="text-[var(--muted-strong)]">{t.loading}</p>}
      <p role="status" className="text-xs empty:hidden">
        {still ? t.stillUnverified : ""}
      </p>
      {failed ? (
        <p role="alert" className={BOX}>
          {t.failures[failed.failure]}
        </p>
      ) : null}
      <footer className="flex flex-wrap justify-end gap-2">
        <button type="button" className={GHOST} onClick={onClose}>
          {t.close}
        </button>
        {failed?.failure === "signed-out" ? (
          <button type="button" className={GHOST} onClick={onSignIn}>
            {signIn}
          </button>
        ) : null}
        <button type="button" className={SOLID} onClick={() => void onCheck()}>
          {t.verified}
        </button>
      </footer>
    </div>
  );
}

function ShareForm({
  saved,
  person,
  panel,
  locale,
  today,
  context,
  profile,
  onProfile,
  onUnverified,
  onPublished,
}: {
  saved: SavedPanels;
  person: string;
  panel: OpenSaved;
  locale: Locale;
  today: string;
  context: Pick<PanelContext, "t" | "index">;
  profile: PublicProfile | null;
  onProfile: (profile: PublicProfile) => void;
  onUnverified: () => void;
  onPublished: (share: ShareSummary) => void;
}) {
  const t = SHARE_COPY[locale];
  const ids = useId();
  const form = useRef<HTMLFormElement>(null);
  const [fields, setFields] = useState<ShareFields>(() => shareFieldsFor(saved.shareFields, panel, asTyped(profile)));
  const [signing, setSigning] = useState(profile == null || saved.shareFields != null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<{ text: string; field?: ShareField; texts?: WrittenText[] } | null>(null);
  /** What the server says that stays out, when it is not what the page had worked out. */
  const [corrected, setCorrected] = useState<LeftOut[] | null>(null);

  const plan = useMemo(() => planShare(panel.saved, (id) => context.index.get(id)?.sourceId), [panel.saved, context.index]);
  const leftOut = corrected ?? plan.leftOut;
  const whole = new Set(leftOut.filter((item) => !item.rows).map((item) => item.id));
  const nothing = panel.saved.widgets.every((widget) => whole.has(widget.id));

  // The box a refusal is about takes the focus, once it is drawn.
  useEffect(() => {
    if (problem?.field) form.current?.querySelector<HTMLElement>(`[name="${problem.field}"]`)?.focus();
  }, [problem]);

  const write = (change: Partial<ShareFields>) => setFields((now) => ({ ...now, ...change }));
  const sign = (change: Partial<ShareFields["author"]>) => setFields((now) => ({ ...now, author: { ...now.author, ...change } }));

  function refused(answer: ShareFailed, publishing: boolean) {
    const { failure, field } = answer;
    if (failure === "signed-out") return saved.shareSignedOut(fields);
    if (failure === "other-person") saved.otherPerson();
    if (failure === "email-unverified") return onUnverified();
    if (failure === "conflict" && answer.updatedAt) return saved.shareConflict(panel.id, answer.updatedAt);
    if ((failure === "left-out" || failure === "nothing-to-share") && answer.leftOut) {
      setCorrected(answer.leftOut);
      return setProblem({ text: failure === "left-out" ? t.changed : t.failures[failure] });
    }
    if (failure === "profile" || field === "displayName" || field === "handle" || field === "role" || field === "organization") setSigning(true);
    // Nobody knows if a request without an answer was done.
    const lost = publishing && (failure === "timeout" || failure === "offline");
    const named = failure === "reserved-name";
    const inPanel = named ? t.nameInPanel : t.addressInPanel;
    // The name of a person cannot have it at all. A title and a note can speak of it.
    const inText = named && (field === "title" || field === "note") ? t.nameInText : t.failures[failure];
    setProblem({ text: lost ? t.maybeDone : field === "panel" ? inPanel : inText, field: failure === "profile" ? "displayName" : field, texts: answer.texts });
  }

  /** The title of the widget a text is in, or null when the text is that title. */
  function widgetOf({ id, text }: WrittenText): string | null {
    const widget = panel.saved.widgets.find((candidate) => candidate.id === id);
    const title = widget ? cleanLine(titleFor(widget, context)) : null;
    return title === text ? null : title;
  }
  const listed = textsToShow(problem?.texts ?? []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (working || nothing) return;
    setProblem(null);
    const title = fields.title.trim();
    if (!title) return setProblem({ text: t.failures.title, field: "title" });
    const { author } = fields;
    if (signing && !author.displayName.trim()) return setProblem({ text: t.failures.profile, field: "displayName" });
    setWorking(true);
    if (signing) {
      const signed = await writeProfile(
        person,
        { displayName: author.displayName.trim(), handle: author.handle.trim() || null, role: author.role.trim() || null, organization: author.organization.trim() || null },
        locale,
      );
      if (!signed.ok) {
        setWorking(false);
        return refused(signed, false);
      }
      onProfile(signed.data);
      sign(asTyped(signed.data));
      setSigning(false);
    }
    const answer = await publishPanel(person, panel.id, { title, note: fields.note.trim(), locale, expiresInDays: fields.days || null, updatedAt: panel.updatedAt, accepts: leftOut.map((item) => item.id) });
    setWorking(false);
    if (answer.ok) onPublished(answer.data);
    else refused(answer, true);
  }

  const invalid = (field: ShareField) => (problem?.field === field ? { "aria-invalid": true, "aria-describedby": `${ids}-problem` } : {});
  const box = (name: "displayName" | "role" | "organization", label: string, max: number) => (
    <div>
      <label htmlFor={`${ids}-${name}`} className={LABEL}>
        {label}
      </label>
      <input id={`${ids}-${name}`} name={name} value={fields.author[name]} maxLength={max} autoComplete="off" onChange={(event) => sign({ [name]: event.target.value })} className={`${FIELD} mt-1 h-10`} {...invalid(name)} />
    </div>
  );

  return (
    <form ref={form} noValidate className="space-y-5 text-sm" aria-busy={working} onSubmit={(event) => void submit(event)}>
      <p className="leading-relaxed">{t.photo(today)}</p>

      <div>
        <label htmlFor={`${ids}-title`} className={LABEL}>
          {t.titleLabel}
        </label>
        <input id={`${ids}-title`} name="title" autoFocus value={fields.title} maxLength={MAX_SHARE_TITLE} onChange={(event) => write({ title: event.target.value })} className={`${FIELD} mt-1 h-10`} {...invalid("title")} />
      </div>
      <div>
        <label htmlFor={`${ids}-note`} className={LABEL}>
          {t.noteLabel}
        </label>
        <textarea id={`${ids}-note`} name="note" value={fields.note} maxLength={MAX_SHARE_NOTE} rows={3} onChange={(event) => write({ note: event.target.value })} className={`${FIELD} mt-1 py-2`} {...invalid("note")} />
        <p className="mt-1 text-xs tabular-nums text-[var(--muted-strong)]">
          {t.count(fields.note.length, MAX_SHARE_NOTE)}
          {panel.note ? `. ${t.privateNote}` : ""}
        </p>
      </div>

      <fieldset className="space-y-3 rounded-md border border-[var(--border-strong)] px-3 pb-3 pt-1">
        <legend className="px-1 text-xs font-semibold">{t.author}</legend>
        {signing ? (
          <>
            <p className="text-xs leading-relaxed text-[var(--muted-strong)]">{profile ? t.authorEverywhere : t.authorFirst}</p>
            {box("displayName", t.displayName, MAX_DISPLAY_NAME)}
            <div className="grid gap-3 sm:grid-cols-2">
              {box("role", t.role, MAX_ROLE)}
              {box("organization", t.organization, MAX_ORGANIZATION)}
            </div>
            <div>
              <label htmlFor={`${ids}-handle`} className={LABEL}>
                {t.handle}
              </label>
              <input id={`${ids}-handle`} name="handle" value={fields.author.handle} maxLength={MAX_HANDLE + 1} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => sign({ handle: event.target.value })} className={`${FIELD} mt-1 h-10`} {...invalid("handle")} />
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted-strong)]">{t.handleHint}</p>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 basis-40 leading-relaxed [overflow-wrap:anywhere]">
              <span className="sr-only">{t.signsAs}: </span>
              <span className="font-semibold">{fields.author.displayName}</span>
              {[fields.author.role, fields.author.organization].filter(Boolean).map((text) => ` · ${text}`)}
            </p>
            <button type="button" className={`rounded text-xs font-medium underline ${FOCUS_RING}`} onClick={() => setSigning(true)}>
              {t.changeAuthor}
            </button>
          </div>
        )}
      </fieldset>

      <div>
        <label htmlFor={`${ids}-expiry`} className={LABEL}>
          {t.expiry}
        </label>
        <select id={`${ids}-expiry`} value={fields.days} onChange={(event) => write({ days: Number(event.target.value) })} className={`${FIELD} mt-1 h-10`}>
          <option value={0}>{t.noExpiry}</option>
          {SHARE_EXPIRY_DAYS.map((days) => (
            <option key={days} value={days}>
              {t.days(days)}
            </option>
          ))}
        </select>
      </div>

      {leftOut.length > 0 || nothing ? (
        <div className={BOX}>
          <p className="font-semibold">{nothing ? t.nothing : t.leftOut(leftOut.length)}</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {leftOut.map((item) => {
              const widget = panel.saved.widgets.find((candidate) => candidate.id === item.id);
              return (
                <li key={item.id} className="[overflow-wrap:anywhere]">
                  <span className="font-medium">{widget ? titleFor(widget, context) : context.t.kinds[item.kind]}.</span> {whyLeftOut(item, t, sourceName)}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <p className="text-xs leading-relaxed text-[var(--muted-strong)]">{t.forever}</p>
      {problem ? (
        <div id={`${ids}-problem`} role="alert" className={BOX}>
          <p>{problem.text}</p>
          {problem.texts?.length ? (
            <ul className="mt-1.5 list-disc space-y-1 pl-4">
              {listed.shown.map((item) => (
                <li key={`${item.id} ${item.text}`} className="[overflow-wrap:anywhere]">
                  {t.textIn(item.text, widgetOf(item))}
                </li>
              ))}
              {listed.more > 0 ? <li className="list-none">{t.moreTexts(listed.more)}</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}
      <footer className="flex flex-wrap justify-end gap-2">
        <button type="button" className={GHOST} onClick={saved.close}>
          {t.cancel}
        </button>
        <button type="submit" className={SOLID} aria-disabled={working || nothing}>
          {working ? t.publishing : t.publish}
        </button>
      </footer>
    </form>
  );
}

function Published({ share, locale, onClose }: { share: ShareSummary; locale: Locale; onClose: () => void }) {
  const t = SHARE_COPY[locale];
  const url = shareUrl(share);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  // The button that was pressed is gone: the focus goes to what says it was done.
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="space-y-4 text-sm">
      <h3 ref={heading} tabIndex={-1} className="font-serif text-lg focus:outline-none">
        {t.done}
      </h3>
      <p className="leading-relaxed">{t.doneText}</p>
      <div>
        <label htmlFor={id} className={LABEL}>
          {t.link}
        </label>
        <input id={id} readOnly value={url} onFocus={(event) => event.target.select()} className={`${FIELD} mt-1 h-10`} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton url={url} t={t} solid />
        <a href={sharePath(share.locale, share.id)} target="_blank" rel="noreferrer" className={`inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 text-xs font-medium hover:bg-[var(--panel-strong)] ${FOCUS_RING}`}>
          {t.see}
          <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
        </a>
      </div>
      <p className="text-xs leading-relaxed text-[var(--muted-strong)]">
        {t.whereToRetire} {t.forever}
      </p>
      <footer className="flex justify-end">
        <button type="button" className={GHOST} onClick={onClose}>
          {t.close}
        </button>
      </footer>
    </div>
  );
}

/** The step before, for a panel that is not in the account as it is on screen. */
export function ShareFirst({ saved, locale, children }: { saved: SavedPanels; locale: Locale; children?: ReactNode }) {
  const t = SHARE_COPY[locale];
  return (
    <div className="space-y-4 text-sm" aria-busy={saved.working}>
      <p className="leading-relaxed">{saved.panel ? t.firstChanges : t.first}</p>
      {children}
      <footer className="flex flex-wrap justify-end gap-2">
        <button type="button" className={GHOST} onClick={saved.close}>
          {t.cancel}
        </button>
        <button type="button" className={SOLID} onClick={saved.saveFirst} aria-disabled={saved.working}>
          {saved.working ? t.saving : t.saveFirst}
        </button>
      </footer>
    </div>
  );
}
