import {
  EconomyInputError,
  MAX_GUIDE_CHARS,
  guide,
  viewFromUnknown,
  type EconomyStore,
} from "@ciutatis/economy";

/**
 * Shared by the public worker route and EconomyGuide.onRequest.
 * Invalid JSON and EconomyInputError are 400. The caller does not create
 * a Durable Object from a client-chosen session id.
 */
export async function guideResponse(store: EconomyStore, request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const message = body && typeof body === "object" ? (body as { message?: unknown }).message : undefined;
  if (typeof message !== "string" || message.length > MAX_GUIDE_CHARS) {
    return Response.json({ error: "message is required" }, { status: 400 });
  }
  const view = (body as { view?: unknown }).view;
  try {
    const reply = await guide(store, message, viewFromUnknown(view));
    return Response.json(reply);
  } catch (error) {
    if (error instanceof EconomyInputError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}
