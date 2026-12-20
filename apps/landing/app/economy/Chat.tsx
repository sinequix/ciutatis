import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { ArrowUp, PanelRightClose, Undo2 } from "lucide-react";
import {
  EconomyInputError,
  MAX_GUIDE_CHARS,
  applyActions,
  assist,
  assistWithWriter,
  assistantSuggestions,
  decisionFromUnknown,
  formulaAnswerFromUnknown,
  shapeFromUnknown,
  type Citation,
  type DecisionAnswers,
  type DashboardAction,
  type DashboardState,
  type DebtProfile,
  type SeriesRef,
  type WriterModel,
  type WrittenBy,
} from "@ciutatis/economy";
import { loadDebtProfile } from "./Money";
import { dayNumber, formatDay, formatNumber, type PanelContext } from "./lib";

interface Message {
  id: number;
  role: "user" | "guide";
  text: string;
  actions?: DashboardAction[];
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
  /** Set when what the reply draws is a formula the text model wrote and Clef 2 preferred: the page says so under the reply. */
  written?: WrittenBy;
}

/**
 * Where the decision model answers, when this build has one: the path of the
 * economy worker's routes. Empty in a build without it, and then the guide
 * reads with the fixed vocabulary alone and sends nothing anywhere.
 */
const DECIDE_BASE = (process.env.NEXT_PUBLIC_ECONOMY_API ?? "").replace(/\/$/, "");
const DECIDE_TIMEOUT_MS = 8000;

/**
 * What the decision model (Clef 2, on Workers AI) reads in a message: a kind of
 * request, which published series it names, which measure. `null` when there is
 * no route, it is over its limit, it is slow or its answer is not a decision.
 * The message is the only thing sent.
 */
