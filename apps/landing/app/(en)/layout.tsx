import type { ReactNode } from "react";
import { SiteDocument, siteMetadata, siteViewport } from "../SiteDocument";

export const metadata = siteMetadata;
export const viewport = siteViewport;

/**
 * English public pages, including the ones whose address has no /en prefix
 * (`/economy`, `/govops`, `/portal`, …) and the published panel under `/economy/p`.
 * Their HTML says `lang="en"` from the server.
 */
export default function EnglishLayout({ children }: { children: ReactNode }) {
  return <SiteDocument lang="en">{children}</SiteDocument>;
}
