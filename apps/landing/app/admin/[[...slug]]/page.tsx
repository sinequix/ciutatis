// The admin panel (src/admin) is a copy of Paperclip's Vite UI and does not
// build under Next's webpack yet (Vite-only imports such as ?raw and
// import.meta.glob). It is paused until it is ported; the public site and the
// API keep working. Restore the previous version of this file to mount it again.
export const metadata = { title: "Panel en pausa", robots: { index: false, follow: false } };

export default function AdminPaused() {
  return (
    <main style={{ maxWidth: 560, margin: "15vh auto", padding: "0 24px", fontFamily: "system-ui, sans-serif", lineHeight: 1.5 }}>
      <h1 style={{ fontSize: 28, marginBottom: 12 }}>Panel en pausa</h1>
      <p>El panel de administración de Ciutatis está en pausa mientras lo actualizamos.</p>
      <p>
        El sitio público sigue funcionando en <a href="https://ciutatis.com">ciutatis.com</a>.
      </p>
    </main>
  );
}
