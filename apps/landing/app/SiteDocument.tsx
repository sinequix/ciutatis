import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, ogCardForRoute, ogFallbackImageUrl, ogImageUrl } from "../lib/og-image";
import { OG_LOCALE, SITE_NAME, SITE_REPOSITORY, SITE_URL, getRouteMeta } from "../lib/site-meta";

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

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      description: "Plataforma GovOps de código abierto impulsada por IA para instituciones públicas, con datos públicos de Argentina.",
      sameAs: [SITE_REPOSITORY],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      inLanguage: ["es", "en"],
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      name: SITE_NAME,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: SITE_URL,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description:
        "Plataforma GovOps de código abierto: operación institucional, ejecución de IA gobernada, escrutinio público, portal ciudadano y un panel público de la economía argentina.",
    },
  ],
};

export function SiteDocument({ lang, langScript, children }: { lang: "en" | "es"; /** Corrects `lang` in the browser, where the server could not know it. */ langScript?: string; children: ReactNode }) {
  return (
    <html lang={lang} suppressHydrationWarning={langScript != null}>
      <body>
        {langScript ? <script dangerouslySetInnerHTML={{ __html: langScript }} /> : null}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        {children}
      </body>
    </html>
  );
}
