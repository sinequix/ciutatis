import type { ReportReason } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";

/**
 * The texts of the page of a published panel, which anybody can read. The ones of the person who
 * publishes are in `share-copy.ts`. "Foto"/"snapshot" is what is published: the panel with the
 * numbers it had that day.
 */

const es = {
  // Page and its metadata
  panelLink: "Panel de economía",
  otherLanguage: "English",
  description: (author: string | null, day: string) => `Panel de economía argentina${author ? ` armado por ${author}` : ""}, con datos al ${day}.`,

  // Head
  writtenBy: (role: string | null, organization: string | null) => (role && organization ? `${role} en ${organization}, según su perfil` : `${role ?? organization}, según su perfil`),
  publishedOn: (day: string) => `Publicado el ${day}`,
  expiresOn: (day: string) => `Este enlace vence el ${day}.`,
  photo: (day: string) => `Foto con datos al ${day}. Ciutatis publica las series; la selección y los comentarios son de quien armó el panel.`,
  photoStill: "Los números no cambian aunque se publiquen datos nuevos.",
  live: (day: string) => `Estás viendo el mismo panel con datos al ${day}. No es lo que se publicó.`,

  // Actions
  edit: "Abrir y editar mi copia",
  editHint: "No hace falta una cuenta para editar tu copia.",
  today: "Ver con los datos de hoy",
  backToPhoto: "Volver a la foto",
  loadingToday: "Buscando los datos de hoy…",
  todayFailed: "No pudimos traer los datos de hoy. Probá de nuevo.",
  copy: "Copiar enlace",
  copied: "Enlace copiado",
  copyFailed: "No pudimos copiar el enlace. Copialo de la barra del navegador.",

  // Panel
  panel: "Panel",
  loading: "Cargando el panel…",
  loadFailed: "No pudimos cargar los números de este panel.",
  retry: "Reintentar",
  rowsShown: (shown: number, total: number) => `${shown} de ${total} filas.`,
  notInPhoto: "No está en esta foto",
  unofficial: "Este panel usa series que ningún organismo publica. Cada una lleva la marca «no oficial».",

  // Foot
  sources: "Fuentes de esta foto",
  license: "Licencia",
  about: "Sobre esta página",
  aboutText: "La armó una persona con el panel de Ciutatis. No es una publicación oficial ni una recomendación de inversión.",
  aboutInfo: "El botón de información de cada tarjeta dice de dónde sale el número y cómo se calcula.",
  cite: "Para citar",
  citation: (author: string | null, title: string, day: string, url: string) => `${author ? `${author}. ` : ""}«${title}». Datos al ${day}. Ciutatis, ${url}`,

  // Report
  report: "Denunciar este panel",
  reportTitle: "Denunciar este panel",
  reportText: "Elegí qué problema tiene. Guardamos el motivo y una marca de tu conexión o de tu cuenta, para no contar dos veces la misma denuncia. En la denuncia no quedan tu nombre, tu email ni tu dirección IP.",
  reasons: {
    false: "Dice algo falso o confunde",
    impersonation: "Se hace pasar por otra persona u organismo",
    offensive: "Es ofensivo o ataca a alguien",
    spam: "Es publicidad o spam",
    other: "Otro problema",
  } satisfies Record<ReportReason, string>,
  send: "Enviar",
  sending: "Enviando…",
  cancel: "Cancelar",
  close: "Cerrar",
  reported: "Gracias. Recibimos la denuncia.",
  reportWait: "Enviaste varias denuncias seguidas. Probá de nuevo en unos minutos.",
  reportUnsure: "No pudimos comprobar si entraste con una cuenta, así que no guardamos la denuncia. Probá de nuevo en unos minutos.",
  reportFailed: "No pudimos enviar la denuncia. Probá de nuevo.",

  // Not there
  gone: "Este panel ya no está publicado",
  goneText: "Los datos siguen en el panel de economía, con sus fuentes.",
  hidden: "Este panel está en revisión",
  hiddenText: "Lo denunciaron y lo tenemos que mirar. Los datos siguen en el panel de economía, con sus fuentes.",
  unavailable: "No pudimos abrir este panel",
  unavailableText: "Puede ser un problema de conexión o nuestro. Probá de nuevo en un rato.",
  toPanel: "Ir al panel de economía",
};

