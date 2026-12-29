import { EmbedPage, embedMetadata } from "../../../../economy/embed-page";

export const generateMetadata = () => embedMetadata("es");

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <EmbedPage locale="es" searchParams={await searchParams} />;
}
