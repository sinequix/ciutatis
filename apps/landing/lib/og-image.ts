import { geoPath, resolveRoute, routePath, type Locale, type PublicRoute } from "./routes";

export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_PATH = "/og";
export const OG_IMAGE_FALLBACK_PATH = "/og.png";
export const OG_IMAGE_CACHE_CONTROL = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";

const SITE_URL = "https://ciutatis.com";
const SITE_NAME = "Ciutatis";
const TITLE_MAX = 90;
const SUBTITLE_MAX = 160;
const PATH_MAX = 180;

export type OgCard = {
  locale: Locale;
  path: string;
  title: string;
  subtitle: string;
  kicker: string;
};

const KICKER: Record<Exclude<PublicRoute, "region">, Record<Locale, string>> = {
  home: { es: "GovOps y datos públicos", en: "GovOps and public data" },
  govops: { es: "GovOps", en: "GovOps" },
  scrutiny: { es: "Escrutinio público", en: "Public scrutiny" },
  explore: { es: "Mapa cívico", en: "Civic map" },
  portal: { es: "Portal público", en: "Public portal" },
  collaborate: { es: "Colaborá", en: "Collaborate" },
  argentina: { es: "Argentina", en: "Argentina" },
  economy: { es: "Economía", en: "Economy" },
  account: { es: "Cuenta", en: "Account" },
};

const FALLBACK_TITLE: Record<Exclude<PublicRoute, "region">, Record<Locale, string>> = {
  home: {
    es: "Plataforma GovOps de código abierto y datos públicos de Argentina",
    en: "Open source GovOps platform and public data for Argentina",
  },
  govops: { es: "GovOps — operá, goberná y automatizá instituciones públicas", en: "GovOps — operate, govern, and automate public institutions" },
  scrutiny: { es: "Escrutinio Público — explorá datos públicos del gobierno", en: "Public Scrutiny — explore public government data" },
  explore: { es: "Explorá — mapa cívico de instituciones y lugares", en: "Explore — civic map of institutions and places" },
  portal: { es: "Portal Público — trabajá con tu gobierno", en: "Public Portal — work with your government" },
  collaborate: { es: "Colaborá — aportá documentos públicos", en: "Collaborate — contribute public documents" },
  argentina: {
    es: "Argentina — mapa cívico de provincias, municipios y localidades",
    en: "Argentina — civic map of provinces, municipios and localities",
  },
  economy: {
    es: "Economía — series argentinas publicadas, con la definición al lado del número",
    en: "Economy — published Argentine series, with the definition beside the number",
  },
  account: { es: "Tu cuenta", en: "Your account" },
};

const FALLBACK_SUBTITLE: Record<Locale, string> = {
  es: "Datos públicos, mapa cívico y un portal para trabajar con tu gobierno.",
  en: "Public data, a civic map, and a portal to work with your government.",
};

const REGION_KICKER: Record<Locale, string> = { es: "Jurisdicción", en: "Jurisdiction" };

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function clip(value: string, max: number): string {
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function wrapOgLines(value: string, maxChars: number, maxLines: number): string[] {
  const words = clip(value, maxChars * maxLines).split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word;
    if (lines.length === maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1] ?? "";
    lines[maxLines - 1] = last.endsWith("…") ? last : `${last.replace(/[.,;:]+$/, "")}…`;
  }
  return lines;
}

function firstSentence(value: string): string {
  const clean = clip(value, SUBTITLE_MAX);
  const match = clean.match(/^(.+?[.!?])(?:\s|$)/);
  return match?.[1] ?? clean;
}

function kickerFor(locale: Locale, route: PublicRoute): string {
  if (route === "region") return REGION_KICKER[locale];
  return KICKER[route][locale];
}

function defaultCard(path: string): OgCard {
  const state = resolveRoute(path);
  if (state.route === "region") {
    const slug = (state.regionPath ?? path).split("/").filter(Boolean).at(-1) ?? "lugar";
    const name = slug.replace(/^\d+-/, "").replace(/-/g, " ");
    const title = name.replace(/\b\w/g, (letter) => letter.toUpperCase());
    return {
      locale: state.locale,
      path: geoPath(state.locale, state.regionPath ?? path),
      title,
      subtitle:
        state.locale === "es"
          ? "Límites, jerarquía y datos cívicos abiertos en Ciutatis."
          : "Boundaries, hierarchy, and open civic data on Ciutatis.",
      kicker: REGION_KICKER[state.locale],
    };
  }
  return {
    locale: state.locale,
    path: routePath(state.locale, state.route),
    title: FALLBACK_TITLE[state.route][state.locale],
    subtitle: FALLBACK_SUBTITLE[state.locale],
    kicker: kickerFor(state.locale, state.route),
  };
}

