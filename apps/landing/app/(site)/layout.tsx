import type { ReactNode } from "react";
import { langScript } from "../../lib/routes";
import { SiteDocument, siteMetadata, siteViewport } from "../SiteDocument";

export const metadata = siteMetadata;
export const viewport = siteViewport;

// The site is Spanish, and so is this document. The page's language follows its route, as resolveRoute() reads it, and
// some routes are English. This layout sits above `[[...slug]]`, so it does not receive the path, and asking the request
// for it (headers, a proxy) would turn every prerendered page into a dynamic one. The browser knows the path: the script
// runs while the HTML is parsed, before the first paint and before React, and sets "en" on an English page
// (suppressHydrationWarning tells React to keep it). Links between pages are full loads, so it runs on each. The
// prerendered file of an English page still says "es": only a root layout below `[[...slug]]` could change that. The
// English pages made on each request have a root layout of their own, `(en)`.
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <SiteDocument lang="es" langScript={langScript()}>
      {children}
    </SiteDocument>
  );
}
