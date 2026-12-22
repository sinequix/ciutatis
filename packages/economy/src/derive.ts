import { BRIDGE_ALTERNATE_IDS, BRIDGE_SUBTRACT_IDS, FLOW_SERIES_IDS, seriesById } from "./catalog.js";
import { latestVintage } from "./store.js";
import type { SimulationSpec } from "./dashboard.js";
import type { BridgeStep, EconomyStore, Observation, SimulationResult } from "./types.js";
import { EconomyInputError, addDays, parseIsoDate } from "./validate.js";

const REER_ID = "sspm.116.4_TCRZE_2015_D_36_4";
const GROSS_ID = "bcra.monetarias.1";
const PURCHASE_ID = "bcra.monetarias.78";

/** The series each simulation below reads. */
export function simulationSeriesIds(simulation: SimulationSpec): string[] {
  if (simulation.kind === "fx-rebase") return [REER_ID];
  return simulation.kind === "reserve-purchases-off" ? [GROSS_ID, PURCHASE_ID] : [];
}

const PAGE_ROWS = 5000;
const MAX_PAGES = 64;

/**
 * Reads every observation of each series in the window. A long history is
 * more than one 5,000-row page, so each series is read in pages by date. A
 * page that reports truncation without moving forward is refused: the caller
 * never gets a partial result.
 */
export async function readAll(store: EconomyStore, seriesIds: string[], from?: string, to?: string): Promise<Observation[]> {
  const rows: Observation[] = [];
  for (const seriesId of seriesIds) {
    let cursor = from;
    for (let page = 0; ; page += 1) {
      const result = await store.observations({ seriesIds: [seriesId], from: cursor, to, vintage: "latest", limit: PAGE_ROWS });
      for (const row of result.observations) rows.push(row);
      if (!result.truncated) break;
      const last = result.observations[result.observations.length - 1];
      if (!last || page >= MAX_PAGES) {
        throw new EconomyInputError("observation page truncated; refusing a partial result");
      }
      cursor = addDays(last.period, 1);
    }
  }
  return rows;
}

const points = readAll;

function at(rows: Observation[], seriesId: string, period: string): Observation | undefined {
  return rows.find((row) => row.seriesId === seriesId && row.period === period);
}

export async function reservesBridge(store: EconomyStore, date: string): Promise<BridgeStep[]> {
  const period = parseIsoDate(date, "date");
  const ids = [GROSS_ID, ...BRIDGE_SUBTRACT_IDS, ...BRIDGE_ALTERNATE_IDS];
  const rows = await points(store, ids, period, period);
  const gross = at(rows, GROSS_ID, period);
  const steps: BridgeStep[] = [
    {
      id: GROSS_ID,
      title: seriesById(GROSS_ID)?.title ?? GROSS_ID,
      operation: "total",
      value: gross?.value ?? null,
      note: gross ? `Vintage ${gross.vintage}. Published gross reserves.` : "No observation on this date.",
    },
  ];
  let subtracted = 0;
  for (const id of BRIDGE_SUBTRACT_IDS) {
    const row = at(rows, id, period);
    const value = row?.value ?? null;
    const used = value != null && value > 0;
    if (used) subtracted += value;
    steps.push({
      id,
      title: seriesById(id)?.title ?? id,
      operation: "subtract",
      value,
      note: used
        ? "Subtracted in this waterfall because the BCRA publishes it as its own stock line. This is not an official net-reserves definition."
        : "Not subtracted. The value is missing, zero, or negative on this date.",
    });
  }
  steps.push({
    id: "reserves.bridge.remainder",
    title: "Resto no explicado por las series que esta cascada resta",
    operation: "remainder",
    value: gross ? gross.value - subtracted : null,
    note: "Gross minus the subtracted lines. This remainder is not net reserves.",
  });
  for (const id of BRIDGE_ALTERNATE_IDS) {
    const row = at(rows, id, period);
    const same = gross && row && row.value === gross.value;
    steps.push({
      id,
      title: seriesById(id)?.title ?? id,
      operation: "alternate",
      value: row?.value ?? null,
      note: same
        ? "Same number as gross reserves on this date, so it is not treated as a component to subtract."
        : "Shown beside the waterfall. It is another published total, not a line in the subtraction.",
    });
  }
  return steps;
}

export async function purchaseVersusStock(
  store: EconomyStore,
  from: string,
  to: string,
): Promise<{ flows: Array<{ id: string; title: string; sum: number }>; stockChange: number | null; residual: number | null }> {
  const start = parseIsoDate(from, "from");
  const end = parseIsoDate(to, "to");
  if (start > end) throw new EconomyInputError("from must be on or before to");
  const rows = await points(store, [GROSS_ID, ...FLOW_SERIES_IDS], start, end);
  const flows = FLOW_SERIES_IDS.map((id) => {
    const sum = rows
      .filter((row) => row.seriesId === id && row.period > start)
      .reduce((total, row) => total + row.value, 0);
    return { id, title: seriesById(id)?.title ?? id, sum };
  });
  const stock = rows.filter((row) => row.seriesId === GROSS_ID).sort((a, b) => a.period.localeCompare(b.period));
  const first = stock[0];
  const last = stock[stock.length - 1];
  const stockChange = first && last ? last.value - first.value : null;
  const flowSum = flows.reduce((total, flow) => total + flow.sum, 0);
  return {
    flows,
    stockChange,
    residual: stockChange == null ? null : stockChange - flowSum,
  };
}