export function ogCardFromSearch(search: URLSearchParams): OgCard {
  const rawPath = clip(search.get("path") || "/", PATH_MAX) || "/";
  const path = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const fallback = defaultCard(path);
  const locale = search.get("locale") === "en" || search.get("locale") === "es" ? (search.get("locale") as Locale) : fallback.locale;
  const title = clip(search.get("title") || fallback.title, TITLE_MAX) || fallback.title;
  const subtitle = clip(search.get("subtitle") || fallback.subtitle, SUBTITLE_MAX) || fallback.subtitle;
  const kicker = clip(search.get("kicker") || fallback.kicker, 40) || fallback.kicker;
  return { locale, path: fallback.path, title, subtitle, kicker };
}

export function ogCardForRoute(locale: Locale, route: Exclude<PublicRoute, "region">, title: string, description: string): OgCard {
  return {
    locale,
    path: routePath(locale, route),
    title: clip(title, TITLE_MAX),
    subtitle: firstSentence(description),
    kicker: kickerFor(locale, route),
  };
}

export function ogCardForPath(path: string, title: string, description: string, kicker?: string): OgCard {
  const state = resolveRoute(path);
  return {
    locale: state.locale,
    path,
    title: clip(title, TITLE_MAX),
    subtitle: firstSentence(description),
    kicker: clip(kicker || kickerFor(state.locale, state.route), 40),
  };
}

export function ogImageUrl(card: OgCard): string {
  const params = new URLSearchParams({
    path: card.path,
    locale: card.locale,
    title: card.title,
    subtitle: card.subtitle,
    kicker: card.kicker,
  });
  return `${SITE_URL}${OG_IMAGE_PATH}?${params.toString()}`;
}

export function ogFallbackImageUrl(): string {
  return `${SITE_URL}${OG_IMAGE_FALLBACK_PATH}`;
}

export function renderOgSvg(card: OgCard): string {
  const titleLines = wrapOgLines(card.title, 28, 3);
  const subtitleLines = wrapOgLines(card.subtitle, 52, 3);
  const titleSvg = titleLines
    .map(
      (line, index) =>
        `<text x="88" y="${250 + index * 68}" fill="#1c1917" font-family="Georgia, 'Times New Roman', serif" font-size="56" font-weight="500">${escapeXml(line)}</text>`,
    )
    .join("");
  const subtitleStart = 250 + titleLines.length * 68 + 28;
  const subtitleSvg = subtitleLines
    .map(
      (line, index) =>
        `<text x="88" y="${subtitleStart + index * 36}" fill="#57534e" font-family="Inter, system-ui, sans-serif" font-size="26">${escapeXml(line)}</text>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_IMAGE_WIDTH}" height="${OG_IMAGE_HEIGHT}" viewBox="0 0 ${OG_IMAGE_WIDTH} ${OG_IMAGE_HEIGHT}" role="img" aria-label="${escapeXml(card.title)}">
  <rect width="${OG_IMAGE_WIDTH}" height="${OG_IMAGE_HEIGHT}" fill="#fdfcfb"/>
  <rect width="18" height="${OG_IMAGE_HEIGHT}" fill="#b39b56"/>
  <rect x="18" y="0" width="${OG_IMAGE_WIDTH - 18}" height="10" fill="#e2dabc"/>
  <text x="88" y="92" fill="#b39b56" font-family="Inter, system-ui, sans-serif" font-size="22" font-weight="600" letter-spacing="3">${escapeXml(SITE_NAME.toUpperCase())}</text>
  <text x="88" y="138" fill="#78716c" font-family="Inter, system-ui, sans-serif" font-size="22">${escapeXml(card.kicker)}</text>
  ${titleSvg}
  ${subtitleSvg}
  <text x="88" y="580" fill="#78716c" font-family="Inter, system-ui, sans-serif" font-size="22">${escapeXml(card.path)}</text>
  <text x="1112" y="580" text-anchor="end" fill="#78716c" font-family="Inter, system-ui, sans-serif" font-size="22">ciutatis.com</text>
</svg>
`;
}

export function ogImageHeaders(contentType: string): HeadersInit {
  return {
    "Content-Type": contentType,
    "Cache-Control": OG_IMAGE_CACHE_CONTROL,
    "X-Content-Type-Options": "nosniff",
  };
}

export function ogSvgResponse(url: URL): Response {
  const card = ogCardFromSearch(url.searchParams);
  return new Response(renderOgSvg(card), {
    status: 200,
    headers: ogImageHeaders("image/svg+xml; charset=utf-8"),
  });
}

export function ogFallbackRedirect(): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: OG_IMAGE_FALLBACK_PATH,
      "Cache-Control": OG_IMAGE_CACHE_CONTROL,
    },
  });
}

