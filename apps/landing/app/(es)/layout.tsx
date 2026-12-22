import type { ReactNode } from "react";
import { SiteDocument, siteMetadata, siteViewport } from "../SiteDocument";

export const metadata = siteMetadata;
export const viewport = siteViewport;

/** The pages that are only in Spanish. Their HTML says so from the server, for who does not run the script of `(site)`. */
export default function SpanishLayout({ children }: { children: ReactNode }) {
  return <SiteDocument lang="es">{children}</SiteDocument>;
}
