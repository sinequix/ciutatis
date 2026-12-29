import type { Metadata } from "next";
import { sharePath, type Locale } from "../../lib/routes";
import { readSharedOnServer } from "../../lib/shared-server";
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, ogCardForPath, ogFallbackImageUrl, ogImageUrl } from "../../lib/og-image";
import { OG_LOCALE, SITE_NAME, SITE_URL } from "../../lib/site-meta";
import SharedPanel from "./SharedPanel";
import { SHARED_COPY, sharedDay } from "./shared-copy";

/** The two routes of a published panel, `/es/economia/p/<id>` and `/economy/p/<id>`. Only the language changes. */

export type SharedParams = Promise<{ id: string }>;

/**
 * What a network shows of the link. The card uses the panel title. It is not indexed: it is what a person
 * wrote, and not the site.
 */
export async function sharedMetadata(locale: Locale, params: SharedParams): Promise<Metadata> {
  const { id } = await params;
  const t = SHARED_COPY[locale];
  const robots = { index: false, follow: false };
  const answer = await readSharedOnServer(id);
  if (!answer?.ok) {
    // The defaults of the site are about the site. Here they would be the description of a panel nobody can read.
    const title = answer?.problem === "gone" ? t.gone : answer?.problem === "hidden" ? t.hidden : t.panelLink;
    const card = ogCardForPath(sharePath(locale, id), title, t.goneText);
    const images = [
      { url: ogImageUrl(card), width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: title, type: "image/png" },
      { url: ogFallbackImageUrl(), width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: SITE_NAME, type: "image/png" },
    ];
    return {
      robots,
      title,
      description: t.goneText,
      alternates: { canonical: null },
      openGraph: { siteName: SITE_NAME, title, description: t.goneText, images },
      twitter: { card: "summary_large_image", title, description: t.goneText, images: [ogImageUrl(card), ogFallbackImageUrl()] },
    };
  }
  const { shared } = answer;
  const description = shared.note || t.description(shared.author?.displayName ?? null, sharedDay(shared.vintage, locale));
  // The address of the language it was written in. The other one is the same panel with our words translated.
  const canonical = sharePath(shared.locale, id);
  const card = ogCardForPath(canonical, shared.title, description);
  const images = [
    { url: ogImageUrl(card), width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: shared.title, type: "image/png" },
    { url: ogFallbackImageUrl(), width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: SITE_NAME, type: "image/png" },
  ];
  return {
    robots,
    title: shared.title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "article",
      siteName: SITE_NAME,
      url: `${SITE_URL}${canonical}`,
      title: shared.title,
      description,
      locale: OG_LOCALE[shared.locale],
      publishedTime: shared.publishedAt,
      images,
    },
    twitter: { card: "summary_large_image", title: shared.title, description, images: [ogImageUrl(card), ogFallbackImageUrl()] },
  };
}

export async function SharedPage({ locale, params }: { locale: Locale; params: SharedParams }) {
  const { id } = await params;
  const answer = await readSharedOnServer(id);
  // A link that is gone is a page that says so, with status 200. `notFound()` would answer 404, but Next sends
  // that with an empty document that only a script fills: no words, no `lang` and the title of the site. The
  // API answers 404 and 410, and `sharedMetadata` keeps the page out of the indexes.
  return <SharedPanel id={id} locale={locale} initial={answer} />;
}
