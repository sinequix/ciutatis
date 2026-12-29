import { MAIN_CONTENT_ID } from "../lib/a11y";
import { routePath } from "../lib/routes";

const links = [
  { href: routePath("es", "home"), es: "Inicio", en: "Home" },
  { href: routePath("en", "home"), es: "Inicio en inglés", en: "English home" },
  { href: routePath("es", "economy"), es: "Economía", en: "Economy" },
  { href: routePath("en", "economy"), es: "Economía en inglés", en: "Economy in English" },
  { href: routePath("es", "argentina"), es: "Datos cívicos", en: "Civic data" },
  { href: routePath("en", "argentina"), es: "Datos cívicos en inglés", en: "Civic data in English" },
] as const;

export function NotFoundView() {
  return (
    <main id={MAIN_CONTENT_ID} tabIndex={-1} className="mx-auto flex min-h-[70vh] max-w-xl flex-col justify-center gap-8 px-6 py-16">
      <div className="flex flex-col gap-3">
        <p className="text-sm font-medium tracking-wide text-[var(--muted)]">404</p>
        <h1 className="font-serif text-3xl text-[var(--ink)]">Página no encontrada</h1>
        <p className="text-sm text-[var(--muted-strong)]">
          Esta dirección no existe en Ciutatis. Podés volver al inicio, al panel de economía o al mapa de datos cívicos.
        </p>
        <h2 className="font-serif text-2xl text-[var(--ink)]">Page not found</h2>
        <p className="text-sm text-[var(--muted-strong)]">
          This address does not exist on Ciutatis. You can go back to the home page, the economy panel, or the civic data map.
        </p>
      </div>
      <nav aria-label="Páginas útiles / Useful pages" className="flex flex-col gap-3">
        {links.map((link) => (
          <a key={link.href} href={link.href} className="hero-button w-fit">
            {link.es}
            <span className="text-[var(--muted)]"> / {link.en}</span>
          </a>
        ))}
      </nav>
    </main>
  );
}
