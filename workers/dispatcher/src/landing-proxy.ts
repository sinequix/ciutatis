export interface LandingService {
  fetch(request: Request): Promise<Response>;
}

export interface LandingProxyEnv {
  LANDING_ORIGIN: string;
  LANDING?: LandingService;
}

export function proxyRequest(targetOrigin: string, request: Request, pathname: string) {
  const incomingUrl = new URL(request.url);
  const upstreamUrl = new URL(pathname + incomingUrl.search, targetOrigin);
  return new Request(upstreamUrl.toString(), request);
}

export function proxyToLanding(env: LandingProxyEnv, request: Request, pathname: string) {
  const proxied = proxyRequest(env.LANDING_ORIGIN, request, pathname);
  if (env.LANDING) {
    return env.LANDING.fetch(proxied);
  }
  return fetch(proxied);
}
