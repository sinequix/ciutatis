import { definitionsFor, isUnofficialSeries, seriesById } from "./catalog.js";
import { fxShockOnPesoStock, purchasesOff, readAll, rebaseRealExchangeRate, reservesBridge } from "./derive.js";
import type { Citation, EconomyStore, GuideReply, SimulationResult, ViewState } from "./types.js";
import { DEFINITION_GROUPS, MAX_GUIDE_CHARS } from "./types.js";
import { EconomyInputError } from "./validate.js";

export const DEFAULT_VIEW: ViewState = {
  group: "reserves",
  seriesIds: ["bcra.monetarias.1", "bcra.monetarias.76", "bcra.monetarias.158"],
};

const GROUP_SERIES: Record<ViewState["group"], string[]> = {
  reserves: ["bcra.monetarias.1", "bcra.monetarias.74", "bcra.monetarias.76", "bcra.monetarias.158", "bcra.monetarias.78"],
  fx: ["bcra.monetarias.4", "bcra.monetarias.5", "sspm.116.4_TCRZE_2015_D_36_4"],
  fiscal: [
    "sspm.452.3_RESULTADO_RIO_0_M_18_54",
    "sspm.452.3_RESULTADO_ERO_0_M_20_25",
    "sspm.452.3_INTERESES_TOS_0_M_15_62",
  ],
  debt: [],
  activity: ["sspm.143.3_NO_PR_2004_A_31", "imf.NGDP_RPCH.ARG", "wb.NY.GDP.MKTP.KD.ZG.ARG"],
  prices: ["bcra.monetarias.27", "bcra.monetarias.28", "sspm.148.3_INIVELNAL_DICI_M_26"],
  money: ["bcra.monetarias.15", "bcra.monetarias.109", "bcra.monetarias.7"],
  external: ["sspm.74.3_IET_0_M_16", "sspm.74.3_IIT_0_M_25"],
  social: ["sspm.42.3_EPH_PUNTUATAL_0_M_30", "sspm.64.2_POBLACION_NUA_0_0_34_74", "sspm.149.1_TL_INDIIOS_OCTU_0_21"],
  markets: [],
};

const WORD_EDGE = String.raw`[\p{L}\p{N}_]`;

function hasWord(text: string, pattern: string): boolean {
  return new RegExp(`(?<!${WORD_EDGE})(?:${pattern})(?!${WORD_EDGE})`, "iu").test(text);
}

export function allowRequest(hits: number[], now: number, limit: number, windowMs: number): { ok: boolean; hits: number[] } {
  const fresh = hits.filter((stamp) => now - stamp < windowMs);
  if (fresh.length >= limit) return { ok: false, hits: fresh };
  fresh.push(now);
  return { ok: true, hits: fresh };
}

export async function guide(store: EconomyStore, message: string, view: ViewState = DEFAULT_VIEW): Promise<GuideReply> {
  const textIn = message.trim();
  if (textIn.length === 0) throw new EconomyInputError("message is empty");
  if (textIn.length > MAX_GUIDE_CHARS) throw new EconomyInputError(`message is longer than ${MAX_GUIDE_CHARS} characters`);

  const next: ViewState = { ...view, seriesIds: [...view.seriesIds] };
  let simulation: SimulationResult | null = null;
  const lower = textIn.toLowerCase();

  if (hasWord(lower, "reservas?|brutas?|netas?")) {
    next.group = "reserves";
    next.seriesIds = GROUP_SERIES.reserves;
  } else if (hasWord(lower, "tipo de cambio|dólares?|dolares?|tcr|mayorista|minorista")) {
    next.group = "fx";
    next.seriesIds = GROUP_SERIES.fx;
  } else if (hasWord(lower, "fiscal|primario|financiero|intereses?")) {
    next.group = "fiscal";
    next.seriesIds = GROUP_SERIES.fiscal;
  } else if (hasWord(lower, "deuda|yield|curva|bonos?")) {
    next.group = "debt";
    const debt = await store.listSeries("debt");
    next.seriesIds = debt.filter((series) => series.id.endsWith(".yield")).slice(0, 8).map((series) => series.id);
  } else if (hasWord(lower, "actividad|emae|pib|crecimiento")) {
    next.group = "activity";
    next.seriesIds = GROUP_SERIES.activity;
  }

  const baseYear = /(?:año base|ano base|base year)\s+(\d{4})/.exec(lower);
  if (baseYear?.[1]) {
    next.group = "fx";
    next.baseYear = Number(baseYear[1]);
    next.seriesIds = GROUP_SERIES.fx;
    simulation = await rebaseRealExchangeRate(store, next.baseYear);
  }

  const purchases = hasWord(lower, "compras?") && /cero|apag|sin /.test(lower);
  const purchaseDate = /(\d{4}-\d{2}-\d{2})/.exec(textIn);
  if (purchases && purchaseDate?.[1]) {
    next.group = "reserves";
    next.seriesIds = ["bcra.monetarias.1", "bcra.monetarias.78"];
    next.from = purchaseDate[1];
    simulation = await purchasesOff(store, purchaseDate[1]);
  }

  const shock = /tipo de cambio|dólar|dolar/.test(lower) && /%/.test(textIn);
  if (shock) {
    const pct = /(-?\d+(?:[.,]\d+)?)\s*%/.exec(textIn);
    const stock = /(?:stock|pesos)\s+(\d+(?:\.\d+)?)/i.exec(textIn);
    const fxMatch = /(?<![\p{L}\p{N}_])(?:a|en)(?![\p{L}\p{N}_])\s+(\d+(?:\.\d+)?)/iu.exec(textIn);
    if (pct && stock && fxMatch) {
      next.group = "fx";
      next.fxShockPct = Number(pct[1]?.replace(",", "."));
      next.pesoStock = Number(stock[1]);
      simulation = fxShockOnPesoStock(next.pesoStock, Number(fxMatch[1]), next.fxShockPct);
    }
  }

  const citations = await citationsFor(store, next.seriesIds);
  const explanation = await explainGroup(store, next, citations, simulation);
  return { text: explanation, citations, view: next, simulation };
}

