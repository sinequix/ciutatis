import { allLocalizedPaths } from "../../../../lib/routes";
import type { GeoSearchParams } from "../../../../lib/geo-canonical";
import { PublicPage, pathFromPrefixedSlug, publicPageMetadata } from "../../../PublicPage";

export function generateStaticParams() {
  const paths = [...allLocalizedPaths().filter((path) => path === "/en" || path.startsWith("/en/")), "/en/ar/municipio/7000-tandil"];
  return paths.map((path) => ({ slug: path === "/en" ? [] : path.slice("/en/".length).split("/") }));
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<GeoSearchParams>;
}) {
  return publicPageMetadata(pathFromPrefixedSlug("/en", (await params).slug), await searchParams);
}

export default async function EnglishPrefixedPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<GeoSearchParams>;
}) {
  return (
    <PublicPage
      path={pathFromPrefixedSlug("/en", (await params).slug)}
      locale="en"
      searchParams={await searchParams}
    />
  );
}