async function askModel(path: string, payload: Record<string, string>): Promise<Record<string, unknown> | null> {
  if (!DECIDE_BASE) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), DECIDE_TIMEOUT_MS);
  try {
    const response = await fetch(`${DECIDE_BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
      credentials: "omit",
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * The two questions the page puts to the model. `decide`: what one request asks
 * for (`whole` is the message it is a part of, as context). `shape`: where the
 * requests of a message start and which account it asks for.
 */
const MODEL: WriterModel = {
  decide: async (message, whole): Promise<DecisionAnswers | null> => decisionFromUnknown((await askModel("/decide", whole ? { message, whole } : { message }))?.decision ?? null),
  shape: async (message) => shapeFromUnknown((await askModel("/decide/shape", { message }))?.shape ?? null),
  // When the reading is weak, the worker has a text model write a formula in the panel's notation, checks it, and asks
  // Clef 2 which of the two readings does what was asked. Only the message is sent; the formula is computed in this page.
  formula: async (message) => formulaAnswerFromUnknown(await askModel("/decide/formula", { message })),
};

/**
 * The panel guide. It reads a message with `assist` in `@ciutatis/economy` and
 * dispatches the same actions the timeline and the builder use. With a decision
 * route the message goes to the economy worker first, and the model's answers
 * choose among widgets, series and measures the panel already has; the numbers
 * and the reply text never come from the model. Without one, or when it does
 * not answer, the fixed vocabulary reads the message in this page.
 */
export function ChatPanel({ context, onHide }: { context: PanelContext; onHide: () => void }) {
  const { t, locale, index, state, dispatch } = context;
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const nextId = useRef(1);
  const awaiting = useRef<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // The panel can change while the model answers. The reply is built on the panel as it is then.
  const latest = useRef(context);
  latest.current = context;
  const busy = useRef(false);
  /** The series the last reply that drew something added. The guide uses them only while they are still on the panel. */
  const drawnBefore = useRef<SeriesRef[]>([]);
  const debt = useRef<DebtProfile | undefined>(undefined);

  useEffect(() => {
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, thinking]);

  // The first panel after a reply's actions is the one that reply left.
  useEffect(() => {
    const id = awaiting.current;
    if (id == null) return;
    awaiting.current = null;
    setMessages((current) => current.map((item) => (item.id === id ? { ...item, after: state } : item)));
  }, [state]);

  // The length limit is in assist(). The worker counts requests per address; over its limit the vocabulary reads alone.
  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy.current) return;
    busy.current = true;
    const user: Message = { id: nextId.current++, role: "user", text };
    setMessages((current) => [...current, user].slice(-60));
    setInput("");
    let now = latest.current;
    // A question about what falls due is answered with the schedule's own figures, so the schedule is loaded for it and only for it.
    if (!debt.current && /venc|matur|falls? due|comes? due|inter[eé]s|interest|servicios? de/i.test(text)) {
      debt.current = await loadDebtProfile().catch(() => undefined);
    }
    const panel = () => {
      now = latest.current;
      // What the reply before drew, so "y ahora cruzala con el dólar" has something to point at. It never leaves the page.
      return { index: now.index, state: now.state, locale: now.locale, today: now.today, extent: now.extent, previous: drawnBefore.current, ...(debt.current ? { debt: debt.current } : {}) };
    };
    let reply: Message;
    try {
      let result: ReturnType<typeof assist>;
      let decision = false;
      // A formula typed in the panel's notation is drawn as written: the model is not asked, which is not the model failing.
      let asked = true;
      let written: WrittenBy | undefined;
      if (DECIDE_BASE && text.length <= MAX_GUIDE_CHARS) {
        // The model says where the message splits into requests and what each one asks for. The guide builds the rest.
        setThinking(true);
        try {
          const read = await assistWithWriter(panel, text, MODEL);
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
        read: DECIDE_BASE ? (decision ? (result.read === "model" ? "model" : "words") : asked ? "alone" : "words") : undefined,
        ...(written ? { written } : {}),
      };
      if (changes) {
        awaiting.current = reply.id;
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

  const chipClass =
    "rounded-full border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 py-1 text-left text-[11px] leading-snug text-[var(--muted-strong)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)]";

  return (
    <div className="flex h-full min-h-0 flex-col rounded-md border border-[var(--border)] bg-[var(--panel)] shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
      <header className="flex items-start gap-2 border-b border-[var(--border)] px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-base leading-tight text-[var(--ink)]">{t.chatTitle}</h2>
          <p className="text-[11px] leading-snug text-[var(--muted)]">{DECIDE_BASE ? t.chatSubtitleModel : t.chatSubtitle}</p>
        </div>
        <button type="button" onClick={onHide} aria-label={t.chatHide} title={t.chatHide} className="grid h-7 w-7 shrink-0 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]">
          <PanelRightClose className="h-4 w-4" />
        </button>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-live="polite">
        <div className="text-xs leading-relaxed text-[var(--muted-strong)]">
          <p>{t.chatWelcome}</p>
          {DECIDE_BASE ? <p className="mt-1.5 text-[11px] text-[var(--muted)]">{t.chatSent}</p> : null}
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
            <p key={message.id} className="ml-6 w-fit max-w-[calc(100%-1.5rem)] justify-self-end whitespace-pre-wrap break-words rounded-lg rounded-br-sm bg-[var(--ink)] px-3 py-2 text-xs leading-relaxed text-white" style={{ marginLeft: "auto" }}>
              {message.text}
            </p>
          ) : (
            <div key={message.id} className="mr-4 rounded-lg rounded-bl-sm bg-[var(--panel-strong)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)]">
              {message.text.split("\n").map((line, position) => (
                <p key={position} className={position > 0 ? "mt-1" : ""}>
                  {line}
                </p>
              ))}

              {message.actions && message.actions.length > 0 ? (
                <div className="mt-2 border-t border-[var(--border)] pt-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{t.chatApplied}</p>
                  <ul className="mt-1 flex flex-wrap gap-1">
                    {summarize(message.actions, context).map((label) => (
                      <li key={label} className="rounded-sm bg-[var(--panel)] px-1.5 py-0.5 text-[11px] text-[var(--muted-strong)]">
                        {label}
                      </li>
                    ))}
                  </ul>
                  {message.before && (message.after === state || message.undone) ? (
                    <button
                      type="button"
                      disabled={message.after !== state}
                      onClick={() => undo(message)}
                      className="mt-1.5 inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-[var(--muted-strong)] hover:bg-[var(--panel)] hover:text-[var(--ink)] disabled:opacity-50"
                    >
                      <Undo2 className="h-3 w-3" />
                      {message.after !== state ? t.chatUndone : t.chatUndo}
                    </button>
                  ) : null}
                </div>
              ) : null}

              {message.citations && message.citations.length > 0 ? (
                <ul className="mt-2 space-y-1 border-t border-[var(--border)] pt-2 text-[11px] text-[var(--muted-strong)]">
                  {message.citations.slice(0, 6).map((item) => (
                    <li key={`${item.seriesId}-${item.period}`}>
                      <span className="font-medium text-[var(--ink)]">{item.title}</span>: {formatNumber(item.value, locale)} {item.unit} ·{" "}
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
                <p className="mt-2 text-[10px] text-[var(--muted)]">{message.read === "model" ? t.chatReadModel : message.read === "words" ? t.chatReadPlain : t.chatReadWords}</p>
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

      <form onSubmit={onSubmit} className="flex items-end gap-2 border-t border-[var(--border)] p-2">
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send(input);
            }
          }}
          rows={2}
          maxLength={MAX_GUIDE_CHARS}
          placeholder={t.chatPlaceholder}
          aria-label={t.chatTitle}
          className="min-h-[2.75rem] flex-1 resize-none rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 py-2 text-[13px] leading-snug text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
        <button type="submit" disabled={!input.trim() || thinking} aria-label={t.chatSend} className="grid h-9 w-9 shrink-0 place-items-center rounded bg-[var(--ink)] text-white transition-colors hover:bg-black disabled:opacity-40">
          <ArrowUp className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}

/** One short label per kind of change, with a count when it repeats. */
function summarize(actions: DashboardAction[], context: PanelContext): string[] {
  const { t } = context;
  const labels = new Map<string, number>();
  for (const action of actions) {
    const label = t.actions[action.type](action);
    if (label) labels.set(label, (labels.get(label) ?? 0) + 1);
  }
  return [...labels.entries()].map(([label, count]) => (count > 1 ? `${label} ×${count}` : label));
}