async function citationsFor(store: EconomyStore, seriesIds: string[]): Promise<Citation[]> {
  if (seriesIds.length === 0) return [];
  const observations = await readAll(store, seriesIds);
  const series = await store.listSeries();
  const byId = new Map(series.map((item) => [item.id, item]));
  const latest = new Map<string, (typeof observations)[number]>();
  for (const row of observations) {
    const previous = latest.get(row.seriesId);
    if (!previous || row.period > previous.period) latest.set(row.seriesId, row);
  }
  const citations: Citation[] = [];
  for (const [seriesId, row] of latest) {
    const meta = byId.get(seriesId);
    if (!meta) continue;
    citations.push({
      seriesId,
      title: meta.title,
      publisher: meta.publisher,
      period: row.period,
      vintage: row.vintage,
      value: row.value,
      unit: meta.unit,
    });
  }
  return citations.sort((a, b) => a.seriesId.localeCompare(b.seriesId));
}

function unofficialDefinition(seriesId: string | null): boolean {
  const meta = seriesId ? seriesById(seriesId) : undefined;
  return meta != null && isUnofficialSeries(meta);
}

async function explainGroup(
  store: EconomyStore,
  view: ViewState,
  citations: Citation[],
  simulation: SimulationResult | null,
): Promise<string> {
  const definitions = definitionsFor(view.group);
  const lines: string[] = [];
  lines.push(`Grupo ${view.group}. Cada definición queda al lado de las otras. Ninguna se marca como la correcta.`);
  for (const definition of definitions) {
    if (definition.gap) {
      lines.push(`${definition.title}: sin número. ${definition.gap}`);
      continue;
    }
    const cited = definition.seriesId ? citations.find((item) => item.seriesId === definition.seriesId) : undefined;
    if (cited) {
      lines.push(
        `${definition.title}: ${cited.value} ${cited.unit} al ${cited.period} (vintage ${cited.vintage}, ${cited.publisher}). ${definition.formula}`,
      );
    } else if (definition.role === "reconstruction") {
      lines.push(`${definition.title}: se calcula al ver la pantalla. ${definition.formula}`);
    } else if (unofficialDefinition(definition.seriesId)) {
      // A store loaded without the unofficial source still says why these have no number.
      lines.push(`${definition.title}: sin número. Ningún organismo público lo publica y este snapshot no trae la fuente no oficial.`);
    }
  }
  if (view.group === "reserves" && citations.some((item) => item.seriesId === "bcra.monetarias.1")) {
    const date = citations.find((item) => item.seriesId === "bcra.monetarias.1")?.period;
    if (date) {
      const bridge = await reservesBridge(store, date);
      const remainder = bridge.find((step) => step.operation === "remainder");
      lines.push(
        `Cascada al ${date}: el resto después de restar las líneas publicadas de pase, DEG y BOPREAL es ${remainder?.value ?? "s/d"}. Ese resto no es la reserva neta.`,
      );
    }
  }
  if (simulation) {
    lines.push(simulation.label);
    lines.push(simulation.formula);
    for (const note of simulation.notes) lines.push(note);
  }
  if (citations.length === 0 && view.group !== "debt") {
    lines.push("Todavía no hay observaciones cargadas para este grupo.");
  }
  return lines.join("\n");
}

export function viewFromUnknown(value: unknown): ViewState {
  if (!value || typeof value !== "object") return { ...DEFAULT_VIEW, seriesIds: [...DEFAULT_VIEW.seriesIds] };
  const record = value as Partial<ViewState>;
  const group = record.group;
  if (!group || !DEFINITION_GROUPS.includes(group)) {
    return { ...DEFAULT_VIEW, seriesIds: [...DEFAULT_VIEW.seriesIds] };
  }
  const seriesIds = Array.isArray(record.seriesIds)
    ? record.seriesIds.filter((id): id is string => typeof id === "string").slice(0, 12)
    : [...(GROUP_SERIES[group] ?? [])];
  return {
    group,
    seriesIds,
    from: typeof record.from === "string" ? record.from : undefined,
    to: typeof record.to === "string" ? record.to : undefined,
    baseYear: typeof record.baseYear === "number" ? record.baseYear : undefined,
    bridgeDate: typeof record.bridgeDate === "string" ? record.bridgeDate : undefined,
    fxShockPct: typeof record.fxShockPct === "number" ? record.fxShockPct : undefined,
    pesoStock: typeof record.pesoStock === "number" ? record.pesoStock : undefined,
  };
}
