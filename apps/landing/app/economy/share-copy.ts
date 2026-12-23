import { MAX_LIVE_SHARES, MAX_SHARES_PER_DAY, type LeftOut } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import type { ShareFailure, ShareSummary } from "./share-api";

/**
 * The texts of publishing a panel. "Publicar" is putting it at an address anybody can open, and a "foto"/"snapshot"
 * is what is there: it does not change. The texts of that page are in `shared-copy.ts`.
 */

const es = {
  share: "Compartir",
  title: "Compartir este panel",
  close: "Cerrar",
  cancel: "Cancelar",
  save: "Guardar",
  retry: "Reintentar",
  loading: "Cargando…",

  // Before there is something to publish
  signIn: "Ingresá para publicar este panel con un enlace. Lo que armaste no se pierde al ingresar.",
  first: "Se publica un panel guardado en tu cuenta, y este todavía no lo está.",
  firstChanges: "Este panel tiene cambios sin guardar, y se publica lo que está guardado.",
  saveFirst: "Guardar y seguir",
  saving: "Guardando…",

  // An account without a confirmed email
  unverified: "Para publicar hace falta que tu email esté confirmado. Así hay alguien que responde por lo que se publica. Tu email nunca se muestra.",
  verified: "Ya lo confirmé",
  stillUnverified: "Tu email todavía no figura como confirmado.",

  // The photo
  photo: (day: string) => `Se publica una foto, con los datos al ${day}. Si después cambiás el panel, la foto no cambia.`,
  titleLabel: "Título público",
  noteLabel: "Nota para quien lo lea (opcional)",
  count: (n: number, max: number) => `${n} de ${max} caracteres`,
  privateNote: "La nota que guardaste con el panel no se publica.",
  expiry: "Vencimiento",
  noExpiry: "No vence",
  days: (n: number) => `En ${n} días`,

  // Who signs
  author: "Tu firma",
  authorFirst: "Elegí el nombre con el que se publica. Puede no ser el de tu cuenta. Tu email nunca se muestra.",
  authorEverywhere: "La firma es la misma en todo lo que publicaste: si la cambiás, cambia en cada página.",
  signsAs: "Firma",
  changeAuthor: "Cambiar",
  displayName: "Nombre público",
  role: "Rol (opcional)",
  organization: "Organización (opcional)",
  handle: "Alias (opcional)",
  handleHint: "De 3 a 30 letras sin acento, números o guion bajo. Queda reservado para vos y por ahora no se muestra.",

  // What stays out
  leftOut: (n: number) => (n === 1 ? "Este widget no va a estar completo en la foto. Tu panel no cambia." : `Estos ${n} widgets no van a estar completos en la foto. Tu panel no cambia.`),
  outTerms: (sources: string) => `No sale: usa datos de ${sources}, y no hay permiso para difundirlos.`,
  outPrivate: "No sale: usa una serie privada.",
  outUndated: "No sale: sus números no tienen una versión con fecha que se pueda guardar.",
  outListed: "No sale: la página publicada tiene su propia lista de fuentes.",
  outRows: (n: number, sources: string) => `Sale sin ${n === 1 ? "un número" : `${n} números`} de ${sources}: no hay permiso para difundirlos.`,
  nothing: "No queda ningún widget para publicar.",
  changed: "La lista de lo que no se puede publicar cambió. Revisala antes de seguir.",
  sources: "otra fuente",

  forever: "Podés retirar el enlace cuando quieras. Lo que otra persona ya copió o publicó en una red no se puede borrar.",
  publish: "Publicar",
  publishing: "Publicando…",

  // Published
  done: "Está publicado",
  doneText: "Cualquiera que tenga este enlace lo puede ver. Los buscadores no lo muestran.",
  link: "Enlace",
  copy: "Copiar enlace",
  copied: "Enlace copiado",
  copyFailed: "No se pudo copiar",
  see: "Ver la página",
  whereToRetire: "Para retirarlo o ponerle vencimiento, andá a Mis publicaciones, dentro de Mis paneles.",

  // Mis publicaciones
  mine: "Mis publicaciones",
  mineText: "Borrar un panel no retira lo que publicaste con él: se retira acá.",
  liveCount: (n: number, max: number) => `${n} de ${max} enlaces publicados`,
  empty: "Todavía no publicaste ningún panel.",
  publishedOn: (day: string) => `Publicado el ${day}`,
  expiresOn: (day: string) => `Vence el ${day}`,
  expiredOn: (day: string) => `Venció el ${day}`,
  status: { live: "Publicado", retired: "Retirado", expired: "Vencido", hidden: "En revisión: nadie lo ve" } as Record<ShareSummary["status"], string>,
  copyNamed: (title: string) => `Copiar el enlace de ${title}`,
  expiryNamed: (title: string) => `Cambiar el vencimiento de ${title}`,
  expiryChange: "Cambiar vencimiento",
  expirySaved: (title: string) => `Cambió el vencimiento de «${title}».`,
  fromToday: (n: number) => `En ${n} días, desde hoy`,
  retire: "Retirar",
  retireNamed: (title: string) => `Retirar ${title}`,
  retireAsk: (title: string) => `¿Retirar «${title}»? El enlace deja de funcionar y no se puede volver a activar.`,
  retired: (title: string) => `Retiraste «${title}». El enlace ya no lo muestra.`,

  failures: {
    offline: "No hay conexión. Probá de nuevo cuando vuelva.",
    timeout: "Tardó demasiado en responder. Probá de nuevo.",
    "signed-out": "Tu sesión terminó. Ingresá de nuevo.",
    "other-person": "En este navegador ahora está abierta otra cuenta. No hicimos lo que pediste.",
    "email-unverified": "Para publicar hace falta que tu email esté confirmado.",
    conflict: "Este panel cambió en otra pestaña.",
    "left-out": "Hay widgets que no se pueden publicar.",
    "not-found": "Eso ya no está en tu cuenta.",
    unreadable: "El panel se guardó con otra versión del sitio y esta no lo puede leer. No publicamos nada.",
    gone: "Ese enlace ya no está publicado.",
    profile: "Falta el nombre con el que se publica.",
    displayName: "El nombre público tiene que tener entre 1 y 60 caracteres.",
    handle: "El alias lleva de 3 a 30 letras sin acento, números o guion bajo.",
    "handle-taken": "Ese alias ya es de otra persona. Elegí otro.",
    role: "El rol puede tener hasta 60 caracteres.",
    organization: "La organización puede tener hasta 80 caracteres.",
    title: "El título público tiene que tener entre 1 y 120 caracteres.",
    note: "La nota puede tener hasta 280 caracteres.",
    address: "Los textos publicados no pueden llevar direcciones web.",
    "reserved-name": "Ese texto usa el nombre de un organismo o de Ciutatis. Escribilo de otra forma.",
    "nothing-to-share": "Ningún widget de este panel se puede publicar.",
    "share-limit": `Llegaste al máximo de ${MAX_LIVE_SHARES} enlaces publicados. Retirá uno para publicar otro.`,
    "share-day-limit": `Llegaste al máximo de ${MAX_SHARES_PER_DAY} publicaciones por día. Probá mañana.`,
    "sharing-unavailable": "Por ahora no se puede publicar. Tu panel sigue guardado.",
    unavailable: "El sitio no responde en este momento. Probá de nuevo en unos minutos.",
    generic: "No se pudo hacer. Probá de nuevo.",
  } as Record<ShareFailure, string>,
  /** No answer came to "Publicar", so nobody knows if it was done. */
  maybeDone: "No llegó la respuesta, y puede haber quedado publicado. Podés apretar Publicar otra vez: si no cambiás nada, no se publica dos veces. Si vas a cambiar algo, fijate antes en Mis publicaciones.",
  /** A text of the panel itself, which the dialog does not have a box for. */
  addressInPanel: "Hay textos del panel con una dirección web, y lo publicado no puede llevarlas. Sacalas, guardá el panel y probá de nuevo.",
  nameInText: "Ese texto parece firmado por un organismo o por Ciutatis. Para nombrar la fuente, escribí “según el INDEC” y no “por el INDEC”.",
  nameInPanel: "Hay textos del panel que son solo el nombre de un organismo o de Ciutatis, y parecen una firma. Agregales qué muestran, como “Reservas del BCRA”, guardá el panel y probá de nuevo.",
  /** One of those texts, and its widget when the text is not its title. */
  textIn: (text: string, widget: string | null) => (widget ? `«${text}», en ${widget}` : `«${text}»`),
  /** The texts the list does not show. */
  moreTexts: (count: number) => (count === 1 ? "y 1 texto más" : `y ${count} textos más`),
};

