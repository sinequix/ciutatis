import type { ReportReason } from "@ciutatis/economy";
import { DECIDE_BASE } from "./model";
import { answerFrom, problemFrom, type SharedAnswer, type SharedProblem } from "./shared";
import { packedFrom, readSnapshot, type Snapshot } from "./snapshot";

/**
 * What the page of a published panel asks for from the browser. What it reads goes without the session:
 * the page is the same for everybody. Only a report carries it. Nothing here throws.
 */

const READ_TIMEOUT_MS = 12_000;
/** The numbers of a whole panel weigh up to a megabyte, and the page is read on phones. */
const DATA_TIMEOUT_MS = 40_000;

const at = (id: string, rest = "") => `${DECIDE_BASE}/shares/${encodeURIComponent(id)}${rest}`;

export async function readShared(id: string): Promise<SharedAnswer> {
  if (!DECIDE_BASE) return { ok: false, problem: "unavailable" };
  try {
    return await answerFrom(await fetch(at(id), { credentials: "omit", signal: AbortSignal.timeout(READ_TIMEOUT_MS) }));
  } catch {
    return { ok: false, problem: "unavailable" };
  }
}

/** The numbers it was published with. */
export async function readSharedData(id: string): Promise<{ ok: true; snapshot: Snapshot } | { ok: false; problem: SharedProblem }> {
  if (!DECIDE_BASE) return { ok: false, problem: "unavailable" };
  try {
    const response = await fetch(at(id, "/data"), { credentials: "omit", signal: AbortSignal.timeout(DATA_TIMEOUT_MS) });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, problem: problemFrom(response.status, body) };
    const packed = packedFrom(body);
    return packed ? { ok: true, snapshot: readSnapshot(packed) } : { ok: false, problem: "unavailable" };
  } catch {
    return { ok: false, problem: "unavailable" };
  }
}

/** `unsure`: the worker could not tell who sends it, and kept nothing. */
export type ReportAnswer = "sent" | "wait" | "unsure" | "failed";

export async function reportShared(id: string, reason: ReportReason): Promise<ReportAnswer> {
  try {
    const response = await fetch(at(id, "/report"), {
      method: "POST",
      // Only a report of somebody with a verified email counts toward hiding the panel, and the worker reads who it is here.
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason }),
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (response.ok) return "sent";
    if (response.status === 429) return "wait";
    const body = (await response.json().catch(() => null)) as { reason?: unknown } | null;
    return body?.reason === "session-unavailable" ? "unsure" : "failed";
  } catch {
    return "failed";
  }
}
