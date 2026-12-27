import type { ReactNode } from "react";
import { langScript } from "../../lib/routes";
import { SiteDocument, siteMetadata, siteViewport } from "../SiteDocument";

export const metadata = siteMetadata;
export const viewport = siteViewport;

// Spanish public pages, the paused admin shell, and this layout's not-found view.
// English public addresses live under the `(en)` root layout, which writes `lang="en"`
// on the server. The script stays for `/admin`, which is written in English and still
// sits in this layout, and as a correction if a document is read with the wrong `lang`.
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <SiteDocument lang="es" langScript={langScript()}>
      {children}
    </SiteDocument>
  );
}
