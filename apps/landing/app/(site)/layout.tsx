import type { ReactNode } from "react";
import { allLocalizedPaths, resolveRoute } from "../../lib/routes";
import { SiteDocument, siteMetadata, siteViewport } from "../SiteDocument";

export const metadata = siteMetadata;
export const viewport = siteViewport;

// The page's language follows its route, as resolveRoute() reads it. This layout sits above `[[...slug]]`, so it does not
// receive the path, and asking the request for it (headers, a proxy) would turn every prerendered page into a dynamic
// one. The browser knows the path: this script runs while the HTML is parsed, before the first paint and before React,
// and corrects the attribute (suppressHydrationWarning tells React to keep it). Links between pages are full loads, so
// it runs on each. The prerendered file itself still says "en": only a root layout below `[[...slug]]` could change that.
// "/es" is a bare prefix here because it is one in resolveRoute(): any path that starts so gets the Spanish page.
const spanishOutsideEs = allLocalizedPaths().filter((path) => !path.startsWith("/es") && resolveRoute(path).locale === "es");
const langScript = `(function(){var p=location.pathname.replace(/\\/+$/,"")||"/";if(p.indexOf("/es")===0||${JSON.stringify(spanishOutsideEs)}.indexOf(p)>=0)document.documentElement.lang="es"})()`;

export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <SiteDocument lang="en" langScript={langScript}>
      {children}
    </SiteDocument>
  );
}
