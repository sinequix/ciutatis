import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { routePath, sharePath, type Locale } from "../../lib/routes";
import { readSharedOnServer } from "../../lib/shared-server";
import { SITE_NAME, SITE_URL } from "../../lib/site-meta";
import SharedPanel from "./SharedPanel";
import { SharedFrame, SharedMissing } from "./SharedFrame";
import { SHARED_COPY, sharedDay } from "./shared-copy";

/** The two routes of a published panel, `/es/economia/p/<id>` and `/economy/p/<id>`. Only the language changes. */

export type SharedParams = Promise<{ id: string }>;

/**
 * What a network shows of the link. There is no image: the site has none for a panel yet, and a generic one
 * would say nothing of it. It is not indexed in any case: it is what a person wrote, and not the site.
 */
export async function sharedMetadata(locale: Locale, params: SharedParams): Promise<Metadata> {
  const { id } = await params;
  const t = SHARED_COPY[locale];
  const robots = { index: false, follow: false };
  const answer = await readSharedOnServer(id);
  if (!answer?.ok) {
    // The defaults of the site are about the site. Here they would be the description of a panel nobody can read.
    const title = answer?.problem === "gone" ? t.gone : answer?.problem === "hidden" ? t.hidden : t.panelLink;
    return { robots, title, description: t.goneText, alternates: { canonical: null }, openGraph: { siteName: SITE_NAME, title, description: t.goneText }, twitter: { card: "summary", title, description: t.goneText } };
  }
  const { shared } = answer;
  const description = shared.note || t.description(shared.author?.displayName ?? null, sharedDay(shared.vintage, locale));
  // The address of the language it was written in. The other one is the same panel with our words translated.
  const canonical = sharePath(shared.locale, id);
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
      locale: shared.locale === "es" ? "es_ES" : "en_US",
      publishedTime: shared.publishedAt,
    },
    twitter: { card: "summary", title: shared.title, description },
  };
}

export async function SharedPage({ locale, params }: { locale: Locale; params: SharedParams }) {
  const { id } = await params;
  const answer = await readSharedOnServer(id);
  // Next cannot answer 410 from a page. The API does, and here it is a 404 that says what happened.
  if (answer && !answer.ok && answer.problem === "gone") notFound();
  return <SharedPanel id={id} locale={locale} initial={answer} />;
}

export function SharedNotFound({ locale }: { locale: Locale }) {
  return (
    <SharedFrame locale={locale} other={routePath(locale === "es" ? "en" : "es", "economy")}>
      <SharedMissing locale={locale} which="gone" />
    </SharedFrame>
  );
}
