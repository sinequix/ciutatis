import type { DroppedParts } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import type { Failure } from "./saved-api";

/**
 * The texts of saved panels. Two words are fixed: "guardado"/"saved" is a panel in the account, and
 * "borrador"/"draft" is the one of this browser.
 */

const widgetsEs = (n: number) => (n === 1 ? "1 widget" : `${n} widgets`);
const widgetsEn = (n: number) => (n === 1 ? "1 widget" : `${n} widgets`);

const es = {
  // Toolbar and title
  save: "Guardar",
  saveAs: "Guardar como…",
  saving: "Guardando…",
  saved: "Guardado",
  savedIn: (title: string) => `Guardado en tu cuenta: ${title}`,
  nothingToSave: "No hay cambios sin guardar.",
  unsaved: "Cambios sin guardar",
  inAccount: "Guardado en tu cuenta",
  draftHere: "Borrador en este navegador",
  revert: "Volver a lo guardado",
  myPanels: "Mis paneles",
  close: "Cerrar",
  cancel: "Cancelar",
  undo: "Deshacer",
  retry: "Reintentar",
  opening: "Abriendo…",
  lookingFor: "Estamos buscando tu panel guardado. Mientras tanto podés usar este.",

  // Notices on the panel
  savedStrip: "Este es un panel guardado. Elegir una vista no lo cambia.",
  toDraft: "Ir a mi borrador",
  left: (title: string) => `El panel «${title}» quedó como estaba. Lo que cambies acá no lo toca.`,
  leftUnsaved: (title: string) => `El panel «${title}» tiene cambios sin guardar. Siguen en este navegador.`,
  backTo: (title: string) => `Volver a «${title}»`,
  newerStrip: "Hay una versión más nueva de este panel en tu cuenta. Tus cambios son sobre la anterior.",
  newerOptions: "Ver opciones",
  storageFailed: "Este navegador no pudo anotar tus cambios. Si cerrás la página sin guardar, se pierden.",
  openFailed: (why: string, title = "") => `No abrimos ${title ? `«${title}»` : "el panel guardado"}. ${why}`,
  openSignedOut: "Ingresá para abrir tu panel guardado.",
  leftBehind: "Quedaron cambios sin guardar de un panel en este navegador. Ingresá para recuperarlos.",
  deletedElsewhere: "Este panel ya no está en tu cuenta. Tus cambios siguen acá: podés guardarlos como un panel nuevo.",
  somethingElse: "No guardamos nada: cambió lo que había en pantalla. Si querés guardar lo que ves ahora, tocá «Guardar» otra vez.",
  signedOut: "Se cerró la sesión en este navegador, y los paneles guardados ya no se ven acá. Si quedaron cambios sin guardar, vuelven cuando ingrese su dueño.",
  otherAccount: "Ingresaste con otra cuenta. El panel que estaba abierto es de la anterior, y sus cambios la esperan en este navegador.",
  otherNotStored: "Ingresaste con otra cuenta, pero en esta pestaña hay cambios sin guardar de la anterior y este navegador no los pudo conservar. Siguen acá para que no se pierdan. Para usar esta pestaña con tu cuenta hay que descartarlos.",
  discardOthers: "Descartar esos cambios",
  newestOpen: "Estás viendo la versión más nueva.",
  backToMine: "Volver a mis cambios",
  discarded: "Descartaste el borrador.",
  draftLost: "No pudimos leer el borrador que había en este navegador. Si armás otro, lo reemplaza.",

  // The draft of this browser, on the first sign-in
  question: "Tenés un panel en este navegador. ¿Lo guardamos en tu cuenta?",
  questionDetail: (n: number) => `Tiene ${widgetsEs(n)}. Si no, sigue acá como borrador.`,
  questionYes: "Guardarlo",
  questionNo: "Ahora no",
  questionDiscard: "Descartarlo",

  // Sign in
  signIn: "Ingresar",
  signInTitle: "Guardá este panel en tu cuenta",
  signInBody: "Lo abrís desde cualquier lado. Lo que armaste no se pierde al ingresar.",
  signInOpenTitle: "Ingresá para abrir tu panel",
  signInOpenBody: "Los paneles guardados los ve solo su dueño.",
  sessionEnded: "Tu sesión terminó. Ingresá de nuevo y seguimos donde estabas. Tus cambios siguen acá.",

  // Save
  saveTitle: "Guardar panel",
  saveAsTitle: "Guardar como un panel nuevo",
  titleLabel: "Título",
  titleCount: (n: number, max: number) => `${n} de ${max} caracteres`,
  titleMissing: "Poné un título para guardarlo.",
  copyOf: (title: string) => `Copia de ${title}`,
  untitled: "Mi panel",
  noteLabel: "Nota para vos (opcional)",
  follow: "Seguir el último dato",
  followDetail: (day: string) => `Al abrirlo, el rango llega hasta los datos de ese día. Si lo apagás, queda fijo en el ${day}.`,
  onlyYou: "Solo vos lo ves.",
  used: (n: number, max: number) => `Tenés ${n} de ${max} paneles.`,

  // Two tabs
  conflictTitle: "Este panel cambió en otra pestaña",
  conflictBody: (when: string) => `Se guardó una versión más nueva${when ? ` el ${when}` : ""}. Si guardás encima, esa versión se pierde.`,
  conflictNewest: "Ver la más nueva",
  conflictOver: "Guardar encima",
  conflictCopy: "Guardar como copia",

  // Mis paneles
  loading: "Cargando tus paneles…",
  count: (n: number, max: number) => `${n} de ${max} paneles`,
  empty: "Todavía no guardaste ningún panel. Armá uno y tocá Guardar.",
  widgets: widgetsEs,
  savedOn: (day: string) => `Guardado el ${day}`,
  follows: "Sigue el último dato",
  fixed: "Rango fijo",
  openNow: "Abierto",
  open: "Abrir",
  openNamed: (title: string) => `Abrir ${title}`,
  rename: "Cambiar nombre",
  renameNamed: (title: string) => `Cambiar nombre: ${title}`,
  renamed: "Nombre cambiado.",
  remove: "Borrar",
  removeNamed: (title: string) => `Borrar ${title}`,
  removeAsk: (title: string, unsaved: boolean) => `¿Borrar «${title}»${unsaved ? " y sus cambios sin guardar" : ""}?`,
  removed: (title: string) => `Borraste «${title}».`,
  restored: (title: string) => `«${title}» está de nuevo en tus paneles.`,
  inAccountPage: "Ver en tu cuenta",
  goToPanel: "Ir al panel de economía",

  // Signing out with edits that are only here
  signOutTitle: "Tenés cambios sin guardar",
  signOutBody: (n: number) =>
    `${n === 1 ? "Un panel tiene" : `${n} paneles tienen`} cambios que no están en tu cuenta. Quedan en este navegador y los ves cuando vuelvas a ingresar.`,
  signOutAnyway: "Cerrar sesión igual",

  dropped: ({ widgets, changed, compare }: DroppedParts) =>
    [
      widgets > 0 ? (widgets === 1 ? "No incluimos un widget: usa series que no publicamos." : `No incluimos ${widgets} widgets: usan series que no publicamos.`) : "",
      changed > 0 ? (changed === 1 ? "Un widget quedó con menos series." : `${changed} widgets quedaron con menos series.`) : "",
      compare ? "La comparación de fechas no se pudo leer." : "",
    ]
      .filter(Boolean)
      .join(" "),

  failures: {
    offline: "No hay conexión. Probá de nuevo cuando vuelva.",
    timeout: "La cuenta tardó demasiado en responder. Probá de nuevo.",
    "signed-out": "Tu sesión terminó. Ingresá de nuevo.",
    "other-person": "En este navegador ahora está abierta otra cuenta. No hicimos lo que pediste.",
    conflict: "Este panel cambió en otra pestaña. Ya actualizamos la lista: probá de nuevo.",
    "not-found": "Ese panel ya no está en tu cuenta.",
    unreadable: "Se guardó con otra versión del sitio y esta no lo puede leer. Sigue en «Mis paneles», y ahí lo podés borrar.",
    "panel-limit": "Llegaste al máximo de 50 paneles. Borrá uno para guardar otro.",
    "too-large": "El panel es demasiado grande para guardarlo. Quitá algunos widgets.",
    "nothing-left": "Ningún widget de este panel se puede guardar: usan series que no publicamos.",
    "restricted-series": "Este panel usa una serie privada, que no se puede guardar.",
    title: "El título tiene que tener entre 1 y 120 caracteres.",
    note: "La nota puede tener hasta 500 caracteres.",
    unavailable: "La cuenta no responde en este momento. Probá de nuevo en unos minutos.",
    generic: "No se pudo hacer. Probá de nuevo.",
  } as Record<Failure, string>,
  /** After a failed save: what the reader most needs to know. */
  notLost: "Tus cambios siguen acá.",
  /** It failed after the reader went on to something else. */
  notSaved: (title: string) => `No se guardó «${title}». Tus cambios siguen en ese panel: volvé y guardalo de nuevo.`,
  backToPanel: "Volver a ese panel",
};

