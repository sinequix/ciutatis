import { allLocalizedPaths, resolveRoute } from "../../../lib/routes";
import { PublicPage, pathFromSlug, publicPageMetadata } from "../../PublicPage";

function slugFor(path: string): string[] {
  return path.split("/").filter(Boolean);
}

const staticSlugs: string[][] = [
  ...allLocalizedPaths()
    .filter((path) => resolveRoute(path).locale === "es")
    .map(slugFor),
  ["us", "municipio", "new-york"],
];

export function generateStaticParams() {
  return staticSlugs.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug?: string[] }> }) {
  return publicPageMetadata(pathFromSlug((await params).slug));
}

export default async function PublicCatchAllPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  return <PublicPage path={pathFromSlug((await params).slug)} locale="es" />;
}