export type ShareCopy = typeof es;

const en: ShareCopy = {
  share: "Share",
  title: "Share this panel",
  close: "Close",
  cancel: "Cancel",
  save: "Save",
  retry: "Try again",
  loading: "Loading…",

  signIn: "Sign in to publish this panel with a link. Signing in does not lose what you built.",
  first: "A panel has to be saved to your account to be published, and this one is not yet.",
  firstChanges: "This panel has unsaved changes, and what gets published is what is saved.",
  saveFirst: "Save and continue",
  saving: "Saving…",

  unverified: "Your email has to be confirmed before you publish. That way somebody answers for what is published. Your email is never shown.",
  verified: "I confirmed it",
  stillUnverified: "Your email does not show as confirmed yet.",

  photo: (day) => `A snapshot gets published, with data to ${day}. If you change the panel later, the snapshot does not change.`,
  titleLabel: "Public title",
  noteLabel: "Note for whoever reads it (optional)",
  count: (n, max) => `${n} of ${max} characters`,
  privateNote: "The note you saved with the panel is not published.",
  expiry: "Expiry",
  noExpiry: "Does not expire",
  days: (n) => `In ${n} days`,

  author: "Your signature",
  authorFirst: "Choose the name it is published under. It does not have to be the one of your account. Your email is never shown.",
  authorEverywhere: "The signature is the same on everything you published: if you change it, it changes on every page.",
  signsAs: "Signed by",
  changeAuthor: "Change",
  displayName: "Public name",
  role: "Role (optional)",
  organization: "Organization (optional)",
  handle: "Handle (optional)",
  handleHint: "3 to 30 letters without accents, digits or underscores. It is reserved for you and is not shown for now.",

  leftOut: (n) => (n === 1 ? "This widget will not be complete in the snapshot. Your panel does not change." : `These ${n} widgets will not be complete in the snapshot. Your panel does not change.`),
  outTerms: (sources) => `Left out: it uses data from ${sources}, and there is no permission to spread it.`,
  outPrivate: "Left out: it uses a private series.",
  outUndated: "Left out: its numbers have no dated version that can be kept.",
  outListed: "Left out: the published page has its own list of sources.",
  outRows: (n, sources) => `Goes without ${n === 1 ? "one number" : `${n} numbers`} from ${sources}: there is no permission to spread them.`,
  nothing: "There is no widget left to publish.",
  changed: "The list of what cannot be published changed. Check it before you continue.",
  sources: "another source",

  forever: "You can retire the link whenever you want. What somebody else already copied or posted on a network cannot be deleted.",
  publish: "Publish",
  publishing: "Publishing…",

  done: "It is published",
  doneText: "Anybody with this link can see it. Search engines do not show it.",
  link: "Link",
  copy: "Copy link",
  copied: "Link copied",
  copyFailed: "Could not copy",
  see: "See the page",
  whereToRetire: "To retire it or set an expiry, go to My publications, inside My panels.",

  mine: "My publications",
  mineText: "Deleting a panel does not retire what you published from it: that is done here.",
  liveCount: (n, max) => `${n} of ${max} published links`,
  empty: "You have not published any panels yet.",
  publishedOn: (day) => `Published on ${day}`,
  expiresOn: (day) => `Expires on ${day}`,
  expiredOn: (day) => `Expired on ${day}`,
  status: { live: "Published", retired: "Retired", expired: "Expired", hidden: "Under review: nobody can see it" },
  copyNamed: (title) => `Copy the link of ${title}`,
  expiryNamed: (title) => `Change the expiry of ${title}`,
  expiryChange: "Change expiry",
  expirySaved: (title) => `The expiry of “${title}” changed.`,
  fromToday: (n) => `In ${n} days, from today`,
  retire: "Retire",
  retireNamed: (title) => `Retire ${title}`,
  retireAsk: (title) => `Retire “${title}”? The link stops working and cannot be turned on again.`,
  retired: (title) => `You retired “${title}”. The link does not show it any more.`,

  failures: {
    offline: "There is no connection. Try again when it is back.",
    timeout: "It took too long to answer. Try again.",
    "signed-out": "Your session ended. Sign in again.",
    "other-person": "Another account is open in this browser now. We did not do what you asked.",
    "email-unverified": "Your email has to be confirmed before you publish.",
    conflict: "This panel changed in another tab.",
    "left-out": "Some widgets cannot be published.",
    "not-found": "That is no longer in your account.",
    unreadable: "The panel was saved with another version of the site, and this one cannot read it. We published nothing.",
    gone: "That link is no longer published.",
    profile: "The name it is published under is missing.",
    displayName: "The public name must have between 1 and 60 characters.",
    handle: "The handle takes 3 to 30 letters without accents, digits or underscores.",
    "handle-taken": "Somebody else has that handle. Choose another one.",
    role: "The role can have up to 60 characters.",
    organization: "The organization can have up to 80 characters.",
    title: "The public title must have between 1 and 120 characters.",
    note: "The note can have up to 280 characters.",
    address: "Published texts cannot have web addresses.",
    "reserved-name": "That text uses the name of a public body or of Ciutatis. Write it another way.",
    "nothing-to-share": "None of this panel's widgets can be published.",
    "share-limit": `You reached the limit of ${MAX_LIVE_SHARES} published links. Retire one to publish another.`,
    "share-day-limit": `You reached the limit of ${MAX_SHARES_PER_DAY} publications per day. Try tomorrow.`,
    "sharing-unavailable": "Publishing is not available for now. Your panel is still saved.",
    unavailable: "The site is not answering right now. Try again in a few minutes.",
    generic: "That did not work. Try again.",
  },
  maybeDone: "No answer came, and it may have been published. You can press Publish again: if you change nothing, it is not published twice. If you are going to change something, check My publications first.",
  addressInPanel: "There are texts of the panel with a web address, and what is published cannot have them. Remove the addresses, save the panel and try again.",
  nameInText: "That text reads as signed by a public body or by Ciutatis. To name the source, write “according to INDEC” and not “by INDEC”.",
  nameInPanel: "There are texts of the panel that are only the name of a public body or of Ciutatis, and read as a signature. Add what they show, like “Reserves of the BCRA”, save the panel and try again.",
  textIn: (text: string, widget: string | null) => (widget ? `“${text}”, in ${widget}` : `“${text}”`),
  moreTexts: (count: number) => (count === 1 ? "and 1 more text" : `and ${count} more texts`),
};

export const SHARE_COPY: Record<Locale, ShareCopy> = { es, en };

/** How many refused texts the dialog lists. A panel can have hundreds, and the first ones say what to fix. */
export const TEXTS_SHOWN = 20;

/** The texts the dialog lists, and how many it leaves out. */
export function textsToShow<T>(texts: readonly T[]): { shown: T[]; more: number } {
  const shown = texts.slice(0, TEXTS_SHOWN);
  return { shown, more: texts.length - shown.length };
}

/** Why a widget is not in the photo, or not whole. `nameOf` gives the name of a source. */
export function whyLeftOut(item: Pick<LeftOut, "reason" | "sourceIds" | "rows">, t: ShareCopy, nameOf: (id: string) => string | undefined): string {
  const sources = [...new Set(item.sourceIds.map((id) => nameOf(id) ?? t.sources))].join(", ") || t.sources;
  if (item.rows) return t.outRows(item.rows, sources);
  switch (item.reason) {
    case "terms":
      return t.outTerms(sources);
    case "private":
      return t.outPrivate;
    case "undated":
      return t.outUndated;
    case "listed":
      return t.outListed;
  }
}
