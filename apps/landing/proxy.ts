import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { LEGACY_REDIRECTS, htmlLang, isPublicPath } from "./lib/routes";

const LEGACY_SOURCES = new Set(LEGACY_REDIRECTS.flatMap((item) => item.sources));

function notFoundHtml(lang: "en" | "es"): string {
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
  <meta name="robots" content="noindex, nofollow"/>
  <title>Página no encontrada · Ciutatis</title>
  <meta name="description" content="Esta dirección no existe en Ciutatis. / This address does not exist on Ciutatis."/>
  <style>
    :root { color-scheme: light; --page:#fdfcfb; --ink:#1c1917; --muted:#78716c; --muted-strong:#57534e; --accent-soft:#e2dabc; }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; background:var(--page); color:var(--ink); font-family: Inter, system-ui, sans-serif; }
    a { color: inherit; text-decoration: none; }
    main { margin: 0 auto; max-width: 36rem; min-height: 70vh; display:flex; flex-direction:column; justify-content:center; gap:2rem; padding:4rem 1.5rem; }
    h1,h2 { font-family: Georgia, serif; font-weight: 500; margin: 0; }
    h1 { font-size: 1.875rem; }
    h2 { font-size: 1.5rem; }
    p { margin: 0; color: var(--muted-strong); font-size: 0.875rem; line-height: 1.5; }
    .kicker { color: var(--muted); font-size: 0.875rem; font-weight: 500; letter-spacing: 0.04em; }
    nav { display:flex; flex-direction:column; gap:0.75rem; }
    nav a { display:inline-flex; width:fit-content; border:1px solid rgba(28,25,23,0.16); border-radius:999px; padding:0.55rem 1rem; }
    nav span { color: var(--muted); }
  </style>
</head>
<body>
  <main>
    <div>
      <p class="kicker">404</p>
      <h1>Página no encontrada</h1>
      <p>Esta dirección no existe en Ciutatis. Podés volver al inicio, al panel de economía o al mapa de datos cívicos.</p>
      <h2>Page not found</h2>
      <p>This address does not exist on Ciutatis. You can go back to the home page, the economy panel, or the civic data map.</p>
    </div>
    <nav aria-label="Páginas útiles / Useful pages">
      <a href="/">Inicio <span>/ Home</span></a>
      <a href="/en">Inicio en inglés <span>/ English home</span></a>
      <a href="/es/economia">Economía <span>/ Economy</span></a>
      <a href="/economy">Economía en inglés <span>/ Economy in English</span></a>
      <a href="/ar">Datos cívicos <span>/ Civic data</span></a>
      <a href="/en/ar">Datos cívicos en inglés <span>/ Civic data in English</span></a>
    </nav>
  </main>
</body>
</html>`;
}

function normalize(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

function passesThrough(pathname: string): boolean {
  const path = normalize(pathname);
  if (path.startsWith("/_next") || path.startsWith("/api") || path.startsWith("/admin") || path.startsWith("/monitoring")) return true;
  if (path === "/og") return true;
  if (path.startsWith("/economy/p/") || path.startsWith("/es/economia/p/") || path.startsWith("/en/economy/p/")) return true;
  if (path === "/economy/embed" || path === "/es/economia/embed" || path === "/en/economy/embed") return true;
  if (path.includes(".")) return true;
  if (LEGACY_SOURCES.has(path)) return true;
  return isPublicPath(path);
}

export function proxy(request: NextRequest) {
  if (request.nextUrl.hostname === "admin.ciutatis.com") return NextResponse.next();
  if (passesThrough(request.nextUrl.pathname)) return NextResponse.next();
  return new NextResponse(notFoundHtml(htmlLang(request.nextUrl.pathname)), {
    status: 404,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-robots-tag": "noindex, nofollow",
      "cache-control": "no-store",
    },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
