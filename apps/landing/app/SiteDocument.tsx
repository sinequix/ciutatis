import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import CommandPalette from "./components/CommandPalette";
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, ogCardForRoute, ogFallbackImageUrl, ogImageUrl } from "../lib/og-image";
import { layoutJsonLd, serializeJsonLd } from "../lib/json-ld";
import { OG_LOCALE, SITE_NAME, SITE_URL, getRouteMeta } from "../lib/site-meta";
import { MAIN_CONTENT_ID, skipLinkLabel } from "../lib/a11y";
import { CRITICAL_FONT_PRELOADS } from "../lib/critical-assets";

/**
 * The document of every page, and its default metadata. There are two root layouts, because the
 * language of `<html>` can only be told by one: `(site)` for the Spanish pages, and `(en)` for every
 * English public address. Both are this document, so they cannot drift.
 */

// The defaults are the Spanish home page's: Spanish is the language of the site. A page with metadata of its own replaces them.
const home = getRouteMeta("es", "home");
const homeCard = ogCardForRoute("es", "home", home.title, home.description);
const homeImages = [
  { url: ogImageUrl(homeCard), width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: home.title, type: "image/png" },
  { url: ogFallbackImageUrl(), width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: SITE_NAME, type: "image/png" },
];

export const siteMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — ${home.title}`,
    template: `%s · ${SITE_NAME}`,
  },
  description: home.description,
  applicationName: SITE_NAME,
  manifest: "/site.webmanifest",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    url: SITE_URL,
    title: `${SITE_NAME} — ${home.title}`,
    description: home.description,
    locale: OG_LOCALE.es,
    images: homeImages,
  },
  twitter: { card: "summary_large_image", images: [ogImageUrl(homeCard), ogFallbackImageUrl()] },
  robots: { index: true, follow: true },
};

export const siteViewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fcfbf7",
};

export function SiteDocument({ lang, langScript, children }: { lang: "en" | "es"; /** Corrects `lang` in the browser, where the server could not know it. */ langScript?: string; children: ReactNode }) {
  return (
    <html lang={lang} suppressHydrationWarning={langScript != null}>
      <head>
        {CRITICAL_FONT_PRELOADS.map((font) => (
          <link
            key={font.href}
            rel="preload"
            href={font.href}
            as="font"
            type={font.type}
            crossOrigin="anonymous"
          />
        ))}
      </head>
      <body>
        <a className="skip-link" href={`#${MAIN_CONTENT_ID}`}>
          {skipLinkLabel(lang)}
        </a>
        {langScript ? <script dangerouslySetInnerHTML={{ __html: langScript }} /> : null}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(layoutJsonLd(lang)) }} />
        {children}
        <CommandPalette />
      </body>
    </html>
  );
}
