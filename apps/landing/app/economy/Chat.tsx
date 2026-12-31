import { useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from "react";
import { ArrowDown, ArrowUp, Crosshair, PanelRightClose, Undo2, X } from "lucide-react";
import {
  EconomyInputError,
  MAX_GUIDE_CHARS,
  applyActions,
  assist,
  assistWithWriter,
  assistantSuggestions,
  type Citation,
  type DashboardAction,
  type DashboardState,
  type DebtProfile,
  type SeriesRef,
  type WrittenBy,
} from "@ciutatis/economy";
import { titleFor } from "./Card";
import { loadDebtProfile } from "./Money";
import { panelChanges, type ChangeKind, type ChangedWidget } from "./changes";
import { COMPARE_COPY } from "./compare-copy";
import { dayNumber, formatDay, formatNumber, type Copy, type PanelContext } from "./lib";
import { accountHref } from "../../lib/account";
import { routePath } from "../../lib/routes";
import { ASK_MODEL, SUBSCRIPTION_ANCHOR, failureStep, mainFailure, modelFor, readerFailure, type ModelFailure } from "./model";
import { FOCUS_RING, scrollBehavior } from "./shell";
import { SHELL_COPY, widgetQuestions } from "./shell-copy";
import type { Serials } from "./views";

interface Message {
  id: number;
  role: "user" | "guide";
  text: string;
  /** The title of the card a question of the reader was about. */
  about?: string;
  actions?: DashboardAction[];
  /** The widgets this reply changed, each with the title it had then, and how many it removed. */
  changed?: Array<ChangedWidget & { title: string }>;
  removed?: number;
  /** The panel as it was before this reply changed it. */
  before?: DashboardState;
  /** The panel this reply left. Undo is offered only while the panel is still this one. */
  after?: DashboardState;
  undone?: boolean;
  citations?: Citation[];
  suggestions?: string[];
  /**
   * Who chose what the reply does, in a build with a decision route: the model's answers,
   * the vocabulary although the model answered (an order to remove, several requests in one
   * message), or the vocabulary alone because the model did not answer.
   */
  read?: "model" | "words" | "alone";
  /** With `read: "alone"`: why the model did not answer. */
  failure?: ModelFailure;
  /** Set when what the reply draws is a formula the text model wrote and Clef 2 preferred: the page says so under the reply. */
  written?: WrittenBy;
}

/** Pixels from the end that still count as being at the end. */
const NEAR_END = 40;

interface ChatProps {
  context: PanelContext;
  /** Who is signed in on this page, or null. The model reads for a person, and the worker checks it is this one. */
  person: string | null;
  /** The number of each widget on the panel, which tells it from an earlier or a later one with the same id. */
  serials: Serials;
  /** The card the reader asks about. `tick` changes every time they press its button. */
  asking: { id: string; serial: number; tick: number } | null;
  onStopAsking: () => void;
  /** Takes the reader to a card and highlights it. */
  onShow: (widgetId: string) => void;
  /** Called with the first card a reply changed, when the grid is in sight beside the chat. */
  onChanged?: (widgetId: string) => void;
  onHide: () => void;
}

/**
 * The panel guide. It reads a message with `assist` in `@ciutatis/economy` and
 * dispatches the same actions the timeline and the builder use. With the
 * decision routes turned on, the message goes to the economy worker first, and
 * the model's answers choose among widgets, series and measures the panel
 * already has; the numbers and the reply text never come from the model.
 * Without those routes, or when they do not answer, the fixed vocabulary reads
 * the message in this page. A model that is off is not reported to the reader.
 */
export function ChatPanel({ context, person, serials, asking, onStopAsking, onShow, onChanged, onHide }: ChatProps) {
  const { t, locale, index, state, dispatch } = context;
  const s = SHELL_COPY[locale];
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  /** A reply came while the reader was up in the list. */
  const [unread, setUnread] = useState(false);
  /** The press of a card's button whose questions were already used: they are offered until the first message. */
  const [answeredAsk, setAnsweredAsk] = useState(0);
  const nextId = useRef(1);
  const awaiting = useRef<{ id: number; before: DashboardState; actions: DashboardAction[] } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** The list goes to each new reply until the reader scrolls up, and again once they are back at the end. */
  const following = useRef(true);
  const atEnd = useRef(false);
  const lastTop = useRef(0);
  // The panel can change while the model answers. The reply is built on the panel as it is then.
  const latest = useRef({ context, serials, person });
  latest.current = { context, serials, person };
  const busy = useRef(false);
  /** The series the last reply that drew something added. The guide uses them only while they are still on the panel. */
  const drawnBefore = useRef<SeriesRef[]>([]);
  const debt = useRef<DebtProfile | undefined>(undefined);

  const newest = messages[messages.length - 1];

  /** Shows the newest message: whole when it fits, from its first line when it does not. */
  function toNewest() {
    const node = scroller.current;
    if (!node) return;
    const end = node.scrollHeight - node.clientHeight;
    const last = list.current?.lastElementChild as HTMLElement | null | undefined;
    const tall = last != null && last.offsetHeight > node.clientHeight - 24;
    following.current = true;
    atEnd.current = !tall;
    setUnread(false);
    node.scrollTo({ top: tall ? Math.min(end, last.offsetTop - 12) : end, behavior: scrollBehavior() });
  }

  function onScroll() {
    const node = scroller.current;
    if (!node) return;
    const top = node.scrollTop;
    if (node.scrollHeight - node.clientHeight - top < NEAR_END) {
      following.current = true;
      atEnd.current = true;
      setUnread(false);
    } else if (top < lastTop.current - 2) {
      following.current = false;
      atEnd.current = false;
    }
    lastTop.current = top;
  }

  // Only a new message moves the list. A note added to an old one (its links, "undone") does not.
  useLayoutEffect(() => {
    if (!newest) return;
    if (newest.role === "user" || following.current) toNewest();
    else setUnread(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.id]);

  useLayoutEffect(() => {
    if (thinking && following.current) toNewest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thinking]);

  // At the end of the list the reader stays there when the chat changes height with the page, or when a reply grows.
  useEffect(() => {
    const node = scroller.current;
    const content = list.current;
    if (!node || !content) return;
    const observer = new ResizeObserver((entries) => {
      if (!atEnd.current) return;
      const grew = entries.some((entry) => entry.target === content);
      node.scrollTo({ top: node.scrollHeight, behavior: grew ? scrollBehavior() : "instant" });
    });
    observer.observe(node);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  // A reply and the panel it left are drawn together. What changed is read from the two panels.
  useEffect(() => {
    const reply = awaiting.current;
    if (!reply) return;
    awaiting.current = null;
    // Its dates were outside what the snapshot covers, and the panel stayed as it was.
    if (state === reply.before) return;
    const changes = panelChanges(reply.before, state, reply.actions, serials, (id) => index.has(id));
    const changed = changes.widgets.flatMap((change) => {
      const widget = state.widgets.find((item) => item.id === change.id);
      return widget ? [{ ...change, title: titleFor(widget, context) }] : [];
    });
    setMessages((current) => current.map((item) => (item.id === reply.id ? { ...item, after: state, changed, removed: changes.removed } : item)));
    if (changed[0]) onChanged?.(changed[0].id);
    // It runs once for each reply, with everything else as it is at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, newest?.id]);

  const askedWidget = asking ? state.widgets.find((item) => item.id === asking.id) : undefined;
  const askedTitle = askedWidget ? titleFor(askedWidget, context) : "";
  const lastReply = messages.findLast((message) => message.role === "guide");

  // Every press of a card's button leaves the reader ready to write.
  const askTick = asking?.tick;
  useEffect(() => {
    if (askTick != null) field.current?.focus({ preventScroll: true });
  }, [askTick]);

  // The length limit is in assist(). The worker counts requests per address; over its limit the vocabulary reads alone.
  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy.current) return;
    busy.current = true;
    const about = asking;
    const user: Message = { id: nextId.current++, role: "user", text, ...(askedTitle ? { about: askedTitle } : {}) };
    setMessages((current) => [...current, user].slice(-60));
    setInput("");
    if (about) setAnsweredAsk(about.tick);
    // Whoever writes wants to see the answer, wherever the list was.
    following.current = true;
    let now = latest.current.context;
    // A question about what falls due is answered with the schedule's own figures, so the schedule is loaded for it and only for it.
    if (!debt.current && /venc|matur|falls? due|comes? due|inter[eé]s|interest|servicios? de/i.test(text)) {
      debt.current = await loadDebtProfile().catch(() => undefined);
    }
    const panel = () => {
      now = latest.current.context;
      // The card the message is about, while it is still that card. Like what the reply before drew, it never leaves the page.
      const focus = about && latest.current.serials[about.id] === about.serial ? about.id : undefined;
      // What the reply before drew, so "y ahora cruzala con el dólar" has something to point at. It never leaves the page.
      return {
        index: now.index,
        state: now.state,
        locale: now.locale,
        today: now.today,
        extent: now.extent,
        previous: drawnBefore.current,
        ...(focus ? { focus } : {}),
        ...(debt.current ? { debt: debt.current } : {}),
      };
    };
    const failures = new Set<ModelFailure>();
    let reply: Message;
    try {
      let result: ReturnType<typeof assist>;
      let decision = false;
      // A formula typed in the panel's notation is drawn as written: the model is not asked, which is not the model failing.
      let asked = true;
      let written: WrittenBy | undefined;
      if (ASK_MODEL && text.length <= MAX_GUIDE_CHARS) {
        // The model says where the message splits into requests and what each one asks for. The guide builds the rest.
        setThinking(true);
        try {
          const read = await assistWithWriter(panel, text, modelFor(latest.current.person, (failure) => failures.add(failure)));
          result = read.reply;
          decision = read.answered;
          asked = read.asked !== false;
          written = read.written;
        } finally {
          setThinking(false);
        }
      } else result = assist(panel(), text);
      const changes = result.actions.length > 0 && applyActions(now.state, result.actions, (id) => now.index.has(id)) !== now.state;
      reply = {
        id: nextId.current++,
        role: "guide",
        text: result.text,
        actions: result.actions,
        before: changes ? now.state : undefined,
        citations: result.citations,
        suggestions: result.suggestions,
        read: ASK_MODEL ? (decision ? (result.read === "model" ? "model" : "words") : asked ? "alone" : "words") : undefined,
        failure: readerFailure(mainFailure(failures)),
        ...(written ? { written } : {}),
      };
      if (changes) {
        awaiting.current = { id: reply.id, before: now.state, actions: result.actions };
        now.dispatch(result.actions);
        const drawn = result.actions.flatMap((action) => (action.type === "addWidget" ? (action.widget.series ?? []) : []));
        if (drawn.length > 0) drawnBefore.current = drawn.slice(0, 2);
      }
    } catch (error) {
      reply = { id: nextId.current++, role: "guide", text: error instanceof EconomyInputError ? `${t.chatError} (${error.message})` : t.chatError };
    }
    setMessages((current) => [...current, reply].slice(-60));
    busy.current = false;
  }

  function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(input);
  }

  // Going back to `before` is only right while nothing else has changed the panel since.
  function undo(message: Message) {
    if (!message.before || message.after !== state) return;
    dispatch({ type: "load", state: message.before });
    setMessages((current) => current.map((item) => (item.id === message.id ? { ...item, undone: true } : item)));
  }

  const press = `transition-[color,background-color,border-color,scale] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS_RING}`;
  const chipClass = `rounded-full border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 py-1 text-left text-[11px] leading-snug text-[var(--muted-strong)] hover:border-[var(--ink)] hover:text-[var(--ink)] ${press}`;
  const noteClass = "rounded-sm bg-[var(--panel)] px-1.5 py-1 text-[11px] leading-snug text-[var(--muted-strong)]";

  /** What a reply did to the panel: one link for each widget it added, changed or moved, and a note for the rest. */
  function changesOf(message: Message) {
    const changed = message.changed ?? [];
    const notes = summarize(message.actions ?? [], context);
    if (message.removed) notes.push(s.removed(message.removed));
    if (changed.length === 0 && notes.length === 0) return null;
    return (
      <div className="mt-2 border-t border-[var(--border)] pt-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{t.chatApplied}</p>
        <ul className="mt-1 flex flex-wrap gap-1">
          {changed.map((change) => {
            const label = CHANGE_LABEL[change.kind](t);
            const widget = serials[change.id] === change.serial ? state.widgets.find((item) => item.id === change.id) : undefined;
            if (!widget) {
              return (
                <li key={change.serial} className={noteClass}>
                  {label}: <span className="line-through decoration-[var(--muted)]">{change.title}</span> · {s.gone}
                </li>
              );
            }
            const title = titleFor(widget, context);
            return (
              <li key={change.serial} className="min-w-0 max-w-full">
                <button
                  type="button"
                  title={s.reveal(title)}
                  onClick={() => onShow(change.id)}
                  className={`inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-sm border border-[var(--border-strong)] bg-[var(--panel)] px-1.5 py-1 text-left text-[11px] leading-snug text-[var(--muted-strong)] hover:border-[var(--ink)] hover:text-[var(--ink)] ${press}`}
                >
                  <Crosshair aria-hidden="true" className="h-3 w-3 shrink-0" />
                  <span className="min-w-0">
                    {label}: <span className="font-medium text-[var(--ink)]">{title}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {notes.map((note) => (
            <li key={note} className={noteClass}>
              {note}
            </li>
          ))}
        </ul>
        {message.before && (message.after === state || message.undone) ? (
          <button
            type="button"
            disabled={message.after !== state}
            onClick={() => undo(message)}
            className={`mt-1.5 inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-[var(--muted-strong)] hover:bg-[var(--panel)] hover:text-[var(--ink)] disabled:opacity-50 ${FOCUS_RING}`}
          >
            <Undo2 className="h-3 w-3" />
            {message.after !== state ? t.chatUndone : t.chatUndo}
          </button>
        ) : null}
      </div>
    );
  }

  function readBy(message: Message): string {
    if (message.read === "model") return t.chatReadModel;
    if (message.read === "words") return t.chatReadPlain;
    const shown = readerFailure(message.failure);
    return shown ? s.failures[shown] : t.chatReadWords;
  }

  /** Where a reader the model did not read for can change that: their account, to sign in or to see the subscription. */
  function nextStep(message: Message) {
    const step = message.read === "alone" ? failureStep(message.failure) : undefined;
    if (!step) return null;
    const account = routePath(locale, "account");
    const href = step === "signIn" ? accountHref(account, window.location) : `${account}#${SUBSCRIPTION_ANCHOR}`;
    return (
      <>
        {" "}
        <a href={href} className={`font-medium text-[var(--ink)] underline underline-offset-2 ${FOCUS_RING}`}>
          {s.failureSteps[step]}
        </a>
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col rounded-md border border-[var(--border)] bg-[var(--panel)] shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
      <header className="flex items-start gap-2 border-b border-[var(--border)] px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-base leading-tight text-[var(--ink)]">{t.chatTitle}</h2>
          <p className="text-[11px] leading-snug text-[var(--muted)]">{ASK_MODEL ? t.chatSubtitleModel : t.chatSubtitle}</p>
        </div>
        <button type="button" onClick={onHide} aria-label={t.chatHide} title={t.chatHide} className={`grid h-7 w-7 shrink-0 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)] ${FOCUS_RING}`}>
          <PanelRightClose className="h-4 w-4" />
        </button>
      </header>

      {/* Only the newest reply is announced. The region is always here: one that arrives together with its text is often not read out. */}
      <p aria-live="polite" className="sr-only">
        {lastReply ? (
          <span key={lastReply.id}>
            {lastReply.text} {readerFailure(lastReply.failure) ? readBy(lastReply) : null}
          </span>
        ) : null}
      </p>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroller}
          onScroll={onScroll}
          role="region"
          aria-label={s.messages}
          tabIndex={0}
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ink)]"
        >
          <div ref={list} className="space-y-3 px-3 py-3">
            <div className="text-xs leading-relaxed text-[var(--muted-strong)]">
              <p>{t.chatWelcome}</p>
              {ASK_MODEL ? <p className="mt-1.5 text-[11px] text-[var(--muted)]">{t.chatSent}</p> : null}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {assistantSuggestions(locale).map((item) => (
                  <button key={item} type="button" className={chipClass} onClick={() => void send(item)}>
                    {item}
                  </button>
                ))}
              </div>
            </div>

            {messages.map((message) =>
              message.role === "user" ? (
                <div key={message.id} className="ml-6 w-fit max-w-[calc(100%-1.5rem)] justify-self-end break-words rounded-lg rounded-br-sm bg-[var(--ink)] px-3 py-2 text-xs leading-relaxed text-white" style={{ marginLeft: "auto" }}>
                  {message.about ? <p className="mb-0.5 text-[11px] text-[var(--accent-soft)]">{s.about(message.about)}</p> : null}
                  <p className="whitespace-pre-wrap">{message.text}</p>
                </div>
              ) : (
                <div key={message.id} className="mr-4 rounded-lg rounded-bl-sm bg-[var(--panel-strong)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)]">
                  {message.text.split("\n").map((line, position) => (
                    <p key={position} className={position > 0 ? "mt-1" : ""}>
                      {line}
                    </p>
                  ))}

                  {changesOf(message)}

                  {message.citations && message.citations.length > 0 ? (
                    <ul className="mt-2 space-y-1 border-t border-[var(--border)] pt-2 text-[11px] text-[var(--muted-strong)]">
                      {message.citations.slice(0, 6).map((item) => (
                        <li key={`${item.seriesId}-${item.period}`}>
                          <span className="font-medium text-[var(--ink)]">{item.title}</span>: {formatNumber(item.value, locale)}
                          {item.unit.startsWith("%") ? "" : " "}
                          {item.unit} ·{" "}
                          {formatDay(dayNumber(item.period), locale, index.get(item.seriesId)?.frequency ?? "D")} · {item.publisher}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {message.suggestions && message.suggestions.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {message.suggestions.map((item) => (
                        <button key={item} type="button" className={chipClass} onClick={() => void send(item)}>
                          {item}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {message.written ? (
                    <p className="mt-2 text-[10px] text-[var(--muted)]">
                      {t.chatReadWritten} <code className="break-all">{message.written.formula}</code>
                    </p>
                  ) : message.read ? (
                    <p className="mt-2 text-[10px] text-[var(--muted)]">
                      {readBy(message)}
                      {nextStep(message)}
                    </p>
                  ) : null}
                </div>
              ),
            )}

            {thinking ? (
              <p role="status" className="mr-4 w-fit rounded-lg rounded-bl-sm bg-[var(--panel-strong)] px-3 py-2 text-xs text-[var(--muted-strong)]">
                {t.chatThinking}
              </p>
            ) : null}
          </div>
        </div>

        {unread ? (
          <button
            type="button"
            onClick={() => {
              toNewest();
              // The pill goes away, so the keyboard stays with the list it moved.
              scroller.current?.focus({ preventScroll: true });
            }}
            className={`absolute bottom-3 left-1/2 z-10 inline-flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full bg-[var(--ink)] px-3 text-xs font-medium text-white shadow-lg transition-[opacity,translate] duration-200 hover:bg-black motion-reduce:transition-none starting:translate-y-2 starting:opacity-0 ${FOCUS_RING}`}
          >
            <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
            {s.newReply}
          </button>
        ) : null}
      </div>

      {asking && askedWidget ? (
        <div className="shrink-0 border-t border-[var(--border)] px-2 pt-2 transition-opacity duration-200 motion-reduce:transition-none starting:opacity-0">
          <div className="flex w-fit max-w-full items-center rounded-sm bg-[var(--accent-soft)] text-[11px] font-medium text-[var(--ink)]">
            <button type="button" title={s.reveal(askedTitle)} onClick={() => onShow(asking.id)} className={`min-w-0 truncate rounded-sm py-1.5 pl-2 pr-1 text-left ${FOCUS_RING}`}>
              {s.about(askedTitle)}
            </button>
            <button
              type="button"
              aria-label={s.aboutClear}
              title={s.aboutClear}
              onClick={() => {
                onStopAsking();
                field.current?.focus({ preventScroll: true });
              }}
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-sm hover:bg-[var(--border-strong)] ${FOCUS_RING}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {asking.tick !== answeredAsk ? (
            <div role="group" aria-label={s.aboutSuggestions} className="mt-1.5 flex flex-wrap gap-1.5">
              {widgetQuestions(askedWidget, locale).map((item) => (
                <button key={item} type="button" className={chipClass} onClick={() => void send(item)}>
                  {item}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={onSubmit} className={`flex shrink-0 items-end gap-2 p-2 ${asking && askedWidget ? "" : "border-t border-[var(--border)]"}`}>
        <textarea
          ref={field}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send(input);
            }
          }}
          rows={2}
          maxLength={MAX_GUIDE_CHARS}
          placeholder={askedWidget ? s.aboutPlaceholder : t.chatPlaceholder}
          aria-label={askedWidget ? s.about(askedTitle) : t.chatTitle}
          // 16 px in the drawer: a phone zooms into a smaller field when it takes the focus.
          className="min-h-[2.75rem] min-w-0 flex-1 resize-none rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 py-2 text-base leading-snug lg:text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
        <button type="submit" disabled={!input.trim() || thinking} aria-label={t.chatSend} className="grid h-9 w-9 shrink-0 place-items-center rounded bg-[var(--ink)] text-white transition-colors hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] disabled:opacity-40">
          <ArrowUp className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}

/** The words of the actions, which the copy keeps in one table, without an action at hand. */
const CHANGE_LABEL: Record<ChangeKind, (t: Copy) => string> = {
  addWidget: (t) => t.actions.addWidget({ type: "addWidget", widget: { kind: "chart" } }),
  duplicateWidget: (t) => t.actions.duplicateWidget({ type: "duplicateWidget", id: "" }),
  mergeWidgets: (t) => t.actions.mergeWidgets({ type: "mergeWidgets", sourceId: "", targetId: "" }),
  updateWidget: (t) => t.actions.updateWidget({ type: "updateWidget", id: "", patch: {} }),
  moveWidget: (t) => t.actions.moveWidget({ type: "moveWidget", id: "", toIndex: 0 }),
};

/** One short label per kind of change that is not of one widget, with a count when it repeats. */
function summarize(actions: DashboardAction[], context: PanelContext): string[] {
  const { t, locale } = context;
  const labels = new Map<string, number>();
  for (const action of actions) {
    // The widgets have their own links, read from the panel itself.
    if (action.type in CHANGE_LABEL || action.type === "removeWidget") continue;
    // Four dates have a label with their days written out, from the comparison's own copy.
    const label =
      action.type === "setComparePoints"
        ? COMPARE_COPY[locale].action(action.points.map((date) => formatDay(dayNumber(date), locale)))
        : t.actions[action.type](action);
    if (label) labels.set(label, (labels.get(label) ?? 0) + 1);
  }
  return [...labels.entries()].map(([label, count]) => (count > 1 ? `${label} ×${count}` : label));
}