export type SharedCopy = typeof es;

const en: SharedCopy = {
  panelLink: "Economy panel",
  otherLanguage: "Español",
  description: (author, day) => `A panel on the Argentine economy${author ? ` put together by ${author}` : ""}, with data to ${day}.`,

  writtenBy: (role, organization) => (role && organization ? `${role} at ${organization}, according to their profile` : `${role ?? organization}, according to their profile`),
  publishedOn: (day) => `Published on ${day}`,
  expiresOn: (day) => `This link expires on ${day}.`,
  photo: (day) => `Snapshot with data to ${day}. Ciutatis publishes the series; the selection and the comments belong to the person who put the panel together.`,
  photoStill: "The numbers do not change when new data is published.",
  live: (day) => `You are viewing the same panel with data to ${day}. This is not what was published.`,

  edit: "Open and edit my copy",
  editHint: "You do not need an account to edit your copy.",
  today: "View with today's data",
  backToPhoto: "Back to the snapshot",
  loadingToday: "Getting today's data…",
  todayFailed: "We could not get today's data. Try again.",
  copy: "Copy link",
  copied: "Link copied",
  copyFailed: "We could not copy the link. Copy it from the address bar.",

  panel: "Panel",
  loading: "Loading the panel…",
  loadFailed: "We could not load the numbers of this panel.",
  retry: "Try again",
  rowsShown: (shown, total) => `${shown} of ${total} rows.`,
  notInPhoto: "Not in this snapshot",
  unofficial: "This panel uses series that no public body publishes. Each one is marked “unofficial”.",

  sources: "Sources of this snapshot",
  license: "Licence",
  about: "About this page",
  aboutText: "A person put it together with the Ciutatis panel. It is not an official publication or investment advice.",
  aboutInfo: "The information button on each card says where the number comes from and how it is calculated.",
  cite: "To cite it",
  citation: (author, title, day, url) => `${author ? `${author}. ` : ""}“${title}”. Data to ${day}. Ciutatis, ${url}`,

  report: "Report this panel",
  reportTitle: "Report this panel",
  reportText: "Choose what is wrong with it. We store the reason and a mark of your connection or of your account, so the same report is not counted twice. The report does not keep your name, your email or your IP address.",
  reasons: {
    false: "It says something false or misleading",
    impersonation: "It pretends to be another person or body",
    offensive: "It is offensive or attacks somebody",
    spam: "It is advertising or spam",
    other: "Another problem",
  },
  send: "Send",
  sending: "Sending…",
  cancel: "Cancel",
  close: "Close",
  reported: "Thank you. We received the report.",
  reportWait: "You sent several reports in a row. Try again in a few minutes.",
  reportUnsure: "We could not check whether you are signed in, so we did not keep the report. Try again in a few minutes.",
  reportFailed: "We could not send the report. Try again.",

  gone: "This panel is no longer published",
  goneText: "The data is still in the economy panel, with its sources.",
  hidden: "This panel is under review",
  hiddenText: "It was reported and we have to look at it. The data is still in the economy panel, with its sources.",
  unavailable: "We could not open this panel",
  unavailableText: "It may be a connection problem or a fault of ours. Try again in a while.",
  toPanel: "Go to the economy panel",
};

export const SHARED_COPY: Record<Locale, SharedCopy> = { es, en };

const DAY_IN_ARGENTINA = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" });
const LONG_DAY: Record<Locale, Intl.DateTimeFormat> = {
  es: new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }),
  en: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }),
};

/** A date of the data (`2026-12-18`) or a moment of the account, in words. The server and the browser write the same one: the day is Argentina's, wherever it is read. */
export function sharedDay(value: string, locale: Locale): string {
  const moment = new Date(value);
  if (Number.isNaN(moment.getTime())) return "";
  const day = value.length === 10 ? value : DAY_IN_ARGENTINA.format(moment);
  return LONG_DAY[locale].format(new Date(`${day}T00:00:00Z`));
}
