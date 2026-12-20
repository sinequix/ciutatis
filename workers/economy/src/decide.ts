import {
  DECISION_MODEL,
  PRIVATE_PANEL_KEY,
  PUBLISHED_SERIES,
  decisionRequests,
  readDecision,
  readShape,
  shapeRequest,
  stepStarts,
  type DecisionAnswers,
  type DecisionSeries,
  type ShapeAnswers,
} from "@ciutatis/economy";

/** Where the panel's packed snapshot lives in the bucket. */
export const PANEL_KEY = "snapshots/panel.json";
const CATALOG_TTL_MS = 5 * 60 * 1000;
const DECISION_TTL_SECONDS = 24 * 60 * 60;

/** The one call the worker makes on the Workers AI binding. */
export interface DecisionModel {
  /** `options.extraHeaders` is how Workers AI is told which instance holds a prompt's cached prefix (`x-session-affinity`). */
  run(model: string, input: unknown, options?: { extraHeaders?: Record<string, string> }): Promise<unknown>;
}

export interface DecideEnv {
  RAW?: R2Bucket;
  AI?: DecisionModel;
  /** "families" asks one question per family of series: under half the cost, and it finds fewer of the series. Anything else asks a yes/no per series. */
  ECONOMY_DECIDE_PLAN?: string;
  /** "true" on a worker that serves the snapshot with the private series: the model is then asked about those too. */
  ECONOMY_PRIVATE_SERIES?: string;
}

let catalogCache: { etag: string; checked: number; catalog: DecisionSeries[] } | null = null;

const fallbackCatalog = (): DecisionSeries[] =>
  PUBLISHED_SERIES.map((item) => ({ id: item.id, title: item.title, unit: item.unit, frequency: item.frequency, group: item.group }));

function catalogOfPacked(packed: unknown): DecisionSeries[] | null {
  if (typeof packed !== "object" || packed === null) return null;
  const { series, data } = packed as { series?: unknown; data?: unknown };
  if (!Array.isArray(series) || !Array.isArray(data)) return null;
  const withData = new Set(data.map((entry) => (typeof entry === "object" && entry !== null ? (entry as { id?: unknown }).id : undefined)));
  const catalog: DecisionSeries[] = [];
  for (const item of series) {
    if (typeof item !== "object" || item === null) continue;
    const { id, title, unit, frequency } = item as Record<string, unknown>;
    if (typeof id !== "string" || typeof title !== "string" || !withData.has(id)) continue;
    const { group } = item as Record<string, unknown>;
    catalog.push({
      id,
      title,
      unit: typeof unit === "string" ? unit : "",
      frequency: typeof frequency === "string" ? frequency : "",
      ...(typeof group === "string" ? { group } : {}),
    });
  }
  return catalog.length > 0 ? catalog.sort((a, b) => a.id.localeCompare(b.id)) : null;
}

/**
 * The series the model is asked about: the ones in the snapshot the bucket
 * holds, so the questions follow the data the panel shows. Without a bucket or
 * a snapshot it is the catalog this build ships with.
 */
export async function catalogFor(env: DecideEnv, now = Date.now()): Promise<DecisionSeries[]> {
  if (catalogCache && now - catalogCache.checked < CATALOG_TTL_MS) return catalogCache.catalog;
  try {
    // The questions follow the panel this worker serves: the one with the private series where the switch is on.
    const own = env.ECONOMY_PRIVATE_SERIES === "true" ? await env.RAW?.head(PRIVATE_PANEL_KEY) : null;
    const key = own ? PRIVATE_PANEL_KEY : PANEL_KEY;
    const head = own ?? (await env.RAW?.head(PANEL_KEY));
    if (head && catalogCache?.etag === head.etag) {
      catalogCache.checked = now;
      return catalogCache.catalog;
    }
    const object = head ? await env.RAW?.get(key) : null;
    const catalog = object ? catalogOfPacked(await object.json()) : null;
    if (head && catalog) {
      catalogCache = { etag: head.etag, checked: now, catalog };
      return catalog;
    }
  } catch {
    // A bucket that does not answer must not stop the chat: the built-in catalog still asks useful questions.
  }
  return fallbackCatalog();
}

async function cacheKey(requests: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(requests));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `https://decision.economy.invalid/${hex}`;
}

export class DecisionUnavailable extends Error {}

/**
 * Asks the decision model about one message. The questions are built here from
 * the worker's own catalog and events: the caller sends the message and nothing
 * else, so this is not a way to put other questions to the model. The answer
 * to a message is kept for a day under a hash of its questions, so a chip that
 * many readers click is paid for once.
 */
export async function decide(env: DecideEnv, message: string, whole?: string): Promise<{ decision: DecisionAnswers; cached: boolean }> {
  const model = env.AI;
  if (!model) throw new DecisionUnavailable("no model binding");
  const catalog = await catalogFor(env);
  const requests = decisionRequests(message, catalog, env.ECONOMY_DECIDE_PLAN === "families" ? "families" : "each", whole);
  const cache = typeof caches === "undefined" ? null : await caches.open("economy-decisions");
  const key = await cacheKey(requests);
  const hit = await cache?.match(key);
  if (hit) return { decision: (await hit.json()) as DecisionAnswers, cached: true };
  let replies: unknown[];
  try {
    replies = await Promise.all(requests.map((request) => model.run(DECISION_MODEL, request)));
  } catch (error) {
    throw new DecisionUnavailable(error instanceof Error ? error.message : "model call failed");
  }
  const decision = readDecision(replies, catalog);
  if (Object.keys(decision.kind).length === 0) throw new DecisionUnavailable("the model gave no answer");
  await cache?.put(key, new Response(JSON.stringify(decision), { headers: { "content-type": "application/json", "cache-control": `max-age=${DECISION_TTL_SECONDS}` } }));
  return { decision, cached: false };
}

/**
 * Asks the decision model about the shape of one message: where its requests
 * start, and which arithmetic between series it asks for. One small request.
 * The places it is asked about are found here, from the message, with the same
 * function the page uses to split it, so the two agree on which place is which.
 */
export async function shape(env: DecideEnv, message: string): Promise<{ shape: ShapeAnswers; cached: boolean }> {
  const model = env.AI;
  if (!model) throw new DecisionUnavailable("no model binding");
  const starts = stepStarts(message);
  const request = shapeRequest(message, starts);
  const cache = typeof caches === "undefined" ? null : await caches.open("economy-decisions");
  const key = await cacheKey(request);
  const hit = await cache?.match(key);
  if (hit) return { shape: (await hit.json()) as ShapeAnswers, cached: true };
  let reply: unknown;
  try {
    reply = await model.run(DECISION_MODEL, request);
  } catch (error) {
    throw new DecisionUnavailable(error instanceof Error ? error.message : "model call failed");
  }
  const answers = readShape(reply, starts.length);
  if (Object.keys(answers.account).length === 0) throw new DecisionUnavailable("the model gave no answer");
  await cache?.put(key, new Response(JSON.stringify(answers), { headers: { "content-type": "application/json", "cache-control": `max-age=${DECISION_TTL_SECONDS}` } }));
  return { shape: answers, cached: false };
}
