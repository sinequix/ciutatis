import { PublicPage, pathFromPrefixedSlug, publicPageMetadata } from "../../../PublicPage";

export function generateStaticParams() {
  return [{ slug: [] }];
}

export async function generateMetadata({ params }: { params: Promise<{ slug?: string[] }> }) {
  return publicPageMetadata(pathFromPrefixedSlug("/portal", (await params).slug));
}

export default async function EnglishPortalPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  return <PublicPage path={pathFromPrefixedSlug("/portal", (await params).slug)} locale="en" />;
}
