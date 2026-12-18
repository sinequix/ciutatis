import { guide, viewFromUnknown, type ViewState } from "@ciutatis/economy";
import { Agent } from "agents";

import type { EconomyEnv } from "./app.js";
import { storeFor } from "./store-for.js";

interface GuideState {
  view: ViewState;
  hits: number[];
}

/**
 * One browser session. The Agents SDK keeps `state` in this Durable Object.
 * `onRequest` replaces that view. It never writes series, observations, or code.
 */
export class EconomyGuide extends Agent<EconomyEnv, GuideState> {
  initialState: GuideState = {
    view: { group: "reserves", seriesIds: ["bcra.monetarias.1"] },
    hits: [],
  };

  async onRequest(request: Request): Promise<Response> {
    if (request.method !== "POST") return Response.json({ error: "not found" }, { status: 404 });
    const body = (await request.json()) as { message?: string; view?: unknown };
    if (typeof body.message !== "string") {
      return Response.json({ error: "message is required" }, { status: 400 });
    }
    const store = await storeFor(this.env);
    const reply = await guide(store, body.message, viewFromUnknown(body.view ?? this.state.view));
    this.setState({ ...this.state, view: reply.view });
    return Response.json(reply);
  }
}
