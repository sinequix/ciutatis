import { useEffect, useId, useState, type ReactNode } from "react";
import { ArrowRight, CopyPlus, FolderOpen, Save, Share2, X } from "lucide-react";
import { MAX_PANEL_NOTE, MAX_PANEL_TITLE, MAX_SAVED_PANELS, endsAtLatest } from "@ciutatis/economy";
import { fetchAccountConfig, type AccountConfig } from "../../lib/account";
import { routePath, type Locale } from "../../lib/routes";
import { AccountAuth } from "../account/AccountAuth";
import { Dialog } from "./Dialog";
import { MyPanels } from "./MyPanels";
import { MyShares } from "./MyShares";
import { ShareDialog, ShareFirst } from "./ShareDialog";
import { COPY, dayNumber, formatDay, type PanelContext } from "./lib";
import { savedDate } from "./saved-copy";
import { SHARE_COPY } from "./share-copy";
import { FOCUS_RING } from "./shell";
import type { SaveFields, SavedPanels } from "./useSavedPanels";
import { viewSearch } from "./views";

const TOOL = `inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] disabled:opacity-40 aria-disabled:opacity-60 ${FOCUS_RING}`;
const SOLID = `${TOOL} !border-[var(--ink)] !bg-[var(--ink)] !text-[var(--panel)] hover:!bg-[var(--muted-strong)]`;
const ADMIN = process.env.NEXT_PUBLIC_ADMIN_SHELL_URL ?? "https://admin.ciutatis.com";

// ── Toolbar ────────────────────────────────────────────────────────────────

export function SaveTools({ saved, locale }: { saved: SavedPanels; locale: Locale }) {
  const { t, panel, unsaved, working } = saved;
  return (
    <>
      {/* It keeps the focus while it saves and when there is nothing left to save, so it is not `disabled`. */}
      <button type="button" className={!panel || unsaved ? SOLID : TOOL} onClick={() => void saved.save()} aria-disabled={working || (panel != null && !unsaved)}>
        <Save className="h-3.5 w-3.5" />
        {working ? t.saving : t.save}
      </button>
      {panel ? (
        <button type="button" className={TOOL} onClick={saved.saveAs} aria-label={t.saveAs} title={t.saveAs}>
          <CopyPlus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t.saveAs}</span>
        </button>
      ) : null}
      <button type="button" className={TOOL} onClick={() => void saved.share()} aria-haspopup="dialog" aria-disabled={working}>
        <Share2 className="h-3.5 w-3.5" />
        {SHARE_COPY[locale].share}
      </button>
      {saved.signedIn ? (
        <button type="button" className={TOOL} onClick={saved.showPanels} aria-haspopup="dialog">
          <FolderOpen className="h-3.5 w-3.5" />
          {t.myPanels}
        </button>
      ) : null}
    </>
  );
}

/** Where the panel on screen lives, beside the date of the data. */
export function SavedMark({ saved }: { saved: SavedPanels }) {
  const { t, panel, unsaved, draftWork } = saved;
  if (!panel && !draftWork) return null;
  return (
    <>
      {" · "}
      <span className={panel && unsaved ? "font-semibold text-[var(--ink)]" : undefined}>{panel ? (unsaved ? t.unsaved : t.inAccount) : t.draftHere}</span>
    </>
  );
}

// ── Notices over the grid ──────────────────────────────────────────────────

