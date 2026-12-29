import type { RouteState } from "../../lib/routes";

/** The view module that a resolved public route renders. */
export type PublicViewId =
  | "home"
  | "govops"
  | "scrutiny"
  | "explore"
  | "portal"
  | "institution-portal"
  | "request-detail"
  | "collaborate"
  | "account"
  | "region"
  | "argentina"
  | "economy";

/** Maps a resolved route to the view PublicApp loads. Portal sub-paths keep their own views. */
export function publicViewId(state: RouteState): PublicViewId {
  switch (state.route) {
    case "home":
      return "home";
    case "govops":
      return "govops";
    case "scrutiny":
      return "scrutiny";
    case "explore":
      return "explore";
    case "portal":
      if (state.portalSlug && state.portalPublicId) return "request-detail";
      if (state.portalSlug) return "institution-portal";
      return "portal";
    case "collaborate":
      return "collaborate";
    case "argentina":
      return "argentina";
    case "economy":
      return "economy";
    case "account":
      return "account";
    case "region":
      return "region";
    default: {
      const exhaustive: never = state.route;
      return exhaustive;
    }
  }
}

export const PUBLIC_VIEW_MODULES: Record<Exclude<PublicViewId, "institution-portal" | "request-detail" | "region" | "argentina" | "economy">, string> = {
  home: "HomeView.tsx",
  govops: "GovOpsView.tsx",
  scrutiny: "ScrutinyView.tsx",
  explore: "ExploreView.tsx",
  portal: "PortalView.tsx",
  collaborate: "CollaborateView.tsx",
  account: "AccountView.tsx",
};
