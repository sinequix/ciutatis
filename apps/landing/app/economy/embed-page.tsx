import type { Metadata } from "next";
import type { Locale } from "../../lib/routes";
import { SITE_NAME } from "../../lib/site-meta";
import EconomyEmbed from "./EconomyEmbed";
import { embedPath } from "./embed";

const TITLE = {
  es: "Serie económica embebible",
  en: "Embeddable economy series",
} as const;

const DESCRIPTION = {
  es: "Gráfico mínimo de una serie publicada, para incrustar en un medio o un blog.",
  en: "A minimal chart of one published series, for a news site or a blog.",
} as const;

type Search = Record<string, string | string[] | undefined>;

export function searchFromParams(params: Search): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query.set(key, value);
    else if (Array.isArray(value) && value[0]) query.set(key, value[0]);
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}

export function embedMetadata(locale: Locale): Metadata {
  const title = TITLE[locale];
  return {
    title,
    description: DESCRIPTION[locale],
    robots: { index: false, follow: false },
    alternates: { canonical: embedPath(locale) },
    openGraph: { siteName: SITE_NAME, title, description: DESCRIPTION[locale] },
  };
}

export function EmbedPage({ locale, searchParams }: { locale: Locale; searchParams: Search }) {
  return <EconomyEmbed locale={locale} search={searchFromParams(searchParams)} />;
}