function Strip({ role = "status", text, onClose, closeLabel, children }: { role?: "status" | "alert"; text: ReactNode; onClose?: () => void; closeLabel?: string; children?: ReactNode }) {
  return (
    <div role={role} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs text-[var(--ink)]">
      <div className="min-w-0 flex-1 basis-64 leading-relaxed [overflow-wrap:anywhere]">{text}</div>
      {children}
      {onClose ? (
        <button type="button" onClick={onClose} aria-label={closeLabel} title={closeLabel} className={`grid h-8 w-8 place-items-center rounded text-[var(--muted-strong)] hover:bg-[var(--border)] hover:text-[var(--ink)] ${FOCUS_RING}`}>
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

/** Titles can be 120 characters long: a button shows the start of one. */
const short = (title: string) => (title.length > 32 ? `${title.slice(0, 31).trimEnd()}…` : title);

export function SavedStrips({ saved, onBack, onClose }: { saved: SavedPanels; onBack: (id: string) => void; /** Closes the notice of a panel that did not open. */ onClose: () => void }) {
  const { t, panel, unsaved, draftWork, left, notOpened } = saved;
  const signIn = notOpened?.why === "signed-out" || notOpened?.why === "left-behind";
  return (
    <>
      {saved.notStored ? <Strip role="alert" text={t.storageFailed} /> : null}
      {saved.lookingFor ? <Strip text={t.lookingFor} /> : null}

      {notOpened ? (
        <Strip
          role="alert"
          text={notOpened.why === "signed-out" ? t.openSignedOut : notOpened.why === "left-behind" ? t.leftBehind : t.openFailed(t.failures[notOpened.why], notOpened.why === "unreadable" ? notOpened.title : "")}
          onClose={onClose}
          closeLabel={t.close}
        >
          {signIn ? (
            <button type="button" className={SOLID} onClick={() => saved.signIn({ kind: "open", id: notOpened.id })}>
              {t.signIn}
            </button>
          ) : notOpened.why === "not-found" ? null : notOpened.why === "unreadable" ? (
            // Trying again gives the same. From the list it can be deleted.
            <button type="button" className={SOLID} onClick={saved.showPanels}>
              {t.myPanels}
            </button>
          ) : (
            <button type="button" className={SOLID} onClick={saved.retry}>
              {t.retry}
            </button>
          )}
        </Strip>
      ) : null}

      {saved.question ? (
        <Strip
          text={
            <>
              <p className="font-semibold">{t.question}</p>
              <p>{t.questionDetail(draftWork?.state.widgets.length ?? 0)}</p>
            </>
          }
        >
          <button type="button" className={SOLID} onClick={saved.saveDraft}>
            {t.questionYes}
          </button>
          <button type="button" className={TOOL} onClick={saved.keepDraft}>
            {t.questionNo}
          </button>
          <button type="button" className={TOOL} onClick={saved.discardDraft}>
            {t.questionDiscard}
          </button>
        </Strip>
      ) : null}

      {panel?.newer && unsaved ? (
        <Strip text={t.newerStrip}>
          <button type="button" className={TOOL} onClick={saved.showConflict}>
            {t.newerOptions}
          </button>
        </Strip>
      ) : null}

      {left ? (
        <Strip text={left.unsaved ? t.leftUnsaved(left.title) : t.left(left.title)}>
          <button type="button" className={TOOL} onClick={() => onBack(left.id)} title={t.backTo(left.title)}>
            {t.backTo(short(left.title))}
          </button>
        </Strip>
      ) : null}

      {panel ? (
        <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-relaxed text-[var(--muted-strong)]">
          <span>{t.savedStrip}</span>
          {draftWork && !saved.question ? (
            <button type="button" onClick={saved.toDraft} className={`rounded font-medium text-[var(--ink)] underline ${FOCUS_RING}`}>
              {t.toDraft}
            </button>
          ) : null}
        </p>
      ) : null}
    </>
  );
}

/** "Guardado", and what went wrong. The two containers are always there, so a screen reader hears what is written in them. */
export function SavedNotice({ saved }: { saved: SavedPanels }) {
  const { t, notice } = saved;
  const box = notice ? (
    <div className="pointer-events-auto flex max-w-md flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)] shadow-lg">
      <p className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">{notice.text}</p>
      {notice.action ? (
        <button
          type="button"
          className={TOOL}
          onClick={() => {
            notice.action?.run();
            saved.closeNotice();
          }}
        >
          {notice.action.label}
        </button>
      ) : null}
      <button type="button" onClick={saved.closeNotice} aria-label={t.close} className={`grid h-8 w-8 place-items-center rounded text-[var(--muted-strong)] hover:bg-[var(--border)] hover:text-[var(--ink)] ${FOCUS_RING}`}>
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  ) : null;
  // Beside the site's floating button, which is at the bottom right, and over an expanded card.
  return (
    <div className="pointer-events-none fixed bottom-4 left-4 right-20 z-50 sm:right-auto">
      <div role="status">{notice?.tone === "done" ? box : null}</div>
      <div role="alert">{notice?.tone === "error" ? box : null}</div>
    </div>
  );
}

// ── Dialogs ────────────────────────────────────────────────────────────────

const FIELD = "w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-base text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] sm:text-sm";
const LABEL = "block text-xs font-semibold text-[var(--ink)]";

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)]">
      {children}
    </p>
  );
}

