import type { Metadata, Viewport } from "next";
import "./globals.css";
import { allLocalizedPaths, resolveRoute } from "../lib/routes";
import { SITE_NAME, SITE_URL } from "../lib/site-meta";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Ciutatis — open source GovOps platform for public institutions",
    template: `%s · ${SITE_NAME}`,
  },
  description:
    "Ciutatis is the open source, AI-powered GovOps platform for public institutions — with a public layer for citizens to explore government data and work with their government.",
  applicationName: SITE_NAME,
  manifest: "/site.webmanifest",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    url: SITE_URL,
    title: "Ciutatis — open source GovOps platform",
    description:
      "Run public institutions with governed AI execution, budgets and approvals — plus a public scrutiny + portal layer for citizens.",
  },
  twitter: { card: "summary_large_image" },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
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
      description: "Open source, AI-powered GovOps platform for public institutions and public scrutiny.",
      sameAs: ["https://github.com/tebayoso/ciutatis"],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      inLanguage: ["en", "es"],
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
        "Open source GovOps platform: institutional operations, governed AI execution, public scrutiny and portal.",
    },
  ],
};

// The page's language follows its route, as resolveRoute() reads it. This layout sits above `[[...slug]]`, so it does not
// receive the path, and asking the request for it (headers, a proxy) would turn every prerendered page into a dynamic
// one. The browser knows the path: this script runs while the HTML is parsed, before the first paint and before React,
// and corrects the attribute (suppressHydrationWarning tells React to keep it). Links between pages are full loads, so
// it runs on each. The prerendered file itself still says "en": only a root layout below `[[...slug]]` could change that.
// "/es" is a bare prefix here because it is one in resolveRoute(): any path that starts so gets the Spanish page.
const spanishOutsideEs = allLocalizedPaths().filter((path) => !path.startsWith("/es") && resolveRoute(path).locale === "es");
const langScript = `(function(){var p=location.pathname.replace(/\\/+$/,"")||"/";if(p.indexOf("/es")===0||${JSON.stringify(spanishOutsideEs)}.indexOf(p)>=0)document.documentElement.lang="es"})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: langScript }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        {children}
      </body>
    </html>
  );
}
