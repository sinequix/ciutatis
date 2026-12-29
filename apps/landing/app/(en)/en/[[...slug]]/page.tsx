import { allLocalizedPaths } from "../../../../lib/routes";
import { PublicPage, pathFromPrefixedSlug, publicPageMetadata } from "../../../PublicPage";

export function generateStaticParams() {
  const paths = [...allLocalizedPaths().filter((path) => path === "/en" || path.startsWith("/en/")), "/en/ar/municipio/7000-tandil"];
  return paths.map((path) => ({ slug: path === "/en" ? [] : path.slice("/en/".length).split("/") }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug?: string[] }> }) {
  return publicPageMetadata(pathFromPrefixedSlug("/en", (await params).slug));
}

export default async function EnglishPrefixedPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  return <PublicPage path={pathFromPrefixedSlug("/en", (await params).slug)} locale="en" />;
}
