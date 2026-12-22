/**
 * The public site's address, from configuration. It is never taken from the
 * request: the same worker answers on admin.ciutatis.com, and a forged Host
 * would put a stranger's address in an email we send.
 */
export function publicSite(env: { PUBLIC_SITE_URL?: string }): URL {
  return new URL(env.PUBLIC_SITE_URL || "https://ciutatis.com");
}

export function isLocalSite(site: URL): boolean {
  return site.hostname === "localhost" || site.hostname === "127.0.0.1";
}
