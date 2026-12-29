import { decisionFromUnknown, formulaAnswerFromUnknown, shapeFromUnknown, type WriterModel } from "@ciutatis/economy";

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

/** Why the model did not answer, from the one a reader most needs to know to the least. */
export const MODEL_FAILURES = ["dailyCap", "rateLimit", "off", "timeout", "offline", "unavailable"] as const;
export type ModelFailure = (typeof MODEL_FAILURES)[number];

/** What an answer that is not a decision means. `body` is the worker's JSON, or null when something in front of it answered. */
export function failureOf(status: number, body: unknown): ModelFailure {
  if (status === 429) {
    const record = body && typeof body === "object" ? (body as { reason?: unknown; error?: unknown }) : {};
    return record.reason === "daily-cap" || record.error === "daily limit" ? "dailyCap" : "rateLimit";
  }
  if (status === 404) return "off";
  if (status === 408 || status === 504) return "timeout";
  return "unavailable";
}

type ModelAnswer = { body: Record<string, unknown>; status: number } | { body: null; status: number | null; failure: ModelFailure };

/**
 * What the decision model (Clef 2, on Workers AI) reads in a message: a kind of
 * request, which published series it names, which measure. When there is no
 * answer, the HTTP status and why: it is over its limit, it is off, it is slow.
 * The message is the only thing sent.
 */
async function askModel(path: string, payload: Record<string, string>): Promise<ModelAnswer> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), DECIDE_TIMEOUT_MS);
  let status: number | null = null;
  try {
    const response = await fetch(`${DECIDE_BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
      credentials: "omit",
    });
    status = response.status;
    if (!response.ok) return { body: null, status, failure: failureOf(status, await response.json().catch(() => null)) };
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
 * for. `failed` hears why each question that got no answer got none.
 */
export function modelFor(failed: (failure: ModelFailure) => void): WriterModel {
  const ask = async (path: string, payload: Record<string, string>): Promise<Record<string, unknown> | null> => {
    const answer = await askModel(path, payload);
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
