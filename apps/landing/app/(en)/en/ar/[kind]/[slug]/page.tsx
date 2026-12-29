import type { GeoSearchParams } from "../../../../../../lib/geo-canonical";
import { PublicPage, publicPageMetadata } from "../../../../../PublicPage";

function geoPathFromParams(kind: string, slug: string): string {
  return `/en/ar/${kind}/${slug}`;
}

export function generateStaticParams() {
  return [{ kind: "municipio", slug: "7000-tandil" }];
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string; slug: string }>;
  searchParams: Promise<GeoSearchParams>;
}) {
  const { kind, slug } = await params;
  return publicPageMetadata(geoPathFromParams(kind, slug), await searchParams);
}

export default async function EnglishArgentineGeoPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string; slug: string }>;
  searchParams: Promise<GeoSearchParams>;
}) {
  const { kind, slug } = await params;
  return <PublicPage path={geoPathFromParams(kind, slug)} locale="en" searchParams={await searchParams} />;
}
