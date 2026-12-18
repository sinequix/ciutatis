import { type ViewState } from "@ciutatis/economy";
import { Agent } from "agents";

import type { EconomyEnv } from "./app.js";
import { guideResponse } from "./guide-http.js";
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
    const store = await storeFor(this.env);
    const response = await guideResponse(store, request);
    if (response.status === 200) {
      const reply = (await response.clone().json()) as { view?: ViewState };
      if (reply.view) this.setState({ ...this.state, view: reply.view });
    }
    return response;
  }
}