/** Name, note and whether it follows the data. */
function SaveForm({ saved, initial, today, follows, reason }: { saved: SavedPanels; initial: SaveFields; today: string; follows: boolean; reason?: string }) {
  const { t, working, problem, panels } = saved;
  const ids = useId();
  const [title, setTitle] = useState(initial.title);
  const [note, setNote] = useState(initial.note);
  const [followLatest, setFollowLatest] = useState(initial.followLatest);
  const [missing, setMissing] = useState(false);
  const empty = !title.trim();

  return (
    <form
      noValidate
      className="space-y-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        setMissing(empty);
        if (!empty && !working) void saved.create({ title: title.trim(), note: note.trim(), followLatest: follows && followLatest });
      }}
    >
      {reason ? <p className="leading-relaxed">{reason}</p> : null}
      <div>
        <label htmlFor={`${ids}-title`} className={LABEL}>
          {t.titleLabel}
        </label>
        <input
          id={`${ids}-title`}
          autoFocus
          value={title}
          maxLength={MAX_PANEL_TITLE}
          aria-invalid={missing && empty}
          aria-describedby={`${ids}-count`}
          onChange={(event) => setTitle(event.target.value)}
          onFocus={(event) => event.target.select()}
          className={`${FIELD} mt-1 h-10`}
        />
        <p id={`${ids}-count`} className="mt-1 text-xs tabular-nums text-[var(--muted-strong)]">
          {t.titleCount(title.length, MAX_PANEL_TITLE)}
        </p>
      </div>
      <div>
        <label htmlFor={`${ids}-note`} className={LABEL}>
          {t.noteLabel}
        </label>
        <textarea id={`${ids}-note`} value={note} maxLength={MAX_PANEL_NOTE} rows={2} onChange={(event) => setNote(event.target.value)} className={`${FIELD} mt-1 py-2`} />
      </div>
      {follows ? (
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={followLatest} aria-describedby={`${ids}-follow`} onChange={(event) => setFollowLatest(event.target.checked)} className={`mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)] ${FOCUS_RING}`} />
          <span>
            <span className="block text-xs font-semibold">{t.follow}</span>
            <span id={`${ids}-follow`} className="block text-xs leading-relaxed text-[var(--muted-strong)]">
              {t.followDetail(today)}
            </span>
          </span>
        </label>
      ) : null}
      <p className="text-xs text-[var(--muted-strong)]">
        {t.onlyYou}
        {panels.list ? ` ${t.used(panels.list.panels.length, panels.list.limit || MAX_SAVED_PANELS)}` : ""}
      </p>
      {missing && empty ? <Problem>{t.titleMissing}</Problem> : problem ? <Problem>{problem}</Problem> : null}
      <footer className="flex flex-wrap justify-end gap-2">
        <button type="button" className="ghost-button !px-4 !py-2" onClick={saved.close}>
          {t.cancel}
        </button>
        <button type="submit" className="hero-button-solid !px-4 !py-2 aria-disabled:opacity-60" aria-disabled={working}>
          {working ? t.saving : t.save}
        </button>
      </footer>
    </form>
  );
}

/** The site's own sign-in form, over the panel, so nothing on it is left behind. */
function SignIn({ saved, locale, body }: { saved: SavedPanels; locale: Locale; body: string }) {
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
    <div className="space-y-5 text-sm">
      <p className="leading-relaxed">{body}</p>
      {config ? (
        <AccountAuth locale={locale} config={config} operatorHref={`${ADMIN}/admin/auth`} onSignedIn={saved.onSignedIn} onSignedUp={saved.onSignedIn} />
      ) : (
        <p className="text-[var(--muted-strong)]">{COPY[locale].loading}</p>
      )}
    </div>
  );
}

