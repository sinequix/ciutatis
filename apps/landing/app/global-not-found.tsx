import type { Metadata } from "next";
import { langScript } from "../lib/routes";
import { NotFoundView } from "./NotFoundView";
import { SiteDocument } from "./SiteDocument";
import "./globals.css";

export const metadata: Metadata = {
  title: "Página no encontrada",
  description: "Esta dirección no existe en Ciutatis. / This address does not exist on Ciutatis.",
  robots: { index: false, follow: false },
};

export default function GlobalNotFound() {
  return (
    <SiteDocument lang="es" langScript={langScript()}>
      <NotFoundView />
    </SiteDocument>
  );
}
