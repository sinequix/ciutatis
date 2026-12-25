import type { ReactNode } from "react";
import { SiteDocument, siteMetadata, siteViewport } from "../SiteDocument";

export const metadata = siteMetadata;
export const viewport = siteViewport;

/**
 * The pages that are only in English and are made on each request. Their HTML says so from the server, for who
 * does not run the script of `(site)`, whose document is Spanish.
 */
export default function EnglishLayout({ children }: { children: ReactNode }) {
  return <SiteDocument lang="en">{children}</SiteDocument>;
}
