import type { WidgetKind, WidgetSpec } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import type { ModelFailure } from "./model";

/** The strings of the panel's shell: views, chat links and the question about one widget. The rest is in `COPY` (lib.ts). */

const es = {
  // Views
  viewModified: "con tus cambios",
  viewReset: "Volver a la vista",
  viewResetNamed: (view: string) => `Volver a la vista ${view} como se publica`,
  viewOver: (view: string) =>
    `Estás viendo la vista ${view}. Tu borrador sigue como estaba. Lo que cambies acá no lo reemplaza hasta que elijas.`,
  otherOver: "Este no es tu borrador, que sigue como estaba. Lo que cambies acá no lo reemplaza hasta que elijas.",
  viewKeep: "Quedarme con esta vista",
  // Chat list
  messages: "Mensajes",
  newReply: "Respuesta nueva",
  reveal: (title: string) => `Mostrar en el panel: ${title}`,
  gone: "ya no está en el panel",
  removed: (count: number) => (count === 1 ? "1 widget quitado" : `${count} widgets quitados`),
  // One widget
  about: (title: string) => `Sobre: ${title}`,
  aboutClear: "Dejar de preguntar sobre este widget",
  aboutSuggestions: "Preguntas sobre este widget",
  aboutPlaceholder: "Preguntá o pedí un cambio de este widget",
  // Why the model did not read the message. Each one ends in who read it instead.
  failures: {
    signedOut: "Leído con el vocabulario fijo. El modelo lee los mensajes de quien inició sesión y tiene la suscripción.",
    subscription: "Leído con el vocabulario fijo. El modelo lee los mensajes de quien tiene la suscripción.",
    quotaMonth: "Usaste los mensajes al modelo de este mes: leído con el vocabulario fijo.",
    quotaDay: "Usaste los mensajes al modelo de hoy: leído con el vocabulario fijo. Mañana vuelve a leer.",
    dailyCap: "El modelo llegó a su límite diario: leído con el vocabulario fijo.",
    rateLimit: "Muchos pedidos seguidos: leído con el vocabulario fijo. El modelo vuelve a leer en unos minutos.",
    off: "El modelo está apagado: leído con el vocabulario fijo.",
    timeout: "El modelo tardó demasiado: leído con el vocabulario fijo.",
    offline: "No hubo conexión con el modelo: leído con el vocabulario fijo.",
    unavailable: "El modelo falló: leído con el vocabulario fijo.",
  } as Record<ModelFailure, string>,
  // What the reader can do about it, as a link to their account.
  failureSteps: { signIn: "Iniciar sesión", subscribe: "Ver la suscripción" },
};

export type ShellCopy = typeof es;

const en: ShellCopy = {
  viewModified: "with your changes",
  viewReset: "Back to the view",
  viewResetNamed: (view) => `Back to the ${view} view as published`,
  viewOver: (view) =>
    `You are viewing the ${view} view. Your draft is unchanged. Edits here do not replace it until you choose.`,
  otherOver: "This is not your draft, which is unchanged. Edits here do not replace it until you choose.",
  viewKeep: "Keep this view",
  messages: "Messages",
  newReply: "New reply",
  reveal: (title) => `Show on the panel: ${title}`,
  gone: "no longer on the panel",
  removed: (count) => (count === 1 ? "1 widget removed" : `${count} widgets removed`),
  about: (title) => `About: ${title}`,
  aboutClear: "Stop asking about this widget",
  aboutSuggestions: "Questions about this widget",
  aboutPlaceholder: "Ask about this widget or change it",
  failures: {
    signedOut: "Read with the fixed vocabulary. The model reads the messages of people who are signed in and have the subscription.",
    subscription: "Read with the fixed vocabulary. The model reads the messages of people who have the subscription.",
    quotaMonth: "You used this month's messages to the model: read with the fixed vocabulary.",
    quotaDay: "You used today's messages to the model: read with the fixed vocabulary. It reads again tomorrow.",
    dailyCap: "The model reached its daily limit: read with the fixed vocabulary.",
    rateLimit: "Many requests in a row: read with the fixed vocabulary. The model reads again in a few minutes.",
    off: "The model is off: read with the fixed vocabulary.",
    timeout: "The model took too long: read with the fixed vocabulary.",
    offline: "The model could not be reached: read with the fixed vocabulary.",
    unavailable: "The model failed: read with the fixed vocabulary.",
  },
  failureSteps: { signIn: "Sign in", subscribe: "See the subscription" },
};

export const SHELL_COPY: Record<Locale, ShellCopy> = { es, en };

// ── What to ask about a widget ─────────────────────────────────────────────

const ASK = {
  explain: { es: "Explicame este widget", en: "Explain this widget" },
  source: { es: "¿De dónde salen los datos?", en: "Where does the data come from?" },
  latest: { es: "¿Cuál es el último dato?", en: "How much is it now?" },
  yoy: { es: "Mostralo como variación interanual", en: "Show it as year-over-year change" },
  // "Compare" marks two dates on the whole panel. "Cross" is the word the guide reads for two series.
  dollar: { es: "Cruzalo con el dólar oficial", en: "Cross it with the official dollar" },
  chart: { es: "Mostralo como gráfico", en: "Show it as a chart" },
  level: { es: "Mostralo en niveles", en: "Show it in levels" },
  larger: { es: "Hacelo más grande", en: "Make it larger" },
} satisfies Record<string, Record<Locale, string>>;

type Ask = keyof typeof ASK;

const OTHER: Ask[] = ["explain", "source", "larger"];
const PAIR: Ask[] = ["explain", "level", "source"];

const ASKS: Record<WidgetKind, Ask[]> = {
  chart: ["explain", "latest", "yoy", "dollar"],
  stat: ["explain", "latest", "chart", "source"],
  table: ["explain", "latest", "chart", "source"],
  scatter: PAIR,
  correlation: PAIR,
  regression: PAIR,
  event: ["explain", "latest", "source"],
  heatmap: ["explain", "latest", "chart", "source"],
  sankey: OTHER,
  auctions: OTHER,
  maturities: OTHER,
  bridge: OTHER,
  flows: OTHER,
  definitions: OTHER,
  simulation: OTHER,
  sources: OTHER,
};

/** The changes a widget already has, which it is not offered again. */
const DONE: Partial<Record<Ask, (widget: WidgetSpec) => boolean>> = {
  larger: (widget) => widget.span === 4,
  level: (widget) => (widget.transform ?? "level") === "level",
  yoy: (widget) => widget.transform === "yoy",
};

/** Two to four things that make sense to ask of this widget. */
export function widgetQuestions(widget: WidgetSpec, locale: Locale): string[] {
  return ASKS[widget.kind].filter((item) => !DONE[item]?.(widget)).map((item) => ASK[item][locale]);
}
