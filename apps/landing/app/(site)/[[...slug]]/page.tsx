import { allLocalizedPaths, resolveRoute } from "../../../lib/routes";
import { PublicPage, pathFromSlug, publicPageMetadata } from "../../PublicPage";

function slugFor(path: string): string[] {
  return path.split("/").filter(Boolean);
}

// SSG params: Spanish localized paths from the route registry, plus a couple of
// representative region pages. English addresses live under the `(en)` root layout.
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

export async function generateMetadata({ params }: { params: Promise<{ slug?: string[] }> }) {
  return publicPageMetadata(pathFromSlug((await params).slug));
}

export default async function PublicCatchAllPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  return <PublicPage path={pathFromSlug((await params).slug)} locale="es" />;
}
