import { PERSON_HEADER, decisionFromUnknown, formulaAnswerFromUnknown, shapeFromUnknown, type WriterModel } from "@ciutatis/economy";

/**
 * Where the decision model answers, when this build has one: the path of the
 * economy worker's routes. Empty in a build without it, and then the guide
 * reads with the fixed vocabulary alone and sends nothing anywhere.
 */
export const DECIDE_BASE = (process.env.NEXT_PUBLIC_ECONOMY_API ?? "").replace(/\/$/, "");
/**
 * The decision routes stay off unless this build is told they are on.
 * The published worker keeps `ECONOMY_DECIDE_ENABLED="false"`, so the page
 * must not call `/decide*` and must not tell the reader that a model is off.
 */
export const DECIDE_ENABLED = process.env.NEXT_PUBLIC_ECONOMY_DECIDE_ENABLED === "true";
/** True only when the page has an economy API and the decision routes are on. */
export const ASK_MODEL = DECIDE_BASE.length > 0 && DECIDE_ENABLED;
const DECIDE_TIMEOUT_MS = 8000;

/**
 * Why the model did not answer, from the one a reader most needs to know to the least. The first four are the
 * worker's paid gate (`workers/economy/src/entitlement.ts`): the model reads for a person who is signed in and has
 * the subscription, and for so many messages a day and a month.
 */
export const MODEL_FAILURES = ["signedOut", "subscription", "quotaMonth", "quotaDay", "dailyCap", "rateLimit", "off", "timeout", "offline", "unavailable"] as const;
export type ModelFailure = (typeof MODEL_FAILURES)[number];

/** What an answer that is not a decision means. `body` is the worker's JSON, or null when something in front of it answered. */
export function failureOf(status: number, body: unknown): ModelFailure {
  const record = body && typeof body === "object" ? (body as { reason?: unknown; error?: unknown; period?: unknown }) : {};
  if (status === 429) {
    if (record.reason === "user-quota") return record.period === "month" ? "quotaMonth" : "quotaDay";
    return record.reason === "daily-cap" || record.error === "daily limit" ? "dailyCap" : "rateLimit";
  }
  // Only the worker's own refusals: a 401 from something in front of it says nothing about the person.
  if (status === 401 && record.reason === "signed-out") return "signedOut";
  if (status === 402 && record.reason === "subscription-required") return "subscription";
  if (status === 404) return "off";
  if (status === 408 || status === 504) return "timeout";
  return "unavailable";
}

type ModelAnswer = { body: Record<string, unknown>; status: number } | { body: null; status: number | null; failure: ModelFailure };

/** How long the page takes the gate's word that this person may not ask, before it asks again. */
const GATE_MEMORY_MS = 2 * 60 * 1000;
/**
 * Whom the gate refused, and when. A message is up to three questions, and each one costs the worker a look at the
 * session and at the subscription: once it said no, the next messages are read here without asking, for a while.
 */
const refusedAt = new Map<string, { failure: ModelFailure; at: number }>();
const isGate = (failure: ModelFailure) => failure === "signedOut" || failure === "subscription";

/**
 * What the decision model (Clef 2, on Workers AI) reads in a message: a kind of
 * request, which published series it names, which measure. When there is no
 * answer, the HTTP status and why: it is over its limit, it is off, it is slow.
 * The message is the only thing sent, with the session of whoever is signed in:
 * `person` is the one this page knows, and the worker refuses when its session
 * is another's.
 */
async function askModel(path: string, payload: Record<string, string>, person: string | null): Promise<ModelAnswer> {
  const who = person ?? "";
  const refused = refusedAt.get(who);
  if (refused && Date.now() - refused.at < GATE_MEMORY_MS) return { body: null, status: null, failure: refused.failure };
  refusedAt.delete(who);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), DECIDE_TIMEOUT_MS);
  let status: number | null = null;
  try {
    const response = await fetch(`${DECIDE_BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(person ? { [PERSON_HEADER]: person } : {}) },
      body: JSON.stringify(payload),
      signal: controller.signal,
      credentials: "same-origin",
    });
    status = response.status;
    if (!response.ok) {
      const failure = failureOf(status, await response.json().catch(() => null));
      if (isGate(failure)) refusedAt.set(who, { failure, at: Date.now() });
      return { body: null, status, failure };
    }
    const body: unknown = await response.json();
    return body && typeof body === "object" ? { body: body as Record<string, unknown>, status } : { body: null, status, failure: "unavailable" };
  } catch {
    return { body: null, status, failure: controller.signal.aborted ? "timeout" : status == null ? "offline" : "unavailable" };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * The questions the page puts to the model for one message. `decide`: what one
 * request asks for (`whole` is the message it is a part of, as context).
 * `shape`: where the requests of a message start and which account it asks
 * for. `failed` hears why each question that got no answer got none. `person`
 * is who is signed in on this page, or null.
 */
export function modelFor(person: string | null, failed: (failure: ModelFailure) => void): WriterModel {
  const ask = async (path: string, payload: Record<string, string>): Promise<Record<string, unknown> | null> => {
    const answer = await askModel(path, payload, person);
    if ("failure" in answer) failed(answer.failure);
    return answer.body;
  };
  return {
    decide: async (message, whole) => decisionFromUnknown((await ask("/decide", whole ? { message, whole } : { message }))?.decision ?? null),
    shape: async (message) => shapeFromUnknown((await ask("/decide/shape", { message }))?.shape ?? null),
    // When the reading is weak, the worker has a text model write a formula in the panel's notation, checks it, and asks
    // Clef 2 which of the two readings does what was asked. Only the message is sent; the formula is computed in this page.
    formula: async (message) => formulaAnswerFromUnknown(await ask("/decide/formula", { message })),
  };
}

/** The one failure to tell the reader about, of all those of a message. */
export function mainFailure(failures: ReadonlySet<ModelFailure>): ModelFailure | undefined {
  return MODEL_FAILURES.find((item) => failures.has(item));
}

/**
 * Failures the reader should see. A model that is off (404) or that answers
 * 503 is a deploy choice, not something the panel reports: the vocabulary
 * already answered with the published figures.
 */
export function readerFailure(failure: ModelFailure | undefined): ModelFailure | undefined {
  if (!failure || failure === "off" || failure === "unavailable") return undefined;
  return failure;
}

/** Where the reader can do something about a failure: sign in, or see the subscription in their account. */
export function failureStep(failure: ModelFailure | undefined): "signIn" | "subscribe" | undefined {
  return failure === "signedOut" ? "signIn" : failure === "subscription" ? "subscribe" : undefined;
}

/** The part of the account page that shows the subscription. `MySubscription` carries it as its `id`. */
export const SUBSCRIPTION_ANCHOR = "suscripcion";