export type SavedCopy = typeof es;

const en: SavedCopy = {
  save: "Save",
  saveAs: "Save as…",
  saving: "Saving…",
  saved: "Saved",
  savedIn: (title) => `Saved to your account: ${title}`,
  nothingToSave: "There are no unsaved changes.",
  unsaved: "Unsaved changes",
  inAccount: "Saved to your account",
  draftHere: "Draft in this browser",
  revert: "Back to the saved version",
  myPanels: "My panels",
  close: "Close",
  cancel: "Cancel",
  undo: "Undo",
  retry: "Try again",
  opening: "Opening…",
  lookingFor: "We are looking for your saved panel. You can use this one in the meantime.",

  savedStrip: "This is a saved panel. Picking a view does not change it.",
  toDraft: "Go to my draft",
  left: (title) => `The panel “${title}” is as you left it. What you change here does not touch it.`,
  leftUnsaved: (title) => `The panel “${title}” has unsaved changes. They are still in this browser.`,
  backTo: (title) => `Back to “${title}”`,
  newerStrip: "Your account has a newer version of this panel. Your changes were made on the previous one.",
  newerOptions: "See options",
  storageFailed: "This browser could not keep your changes. If you close the page without saving, they are lost.",
  openFailed: (why, title = "") => `We did not open ${title ? `“${title}”` : "the saved panel"}. ${why}`,
  openSignedOut: "Sign in to open your saved panel.",
  leftBehind: "A panel's unsaved changes are still in this browser. Sign in to get them back.",
  deletedElsewhere: "This panel is no longer in your account. Your changes are still here: you can save them as a new panel.",
  somethingElse: "We saved nothing: what was on screen changed. To save what you see now, press “Save” again.",
  signedOut: "The session was closed in this browser, and saved panels are no longer shown here. Any unsaved changes come back when their owner signs in.",
  otherAccount: "You signed in with another account. The panel that was open belongs to the previous one, and its changes wait for it in this browser.",
  otherNotStored: "You signed in with another account, but this tab has unsaved changes of the previous one and this browser could not keep them. They stay here so they are not lost. To use this tab with your account they have to be discarded.",
  discardOthers: "Discard those changes",
  newestOpen: "You are viewing the newest version.",
  backToMine: "Back to my changes",
  discarded: "You discarded the draft.",
  draftLost: "We could not read the draft that was in this browser. If you make another one, it takes its place.",

  question: "You have a panel in this browser. Save it to your account?",
  questionDetail: (n) => `It has ${widgetsEn(n)}. Otherwise it stays here as a draft.`,
  questionYes: "Save it",
  questionNo: "Not now",
  questionDiscard: "Discard it",

  signIn: "Sign in",
  signInTitle: "Save this panel to your account",
  signInBody: "Open it from anywhere. Signing in does not lose what you built.",
  signInOpenTitle: "Sign in to open your panel",
  signInOpenBody: "Only the owner of a saved panel can see it.",
  sessionEnded: "Your session ended. Sign in again and we will pick up where you were. Your changes are still here.",

  saveTitle: "Save panel",
  saveAsTitle: "Save as a new panel",
  titleLabel: "Title",
  titleCount: (n, max) => `${n} of ${max} characters`,
  titleMissing: "Give it a title to save it.",
  copyOf: (title) => `Copy of ${title}`,
  untitled: "My panel",
  noteLabel: "Note to yourself (optional)",
  follow: "Follow the latest data",
  followDetail: (day) => `When you open it, the range reaches that day's data. Turned off, it stays fixed at ${day}.`,
  onlyYou: "Only you can see it.",
  used: (n, max) => `You have ${n} of ${max} panels.`,

  conflictTitle: "This panel changed in another tab",
  conflictBody: (when) => `A newer version was saved${when ? ` on ${when}` : ""}. If you save over it, that version is lost.`,
  conflictNewest: "See the newest",
  conflictOver: "Save over it",
  conflictCopy: "Save as a copy",

  loading: "Loading your panels…",
  count: (n, max) => `${n} of ${max} panels`,
  empty: "You have not saved any panels yet. Build one and press Save.",
  widgets: widgetsEn,
  savedOn: (day) => `Saved on ${day}`,
  follows: "Follows the latest data",
  fixed: "Fixed range",
  openNow: "Open now",
  open: "Open",
  openNamed: (title) => `Open ${title}`,
  rename: "Rename",
  renameNamed: (title) => `Rename ${title}`,
  renamed: "Name changed.",
  remove: "Delete",
  removeNamed: (title) => `Delete ${title}`,
  removeAsk: (title, unsaved) => `Delete “${title}”${unsaved ? " and its unsaved changes" : ""}?`,
  removed: (title) => `You deleted “${title}”.`,
  restored: (title) => `“${title}” is back in your panels.`,
  inAccountPage: "See in your account",
  goToPanel: "Go to the economy panel",

  signOutTitle: "You have unsaved changes",
  signOutBody: (n) =>
    `${n === 1 ? "One panel has" : `${n} panels have`} changes that are not in your account. They stay in this browser, and you will see them when you sign in again.`,
  signOutAnyway: "Sign out anyway",

  dropped: ({ widgets, changed, compare }) =>
    [
      widgets > 0 ? (widgets === 1 ? "One widget was left out: it uses series we do not publish." : `${widgets} widgets were left out: they use series we do not publish.`) : "",
      changed > 0 ? (changed === 1 ? "One widget has fewer series now." : `${changed} widgets have fewer series now.`) : "",
      compare ? "The date comparison could not be read." : "",
    ]
      .filter(Boolean)
      .join(" "),

  failures: {
    offline: "There is no connection. Try again when it is back.",
    timeout: "Your account took too long to answer. Try again.",
    "signed-out": "Your session ended. Sign in again.",
    "other-person": "Another account is open in this browser now. We did not do what you asked.",
    conflict: "This panel changed in another tab. The list is up to date now: try again.",
    "not-found": "That panel is no longer in your account.",
    unreadable: "It was saved with another version of the site, and this one cannot read it. It is still in “My panels”, where you can delete it.",
    "panel-limit": "You reached the limit of 50 panels. Delete one to save another.",
    "too-large": "The panel is too large to save. Remove some widgets.",
    "nothing-left": "None of this panel's widgets can be saved: they use series we do not publish.",
    "restricted-series": "This panel uses a private series, which cannot be saved.",
    title: "The title must have between 1 and 120 characters.",
    note: "The note can have up to 500 characters.",
    unavailable: "Your account is not answering right now. Try again in a few minutes.",
    generic: "That did not work. Try again.",
  },
  notLost: "Your changes are still here.",
  notSaved: (title) => `“${title}” was not saved. Your changes are still in that panel: go back and save it again.`,
  backToPanel: "Back to that panel",
};

export const SAVED_COPY: Record<Locale, SavedCopy> = { es, en };

/** The day, and the time when it says which of two versions is newer. In the reader's own time zone. */
export function savedDate(value: string, locale: Locale, time = false): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const language = locale === "es" ? "es-AR" : "en-US";
  const day = date.toLocaleDateString(language, { year: "numeric", month: "short", day: "numeric" });
  if (!time) return day;
  const hour = date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
  return locale === "es" ? `${day} a las ${hour}` : `${day} at ${hour}`;
}
