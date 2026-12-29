import { allLocalizedPaths, resolveRoute } from "../../../lib/routes";
import type { GeoSearchParams } from "../../../lib/geo-canonical";
import { PublicPage, pathFromSlug, publicPageMetadata } from "../../PublicPage";

function slugFor(path: string): string[] {
  return path.split("/").filter(Boolean);
}

const staticSlugs: string[][] = [
  ...allLocalizedPaths()
    .filter((path) => resolveRoute(path).locale === "es")
    .map(slugFor),
  ["ar", "municipio", "7000-tandil"],
  ["us", "municipio", "new-york"],
];

export function generateStaticParams() {
  return staticSlugs.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<GeoSearchParams>;
}) {
  return publicPageMetadata(pathFromSlug((await params).slug), await searchParams);
}

export default async function PublicCatchAllPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<GeoSearchParams>;
}) {
  return <PublicPage path={pathFromSlug((await params).slug)} locale="es" searchParams={await searchParams} />;
}
