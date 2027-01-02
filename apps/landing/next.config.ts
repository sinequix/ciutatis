import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { LEGACY_REDIRECTS } from "./lib/routes";
import { adminSecurityHeaders, embedSecurityHeaders, publicSecurityHeaders } from "./lib/security-headers";

// Public API origin for local `next dev`. Production apex routes /api via the
// dispatcher; landing-only local runs need this rewrite or /api/* falls through
// the catch-all page and returns HTML (breaking /ar and other public surfaces).
const API_INTERNAL_BASE = (process.env.API_INTERNAL_BASE || "https://admin.ciutatis.com").replace(/\/$/, "");

// Origin of the economy worker (`workers/economy`, `wrangler dev` locally). Unset by default:
// then no rewrite is added and the panel's guide reads with its fixed vocabulary and calls nothing.
// It goes before the generic /api rewrite, which would otherwise send /api/economy to the admin API.
const ECONOMY_API_BASE = (process.env.ECONOMY_API_BASE || "").replace(/\/$/, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: { globalNotFound: true },
  transpilePackages: ["@ciutatis/economy", "@ui-sdk/react", "@ui-sdk/core"],
  typescript: { ignoreBuildErrors: false },
  async headers() {
    return [
      {
        source: "/fonts/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        source: "/admin",
        headers: adminSecurityHeaders(),
      },
      {
        source: "/admin/:path*",
        headers: adminSecurityHeaders(),
      },
      {
        source: "/((?!admin|economy/embed|en/economy/embed|es/economia/embed).*)",
        headers: publicSecurityHeaders(),
      },
      {
        source: "/",
        headers: publicSecurityHeaders(),
      },
      {
        source: "/economy/embed",
        headers: embedSecurityHeaders(),
      },
      {
        source: "/economy/embed/",
        headers: embedSecurityHeaders(),
      },
      {
        source: "/en/economy/embed",
        headers: embedSecurityHeaders(),
      },
      {
        source: "/en/economy/embed/",
        headers: embedSecurityHeaders(),
      },
      {
        source: "/es/economia/embed",
        headers: embedSecurityHeaders(),
      },
      {
        source: "/es/economia/embed/",
        headers: embedSecurityHeaders(),
      },
    ];
  },
  async redirects() {
    const legacy = LEGACY_REDIRECTS.flatMap(({ sources, destination }) =>
      sources.map((source) => ({ source, destination, permanent: true })),
    );
    return [
      { source: "/", has: [{ type: "host", value: "admin.ciutatis.com" }], destination: "/admin", permanent: false },
      { source: "/:path((?!admin|api|_next)[^.]*)", has: [{ type: "host", value: "admin.ciutatis.com" }], destination: "/admin/:path", permanent: false },
      ...legacy,
    ];
  },
  async rewrites() {
    return [
      ...(ECONOMY_API_BASE ? [{ source: "/api/economy/:path*", destination: `${ECONOMY_API_BASE}/api/economy/:path*` }] : []),
      {
        source: "/api/:path*",
        destination: `${API_INTERNAL_BASE}/api/:path*`,
      },
    ];
  },
  // The admin SPA consumes workspace packages from source (exports -> src),
  // which use NodeNext ".js" import specifiers that actually resolve to ".ts".
  // esbuild/Vite rewrote these automatically; webpack needs extensionAlias.
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
      ".jsx": [".tsx", ".jsx"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG ?? "thcargentina",
  project: process.env.SENTRY_PROJECT ?? "ciutatus-public",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  // Proxy events through Next to reduce ad-blocker drops on the public site.
  tunnelRoute: "/monitoring",
  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
});

// Cloudflare Workers (OpenNext) dev integration. Enables `getCloudflareContext()`
// and worker bindings during `next dev`. Skipped outside development, when
// explicitly disabled, or when loopback sockets are blocked in sandboxed hosts.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
if (
  process.env.NODE_ENV === "development" &&
  process.env.OPENNEXT_CLOUDFLARE_DEV !== "false"
) {
  void initOpenNextCloudflareForDev().catch((err) => {
    console.warn(
      "[opennext-cloudflare] Skipping local dev proxy:",
      err instanceof Error ? err.message : err,
    );
  });
}
