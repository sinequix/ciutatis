import AdminConsole from "../AdminConsole";

export const metadata = { title: "Consola de administración", robots: { index: false, follow: false } };

export default async function AdminPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  return <AdminConsole startOnAuth={slug?.[0] === "auth"} />;
}