/** A number in the notes of a simulation, written the Argentine way: "109,35", "1.622,9". */
function spanishNumber(value: number): string {
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(value);
}

export async function rebaseRealExchangeRate(store: EconomyStore, baseYear: number): Promise<SimulationResult> {
  if (!Number.isInteger(baseYear) || baseYear < 1997 || baseYear > 2100) {
    throw new EconomyInputError("baseYear must be an integer from 1997 onward");
  }
  const rows = await points(store, [REER_ID]);
  const inYear = rows.filter((row) => row.period.startsWith(`${baseYear}-`));
  if (inYear.length === 0) {
    throw new EconomyInputError(`no multilateral real exchange-rate observations in ${baseYear}`);
  }
  const average = inYear.reduce((total, row) => total + row.value, 0) / inYear.length;
  return {
    kind: "fx-rebase",
    label: `Tipo de cambio real multilateral, año base ${baseYear}`,
    formula: `índice(t) / promedio(índice en ${baseYear}) × 100. El promedio usa ${inYear.length} días publicados y es ${spanishNumber(average)}.`,
    series: [
      {
        id: "derived.fx.reer.rebased",
        title: `TCR multilateral, base ${baseYear} = 100`,
        points: rows.map((row) => ({ period: row.period, value: (row.value / average) * 100 })),
      },
    ],
    notes: [
      "El índice de la SSPM guardado sigue en su base publicada (17 dic 2015 = 100).",
      "Esta línea es una vista. No es un índice oficial nuevo.",
    ],
  };
}

export function fxShockOnPesoStock(pesoStock: number, fx: number, shockPct: number): SimulationResult {
  if (!Number.isFinite(pesoStock) || pesoStock <= 0) throw new EconomyInputError("pesoStock must be a positive number");
  if (!Number.isFinite(fx) || fx <= 0) throw new EconomyInputError("fx must be a positive ARS per USD rate");
  if (!Number.isFinite(shockPct)) throw new EconomyInputError("shockPct must be a number");
  const shockedFx = fx * (1 + shockPct / 100);
  if (shockedFx <= 0) throw new EconomyInputError("the shocked exchange rate must stay positive");
  return {
    kind: "fx-shock-debt",
    label: "Stock en pesos medido en dólares",
    formula: "USD = stock en pesos / tipo de cambio. USD con shock = stock en pesos / (tipo de cambio × (1 + shock/100)).",
    series: [
      {
        id: "derived.fx.shock",
        title: "Dólares por un stock en pesos dado",
        points: [
          { period: "published-fx", value: pesoStock / fx },
          { period: "shocked-fx", value: pesoStock / shockedFx },
        ],
      },
    ],
    notes: [
      `Tipo de cambio publicado ${spanishNumber(fx)}. Shock ${spanishNumber(shockPct)}%. Tipo de cambio con shock ${spanishNumber(shockedFx)}.`,
      "El stock en pesos es un dato que se ingresa. No es una serie de deuda publicada.",
      "Es aritmética. No es un modelo causal del stock de deuda.",
    ],
  };
}

export async function purchasesOff(store: EconomyStore, from: string): Promise<SimulationResult> {
  const start = parseIsoDate(from, "from");
  const rows = latestVintage(await points(store, [GROSS_ID, PURCHASE_ID]));
  const stock = rows.filter((row) => row.seriesId === GROSS_ID).sort((a, b) => a.period.localeCompare(b.period));
  const purchases = rows.filter((row) => row.seriesId === PURCHASE_ID);
  const purchaseByDay = new Map(purchases.map((row) => [row.period, row.value]));
  let cumulative = 0;
  const actual: SimulationResult["series"][number]["points"] = [];
  const simulated: SimulationResult["series"][number]["points"] = [];
  for (const row of stock) {
    actual.push({ period: row.period, value: row.value });
    if (row.period > start) cumulative += purchaseByDay.get(row.period) ?? 0;
    simulated.push({ period: row.period, value: row.value - cumulative });
  }
  return {
    kind: "reserve-purchases-off",
    label: `Reservas si la compra de divisas (variable 78) es cero después de ${start}`,
    formula: "stock simulado(t) = stock publicado(t) − suma de la variable 78 en los días posteriores a la fecha de inicio y hasta t.",
    series: [
      { id: GROSS_ID, title: "Reservas publicadas", points: actual },
      { id: "derived.reserves.purchases-off", title: "Reservas sin esas compras", points: simulated },
    ],
    notes: [
      "Los demás flujos y la valuación siguen en el stock publicado.",
      "La brecha entre las líneas es solo el flujo publicado de compras, acumulado.",
      "Esto no dice qué habrían hecho el tipo de cambio ni las cuentas fiscales.",
    ],
  };
}

export async function retailWholesaleGap(store: EconomyStore, from?: string, to?: string): Promise<Observation[]> {
  const rows = await points(store, ["bcra.monetarias.4", "bcra.monetarias.5"], from, to);
  const wholesale = new Map(
    rows.filter((row) => row.seriesId === "bcra.monetarias.5" && row.value !== 0).map((row) => [row.period, row]),
  );
  const gaps: Observation[] = [];
  for (const retail of rows) {
    if (retail.seriesId !== "bcra.monetarias.4") continue;
    const other = wholesale.get(retail.period);
    if (!other) continue;
    gaps.push({
      seriesId: "derived.fx.retail-wholesale-gap",
      period: retail.period,
      vintage: retail.vintage > other.vintage ? retail.vintage : other.vintage,
      value: retail.value / other.value - 1,
    });
  }
  return gaps;
}
