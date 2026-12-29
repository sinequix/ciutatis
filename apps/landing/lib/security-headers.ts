const PUBLIC_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org",
  "font-src 'self'",
  "connect-src 'self' https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://nominatim.openstreetmap.org https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "frame-src 'self' https://challenges.cloudflare.com",
  "media-src 'self'",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
].join("; ");

const DEV_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org",
  "font-src 'self'",
  "connect-src 'self' ws: wss: http://localhost:* http://127.0.0.1:* https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://nominatim.openstreetmap.org https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "frame-src 'self' https://challenges.cloudflare.com",
  "media-src 'self'",
  "manifest-src 'self'",
].join("; ");

const ADMIN_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' https: wss: ws:",
  "worker-src 'self' blob:",
  "frame-src 'self' https: blob: data:",
  "media-src 'self' blob: data:",
  "manifest-src 'self'",
].join("; ");

export const BASE_SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }> = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value:
      "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

export function publicContentSecurityPolicy(nodeEnv = process.env.NODE_ENV): string {
  return nodeEnv === "production" ? PUBLIC_CONTENT_SECURITY_POLICY : DEV_CONTENT_SECURITY_POLICY;
}

/** Same public policy, with framing open so a news site can host the chart. */
export function embedContentSecurityPolicy(nodeEnv = process.env.NODE_ENV): string {
  return publicContentSecurityPolicy(nodeEnv).replace("frame-ancestors 'self'", "frame-ancestors *");
}

export function publicSecurityHeaders(nodeEnv = process.env.NODE_ENV): Array<{ key: string; value: string }> {
  return [
    { key: "Content-Security-Policy", value: publicContentSecurityPolicy(nodeEnv) },
    ...BASE_SECURITY_HEADERS,
  ];
}

/** Embed routes omit X-Frame-Options: DENY and SAMEORIGIN both block a third-party iframe. */
export function embedSecurityHeaders(nodeEnv = process.env.NODE_ENV): Array<{ key: string; value: string }> {
  return [
    { key: "Content-Security-Policy", value: embedContentSecurityPolicy(nodeEnv) },
    ...BASE_SECURITY_HEADERS.filter((header) => header.key !== "X-Frame-Options"),
  ];
}

export function adminSecurityHeaders(): Array<{ key: string; value: string }> {
  return [
    { key: "Content-Security-Policy", value: ADMIN_CONTENT_SECURITY_POLICY },
    ...BASE_SECURITY_HEADERS,
  ];
}