export function SavedDialogs({
  saved,
  locale,
  today,
  name,
  context,
}: {
  saved: SavedPanels;
  locale: Locale;
  today: string;
  /** The view the draft is on, to suggest a title. */
  name: string | null;
  context: PanelContext;
}) {
  const { t, dialog, panel, working, problem, panels } = saved;
  const share = SHARE_COPY[locale];
  if (!dialog) return null;

  if (dialog.kind === "signin") {
    const [title, body] = { save: [t.signInTitle, t.signInBody], open: [t.signInOpenTitle, t.signInOpenBody], share: [share.title, share.signIn] }[dialog.after.kind];
    return (
      <Dialog key="signin" title={title!} closeLabel={t.close} onClose={saved.close}>
        <SignIn saved={saved} locale={locale} body={dialog.ended ? t.sessionEnded : body!} />
      </Dialog>
    );
  }

  if (dialog.kind === "share-first") {
    return (
      <Dialog key="share-first" title={share.title} closeLabel={t.close} onClose={saved.close}>
        <ShareFirst saved={saved} locale={locale}>
          {problem ? <Problem>{problem}</Problem> : null}
        </ShareFirst>
      </Dialog>
    );
  }

  if (dialog.kind === "share") {
    // The browser's Back button can have changed the panel behind the dialog, and it was of the other one.
    if (panel?.id !== dialog.id || !saved.owner) return null;
    return (
      <Dialog key="share" title={share.title} closeLabel={t.close} onClose={saved.close}>
        <ShareDialog saved={saved} person={saved.owner} panel={panel} locale={locale} today={formatDay(dayNumber(today), locale)} context={context} />
      </Dialog>
    );
  }

  if (dialog.kind === "save") {
    const copy = dialog.how === "copy";
    const range = saved.present;
    const follows = range != null && endsAtLatest(range, today);
    const title = copy && panel ? (dialog.reason ? panel.title : t.copyOf(panel.title).slice(0, MAX_PANEL_TITLE)) : (name ?? t.untitled);
    const initial = saved.fields ?? { title, note: copy && panel ? panel.note : "", followLatest: copy && panel ? panel.followLatest : true };
    return (
      <Dialog key="save" title={copy ? t.saveAsTitle : t.saveTitle} closeLabel={t.close} onClose={saved.close}>
        <SaveForm saved={saved} initial={initial} today={formatDay(dayNumber(today), locale)} follows={follows} reason={dialog.reason} />
      </Dialog>
    );
  }

  if (dialog.kind === "conflict") {
    return (
      <Dialog key="conflict" title={t.conflictTitle} closeLabel={t.close} onClose={saved.close}>
        <div className="space-y-4 text-sm" aria-busy={working}>
          <p className="leading-relaxed">{t.conflictBody(savedDate(dialog.updatedAt, locale, true))}</p>
          {problem ? <Problem>{problem}</Problem> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SOLID} onClick={() => void saved.seeNewest()} aria-disabled={working}>
              {t.conflictNewest}
            </button>
            <button type="button" className={TOOL} onClick={saved.saveOver} aria-disabled={working}>
              {t.conflictOver}
            </button>
            <button type="button" className={TOOL} onClick={saved.saveAs} aria-disabled={working}>
              {t.conflictCopy}
            </button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog key="panels" title={t.myPanels} closeLabel={t.close} onClose={saved.close}>
      <MyPanels
        locale={locale}
        panels={panels}
        openId={panel?.id}
        opening={saved.opening}
        unsaved={saved.withEdits()}
        problem={problem}
        href={(id) => viewSearch("", null, locale, id)}
        onOpen={(item) => void saved.open(item.id, { seen: item.updatedAt })}
      />
      <div className="mt-6">
        {saved.owner ? <MyShares key={saved.owner} person={saved.owner} locale={locale} onOtherPerson={saved.otherPerson} /> : null}
      </div>
      <p className="mt-4 text-xs">
        <a href={routePath(locale, "account")} className={`inline-flex items-center gap-1.5 rounded font-medium underline ${FOCUS_RING}`}>
          {t.inAccountPage}
          <ArrowRight className="h-3.5 w-3.5" />
        </a>
      </p>
    </Dialog>
  );
}
