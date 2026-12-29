import type { ReactNode } from "react";

// Native Next.js shell for /admin. Phase 1 reads the current session and the public
// operational lists. The legacy Vite SPA under src/admin is not mounted: it still
// depends on ?raw and import.meta.glob, which webpack cannot bundle.

export const dynamic = "force-dynamic";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <div className="admin-root">{children}</div>;
}
