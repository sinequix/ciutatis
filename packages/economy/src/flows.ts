import type { FlowId } from "./dashboard.js";
import { dayNumber, isoDay, type SeriesIndex } from "./pack.js";
import { indexAtOrBefore, valueAt, type Column } from "./transform.js";

/**
 * Money-flow graphs. Every link is a published number added up over the
 * range, or a remainder that says it is one. A graph never splits a published
 * total into parts the source does not publish. When a series a graph needs is
 * not in the snapshot the graph says which, and draws what it has.
 */

type Text = { es: string; en: string };

/** The two currencies the money map keeps apart. They are never converted into each other. */
export type CircuitUnit = "ARS" | "USD";

export interface FlowNode {
  id: string;
  label: string;
  /** `remainder` is what the published lines leave unexplained. `result` is a balance the graph adds up to. */
  role: "source" | "group" | "hub" | "use" | "result" | "remainder";
  seriesIds?: string[];
  /** Only on the money map: the currency the account is kept in. */
  unit?: CircuitUnit;
}

export interface FlowLink {
  source: string;
  target: string;
  /** Always positive. The direction is the link's. */
  value: number;
  remainder?: boolean;
  /** Only on the money map: a stable name, the currency the amount is in, a label and the series it adds up. */
  id?: string;
  unit?: CircuitUnit;
  label?: string;
  seriesIds?: string[];
}

export interface FlowGraph {
  flow: FlowId;
  title: string;
  unit: string;
  /** Only on the money map: one entry per currency that has links, each drawn on its own scale. */
  bands?: Array<{ unit: CircuitUnit; label: string }>;
  nodes: FlowNode[];
  links: FlowLink[];
  notes: string[];
  /** Series the graph read. */
  seriesIds: string[];
  /** Names of the lines the graph could not read. */
  missing: string[];
  from: string;
  to: string;
}

interface Line {
  /** One series, or several that are added into one line. */
  series: string | string[];
  label: Text;
  /** Key of the group the line is drawn under. */
  group?: string;
}

/** Signed flows into one account, and the published stock whose change they explain. */
interface BalanceSpec {
  type: "balance";
  title: Text;
  unit: string;
  hub: Text;
  factors: Line[];
  stock: { series: string; up: Text; down: Text };
  remainderIn: Text;
  remainderOut: Text;
  notes: Text[];
}

/** Receipts on one side, payments on the other, and the balance between them. */
interface LedgerSpec {
  type: "ledger";
  title: Text;
  unit: string;
  hub: Text;
  groups: Record<string, Text>;
  receipts: Line[];
  payments: Line[];
  /** The published balance of receipts minus payments, when there is one. */
  balance?: string;
  /** A payment made out of that balance: interest, between the primary and the financial result. */
  below?: Line;
  remainderIn: Text;
  remainderOut: Text;
  surplus: Text;
  deficit: Text;
  finalSurplus: Text;
  finalDeficit: Text;
  notes: Text[];
}

type FlowSpec = BalanceSpec | LedgerSpec;

const bcra = (id: number) => `bcra.monetarias.${id}`;
const imig = (key: string) => `sspm.452.${key}`;
const treasury = (key: string) => `sspm.373.9_${key}`;

/** The series each graph reads. The catalog lists them, and a test checks that it does. */
export const FLOW_SPECS: Record<Exclude<FlowId, "circuit">, FlowSpec> = {
  reserves: {
    type: "balance",
    title: { es: "Qué movió las reservas", en: "What moved the reserves" },
    unit: "millones de USD",
    hub: { es: "Reservas del BCRA", en: "BCRA reserves" },
    factors: [
      { series: bcra(78), label: { es: "Compra de divisas", en: "Currency purchases" } },
      { series: bcra(79), label: { es: "Organismos internacionales", en: "International organisations" } },
      { series: bcra(80), label: { es: "Otras operaciones del sector público", en: "Other public-sector operations" } },
      { series: bcra(81), label: { es: "Efectivo mínimo", en: "Reserve requirements" } },
      { series: bcra(82), label: { es: "Otras operaciones", en: "Other operations" } },
    ],
    stock: { series: bcra(1), up: { es: "Suba del stock de reservas", en: "Rise in the reserve stock" }, down: { es: "Caída del stock de reservas", en: "Fall in the reserve stock" } },
    remainderIn: { es: "Resto no explicado (suma)", en: "Unexplained remainder (adds)" },
    remainderOut: { es: "Resto no explicado (resta)", en: "Unexplained remainder (subtracts)" },
    notes: [
      {
        es: "Cada factor es la suma en el rango de una serie diaria del BCRA. A la izquierda, lo que sumó dólares; a la derecha, lo que restó. El resto es el cambio del stock menos esos factores: incluye valuación y lo que el BCRA no desagrega.",
        en: "Each factor is the sum over the range of a daily BCRA series. On the left, what added dollars; on the right, what took them away. The remainder is the change in the stock minus those factors: it includes valuation and what the BCRA does not break out.",
      },
    ],
  },
  "monetary-base": {
    type: "balance",
    title: { es: "Qué movió la base monetaria", en: "What moved the monetary base" },
    unit: "millones de ARS",
    hub: { es: "Base monetaria", en: "Monetary base" },
    factors: [
      { series: bcra(47), label: { es: "Compra de divisas al sector privado", en: "Currency purchases from the private sector" } },
      { series: bcra(48), label: { es: "Compra de divisas al Tesoro", en: "Currency purchases from the Treasury" } },
      { series: bcra(49), label: { es: "Adelantos transitorios al Tesoro", en: "Temporary advances to the Treasury" } },
      { series: bcra(50), label: { es: "Transferencia de utilidades al Tesoro", en: "Profit transfers to the Treasury" } },
      { series: bcra(51), label: { es: "Resto de operaciones con el Tesoro", en: "Other Treasury operations" } },
      { series: bcra(52), label: { es: "Pases", en: "Repos" } },
      { series: bcra(53), label: { es: "LELIQ y NOTALIQ", en: "LELIQ and NOTALIQ" } },
      { series: bcra(54), label: { es: "Redescuentos y adelantos", en: "Rediscounts and advances" } },
      { series: bcra(55), label: { es: "Intereses de pasivos del BCRA", en: "Interest on BCRA liabilities" } },
      { series: bcra(56), label: { es: "LEBAC y NOBAC", en: "LEBAC and NOBAC" } },
      { series: bcra(57), label: { es: "Rescate de cuasimonedas", en: "Redemption of provincial scrip" } },
      { series: bcra(58), label: { es: "Letras fiscales de liquidez", en: "Fiscal liquidity bills" } },
      { series: bcra(59), label: { es: "Otros", en: "Other" } },
    ],
    stock: { series: bcra(15), up: { es: "Expansión de la base", en: "Expansion of the base" }, down: { es: "Contracción de la base", en: "Contraction of the base" } },
    remainderIn: { es: "Resto no explicado (expande)", en: "Unexplained remainder (expands)" },
    remainderOut: { es: "Resto no explicado (contrae)", en: "Unexplained remainder (contracts)" },
    notes: [
      {
        es: "Factores de explicación de la base monetaria que publica el BCRA, sumados en el rango. Un factor a la izquierda emitió pesos y uno a la derecha los absorbió.",
        en: "The BCRA's published factors behind the monetary base, added up over the range. A factor on the left issued pesos and one on the right absorbed them.",
      },
    ],
  },
  fiscal: {
    type: "ledger",
    title: { es: "De dónde entra y adónde va la plata del Estado nacional", en: "Where the national government's money comes from and where it goes" },
    unit: "millones de pesos",
    hub: { es: "Sector público nacional", en: "National public sector" },
    groups: {
      tax: { es: "Ingresos tributarios", en: "Tax revenue" },
      property: { es: "Rentas de la propiedad", en: "Property income" },
      otherRevenue: { es: "Otros ingresos", en: "Other revenue" },
      social: { es: "Prestaciones sociales", en: "Social benefits" },
      subsidies: { es: "Subsidios económicos", en: "Economic subsidies" },
      running: { es: "Gastos de funcionamiento", en: "Operating costs" },
      provinces: { es: "Transferencias a provincias", en: "Transfers to provinces" },
      otherCurrent: { es: "Otros gastos corrientes", en: "Other current spending" },
      capital: { es: "Gastos de capital", en: "Capital spending" },
    },
    receipts: [
      { group: "tax", series: imig("2_IVA_NETO_RROS_0_T_19_67"), label: { es: "IVA neto de reintegros", en: "VAT net of refunds" } },
      { group: "tax", series: imig("2_APORTES_COIAL_0_T_39_29"), label: { es: "Aportes y contribuciones a la seguridad social", en: "Social security contributions" } },
      { group: "tax", series: imig("2_GANANCIASIAS_0_T_9_51"), label: { es: "Ganancias", en: "Income tax" } },
      { group: "tax", series: imig("2_DEBITOS_CRTOS_0_T_16_22"), label: { es: "Débitos y créditos", en: "Bank debits and credits tax" } },
      { group: "tax", series: imig("2_DERECHOS_EION_0_T_20_42"), label: { es: "Derechos de exportación", en: "Export duties" } },
      { group: "tax", series: imig("2_DERECHOS_IION_0_T_20_60"), label: { es: "Derechos de importación", en: "Import duties" } },
      { group: "tax", series: imig("2_COMBUSTIBLLES_0_T_12_97"), label: { es: "Combustibles", en: "Fuel taxes" } },
      { group: "tax", series: imig("2_IMPUESTOS_NOS_0_T_18_87"), label: { es: "Impuestos internos", en: "Excise taxes" } },
      { group: "tax", series: imig("2_BIENES_PERLES_0_T_17_26"), label: { es: "Bienes personales", en: "Wealth tax" } },
      { group: "tax", series: imig("2_RESTO_TRIBIOS_0_T_17_0"), label: { es: "Resto de tributarios", en: "Other taxes" } },
      { group: "property", series: imig("2_FGS_COBRADERO_0_T_53_90"), label: { es: "Rentas del FGS", en: "FGS income" } },
      { group: "property", series: imig("2_RESTO_RENTDAD_0_T_22_24"), label: { es: "Resto de rentas de la propiedad", en: "Other property income" } },
      { group: "otherRevenue", series: imig("2_INGRESOS_NIOS_0_T_23_2"), label: { es: "Ingresos no tributarios", en: "Non-tax revenue" } },
      { group: "otherRevenue", series: imig("2_TRANSFERENTES_0_T_25_22"), label: { es: "Transferencias corrientes recibidas", en: "Current transfers received" } },
      { group: "otherRevenue", series: imig("2_RESTO_INGRTES_0_T_25_96"), label: { es: "Resto de ingresos corrientes", en: "Other current revenue" } },
      { group: "otherRevenue", series: imig("2_INGRESOS_CTAL_0_T_16_75"), label: { es: "Ingresos de capital", en: "Capital revenue" } },
    ],
    payments: [
      { group: "social", series: imig("2_JUBILACIONVAS_0_T_36_18"), label: { es: "Jubilaciones y pensiones contributivas", en: "Contributory pensions" } },
      { group: "social", series: imig("2_ASIGNACIONIJO_0_T_26_67"), label: { es: "Asignaciones familiares y por hijo", en: "Family and child allowances" } },
      { group: "social", series: imig("2_PENSIONES_VAS_0_T_26_164"), label: { es: "Pensiones no contributivas", en: "Non-contributory pensions" } },
      { group: "social", series: imig("2_PRESTACIONSJP_0_T_19_86"), label: { es: "Prestaciones del INSSJP (PAMI)", en: "INSSJP (PAMI) benefits" } },
      { group: "social", series: imig("2_OTROS_PROGMAS_0_T_15_11"), label: { es: "Otros programas sociales", en: "Other social programmes" } },
      { group: "subsidies", series: imig("2_ENERGIAGIA_0_T_7_56"), label: { es: "Subsidios a la energía", en: "Energy subsidies" } },
      { group: "subsidies", series: imig("2_TRANSPORTERTE_0_T_10_32"), label: { es: "Subsidios al transporte", en: "Transport subsidies" } },
      { group: "subsidies", series: imig("2_OTRAS_FUNCNES_0_T_15_25"), label: { es: "Subsidios a otras funciones", en: "Subsidies to other functions" } },
      { group: "running", series: imig("2_SALARIOSIOS_0_T_8_22"), label: { es: "Salarios", en: "Wages" } },
      { group: "running", series: imig("2_OTROS_GASTNTO_0_T_27_55"), label: { es: "Otros gastos de funcionamiento", en: "Other operating costs" } },
      {
        group: "provinces",
        series: [
          imig("2_TRANSFERENIAL_0_T_53_66"),
          imig("2_TRANSFERENIAL_0_T_54_58"),
          imig("2_TRANSFERENION_0_T_46_94"),
          imig("2_TRANSFERENLUD_0_T_42_88"),
          imig("2_TRANSFERENRAS_0_T_42_55"),
        ],
        label: { es: "Corrientes a provincias", en: "Current transfers to provinces" },
      },
      {
        group: "provinces",
        series: [
          imig("3_CAPITAL_ENIAS_0_M_40_18"),
          imig("3_CAPITAL_TRIAS_0_M_43_35"),
          imig("3_CAPITAL_EDIAS_0_M_42_42"),
          imig("3_CAPITAL_VIIAS_0_M_41_41"),
          imig("3_CAPITAL_AGIAS_0_M_59_12"),
          imig("3_CAPITAL_OTIAS_0_M_38_72"),
          imig("3_FONDO_FEDERIO_0_M_23_90"),
        ],
        label: { es: "De capital a provincias (obras)", en: "Capital transfers to provinces (works)" },
      },
      { group: "otherCurrent", series: imig("2_OTROS_CORRDES_0_T_45_79"), label: { es: "Universidades", en: "Universities" } },
      { group: "otherCurrent", series: imig("2_OTROS_CORRCAS_0_T_52_16"), label: { es: "Déficit de empresas públicas", en: "State-owned companies' deficit" } },
      { group: "otherCurrent", series: imig("2_OTROS_CORRSTO_0_T_22_78"), label: { es: "Resto de gastos corrientes", en: "Other current spending" } },
      {
        group: "capital",
        series: [
          imig("2_CAPITAL_ENION_0_T_22_35"),
          imig("3_CAPITAL_TRION_0_M_25_82"),
          imig("3_CAPITAL_EDION_0_M_24_92"),
          imig("3_CAPITAL_VIION_0_M_23_52"),
          imig("3_CAPITAL_AGION_0_M_41_40"),
          imig("3_CAPITAL_OTION_0_M_20_10"),
        ],
        label: { es: "Obra pública de la Nación", en: "Federal public works" },
      },
    ],
    balance: imig("3_RESULTADO_RIO_0_M_18_54"),
    below: { series: imig("3_INTERESES_TOS_0_M_15_62"), label: { es: "Intereses netos de la deuda", en: "Net interest on debt" } },
    remainderIn: { es: "Diferencia con el resultado publicado (suma)", en: "Gap to the published balance (adds)" },
    remainderOut: { es: "Diferencia con el resultado publicado (resta)", en: "Gap to the published balance (subtracts)" },
    surplus: { es: "Superávit primario", en: "Primary surplus" },
    deficit: { es: "Déficit primario (se financia)", en: "Primary deficit (financed)" },
    finalSurplus: { es: "Superávit financiero", en: "Financial surplus" },
    finalDeficit: { es: "Déficit financiero (se financia)", en: "Financial deficit (financed)" },
    notes: [
      {
        es: "Informe Mensual de Ingresos y Gastos (IMIG), base caja, pesos corrientes sumados en el rango. No está ajustado por inflación: en un rango largo pesan más los meses recientes. El resultado primario es el publicado; si las líneas no suman ese número, la diferencia se dibuja aparte.",
        en: "Monthly revenue and spending report (IMIG), cash basis, current pesos added up over the range. Not adjusted for inflation: in a long range the recent months weigh more. The primary balance is the published one; when the lines do not add up to it, the gap is drawn on its own.",
      },
      {
        es: "Los intereses son los netos que publica el IMIG. No incluyen los que capitalizan dentro de letras y bonos (LECAP, BONCAP), que se pagan al vencimiento como amortización.",
        en: "Interest is the net figure the IMIG publishes. It leaves out interest that capitalises inside bills and bonds (LECAP, BONCAP), which is paid at maturity as principal.",
      },
    ],
  },
  debt: {
    type: "ledger",
    title: { es: "Deuda del Tesoro: lo que se tomó y lo que se pagó", en: "Treasury debt: what was borrowed and what was repaid" },
    unit: "millones de pesos",
    hub: { es: "Tesoro nacional", en: "National Treasury" },
    groups: {},
    receipts: [
      { series: treasury("FTES_FIN_E017__47_91"), label: { es: "Endeudamiento en moneda local", en: "Borrowing in local currency" } },
      { series: treasury("FTES_FIN_E017__49_69"), label: { es: "Endeudamiento en moneda extranjera", en: "Borrowing in foreign currency" } },
    ],
    payments: [
      { series: treasury("AP_FIN_AMO017__50_63"), label: { es: "Amortización en moneda local", en: "Repayment in local currency" } },
      { series: treasury("AP_FIN_AMO017__52_56"), label: { es: "Amortización en moneda extranjera", en: "Repayment in foreign currency" } },
    ],
    remainderIn: { es: "Diferencia", en: "Gap" },
    remainderOut: { es: "Diferencia", en: "Gap" },
    surplus: { es: "Endeudamiento neto (deuda nueva)", en: "Net borrowing (new debt)" },
    deficit: { es: "Cancelación neta (pagada con otros recursos)", en: "Net repayment (paid from other resources)" },
    finalSurplus: { es: "Endeudamiento neto (deuda nueva)", en: "Net borrowing (new debt)" },
    finalDeficit: { es: "Cancelación neta (pagada con otros recursos)", en: "Net repayment (paid from other resources)" },
    notes: [
      {
        es: "Fuentes y aplicaciones financieras del Tesoro nacional (esquema Ahorro-Inversión-Financiamiento), base caja, pesos corrientes. Lo que se tomó y alcanzó para pagar vencimientos es refinanciación (rollover); lo que sobra es deuda nueva.",
        en: "Financing sources and uses of the national Treasury (savings-investment-financing account), cash basis, current pesos. What was borrowed and covered maturities is refinancing (rollover); what is left over is new debt.",
      },
      {
        es: "Incluye canjes y todo tipo de operación, no solo licitaciones. Hacienda no publica vencimientos ni rollover por licitación.",
        en: "It includes swaps and every kind of operation, not only auctions. The Treasury does not publish maturities or rollover per auction.",
      },
    ],
  },
};

const seriesOf = (line: Line): string[] => (Array.isArray(line.series) ? line.series : [line.series]);

/** Every series a graph reads. */
export function flowSeriesIds(flow: FlowId): string[] {
  if (flow === "circuit") return circuitSeriesIds();
  const spec = FLOW_SPECS[flow];
  if (spec.type === "balance") return [...spec.factors.flatMap(seriesOf), spec.stock.series];
  return [
    ...spec.receipts.flatMap(seriesOf),
    ...spec.payments.flatMap(seriesOf),
    ...(spec.balance ? [spec.balance] : []),
    ...(spec.below ? seriesOf(spec.below) : []),
  ];
}

/**
 * Adds a flow series over the range. A daily flow counts the days after the
 * first one, because the stock on the first day already has that day's flow.
 * A monthly flow counts every month dated inside the range.
 */
function sumOver(column: Column | undefined, daily: boolean, fromDay: number, toDay: number): number | null {
  if (!column) return null;
  const start = indexAtOrBefore(column.days, daily ? fromDay : fromDay - 1) + 1;
  const end = indexAtOrBefore(column.days, toDay) + 1;
  if (end <= start) return null;
  let total = 0;
  for (let position = start; position < end; position += 1) total += column.values[position] ?? 0;
  return total;
}

const pick = (text: Text, locale: "es" | "en") => text[locale];

/** A link this small is rounding, not money. */
const EPSILON = 1e-6;

export function buildFlow(index: SeriesIndex, flow: FlowId, range: { from: string; to: string }, locale: "es" | "en"): FlowGraph {
  if (flow === "circuit") return buildCircuit(index, range, locale);
  const spec = FLOW_SPECS[flow];
  const fromDay = dayNumber(range.from);
  const toDay = dayNumber(range.to);
  const nodes: FlowNode[] = [];
  const links: FlowLink[] = [];
  const missing: string[] = [];
  const used = new Set<string>();
  const HUB = "hub";

  const readSeries = (id: string): number | null => {
    const meta = index.get(id);
    if (!meta || !index.has(id)) return null;
    const value = sumOver(index.column(id), meta.frequency === "D", fromDay, toDay);
    if (value != null) used.add(id);
    return value;
  };
  /** A line made of several series is read when at least one of them has data. */
  const readLine = (line: Line): number | null => {
    let total = 0;
    let any = false;
    for (const id of seriesOf(line)) {
      const value = readSeries(id);
      if (value == null) continue;
      any = true;
      total += value;
    }
    if (!any) missing.push(pick(line.label, locale));
    return any ? total : null;
  };
  const node = (id: string, label: string, role: FlowNode["role"], seriesIds?: string[]) => {
    if (!nodes.some((item) => item.id === id)) nodes.push({ id, label, role, ...(seriesIds ? { seriesIds } : {}) });
  };
  const link = (source: string, target: string, value: number, remainder = false) => {
    if (value > EPSILON) links.push({ source, target, value, ...(remainder ? { remainder: true } : {}) });
  };

  if (spec.type === "balance") {
    const read = spec.factors
      .map((factor) => ({ factor, value: readLine(factor) }))
      .filter((item): item is { factor: Line; value: number } => item.value != null);
    const explained = read.reduce((sum, item) => sum + item.value, 0);
    const stock = index.has(spec.stock.series) ? index.column(spec.stock.series) : undefined;
    const first = stock ? valueAt(stock, fromDay) : null;
    const last = stock ? valueAt(stock, toDay) : null;
    const change = first && last ? last.value - first.value : null;
    const remainder = change == null ? 0 : change - explained;
    const ins = read.filter((item) => item.value > EPSILON).sort((a, b) => b.value - a.value);
    const outs = read.filter((item) => item.value < -EPSILON).sort((a, b) => a.value - b.value);

    for (const { factor, value } of ins) {
      const id = seriesOf(factor)[0] as string;
      node(id, pick(factor.label, locale), "source", seriesOf(factor));
      link(id, HUB, value);
    }
    if (change != null && change < -EPSILON) {
      node("stock", pick(spec.stock.down, locale), "result", [spec.stock.series]);
      link("stock", HUB, -change);
    }
    if (remainder > EPSILON) {
      node("remainder", pick(spec.remainderIn, locale), "remainder");
      link("remainder", HUB, remainder, true);
    }
    node(HUB, pick(spec.hub, locale), "hub");
    if (change != null && change > EPSILON) {
      node("stock", pick(spec.stock.up, locale), "result", [spec.stock.series]);
      link(HUB, "stock", change);
    }
    for (const { factor, value } of outs) {
      const id = seriesOf(factor)[0] as string;
      node(id, pick(factor.label, locale), "use", seriesOf(factor));
      link(HUB, id, -value);
    }
    if (remainder < -EPSILON) {
      node("remainder", pick(spec.remainderOut, locale), "remainder");
      link(HUB, "remainder", -remainder, true);
    }
    if (change == null) missing.push(index.get(spec.stock.series)?.title ?? spec.stock.series);
    else used.add(spec.stock.series);
  } else {
    const side = (lines: Line[], incoming: boolean): number => {
      let total = 0;
      const groupTotals = new Map<string, number>();
      for (const line of lines) {
        const value = readLine(line);
        // A line that reads zero or negative over the range is left out of the drawing and of the total it feeds.
        if (value == null || !(value > EPSILON)) continue;
        total += value;
        const id = seriesOf(line)[0] as string;
        const group = line.group && spec.groups[line.group] ? `group.${line.group}` : null;
        if (group && line.group) {
          node(group, pick(spec.groups[line.group] as Text, locale), "group");
          groupTotals.set(group, (groupTotals.get(group) ?? 0) + value);
        }
        node(id, pick(line.label, locale), incoming ? "source" : "use", seriesOf(line));
        if (incoming) link(id, group ?? HUB, value);
        else link(group ?? HUB, id, value);
      }
      for (const [group, value] of groupTotals) {
        if (incoming) link(group, HUB, value);
        else link(HUB, group, value);
      }
      return total;
    };
    const receipts = side(spec.receipts, true);
    node(HUB, pick(spec.hub, locale), "hub");
    const payments = side(spec.payments, false);
    if (receipts > EPSILON || payments > EPSILON) {
      const published = spec.balance ? readSeries(spec.balance) : null;
      if (spec.balance && published == null) missing.push(index.get(spec.balance)?.title ?? spec.balance);
      const balance = published ?? receipts - payments;
      const remainder = balance - (receipts - payments);
      if (remainder > EPSILON) {
        node("remainder", pick(spec.remainderIn, locale), "remainder");
        link("remainder", HUB, remainder, true);
      } else if (remainder < -EPSILON) {
        node("remainder", pick(spec.remainderOut, locale), "remainder");
        link(HUB, "remainder", -remainder, true);
      }
      const below = spec.below ? readLine(spec.below) : null;
      if (spec.below && below != null && below > EPSILON) {
        const paidId = seriesOf(spec.below)[0] as string;
        if (balance > EPSILON) {
          node("balance", pick(spec.surplus, locale), "result", spec.balance ? [spec.balance] : undefined);
          link(HUB, "balance", balance);
          node(paidId, pick(spec.below.label, locale), "use", seriesOf(spec.below));
          link("balance", paidId, Math.min(balance, below));
          if (balance - below > EPSILON) {
            node("final", pick(spec.finalSurplus, locale), "result");
            link("balance", "final", balance - below);
          } else if (below - balance > EPSILON) {
            node("final", pick(spec.finalDeficit, locale), "result");
            link("final", paidId, below - balance);
          }
        } else {
          if (balance < -EPSILON) {
            node("balance", pick(spec.deficit, locale), "result", spec.balance ? [spec.balance] : undefined);
            link("balance", HUB, -balance);
          }
          // Interest is paid with financing when there is no primary surplus to pay it from.
          node("final", pick(spec.finalDeficit, locale), "result");
          node(paidId, pick(spec.below.label, locale), "use", seriesOf(spec.below));
          link("final", paidId, below);
        }
      } else if (balance > EPSILON) {
        node("balance", pick(spec.below ? spec.surplus : spec.finalSurplus, locale), "result", spec.balance ? [spec.balance] : undefined);
        link(HUB, "balance", balance);
      } else if (balance < -EPSILON) {
        node("balance", pick(spec.below ? spec.deficit : spec.finalDeficit, locale), "result", spec.balance ? [spec.balance] : undefined);
        link("balance", HUB, -balance);
      }
    }
  }

  const linked = new Set(links.flatMap((item) => [item.source, item.target]));
  return {
    flow,
    title: pick(spec.title, locale),
    unit: spec.unit,
    nodes: nodes.filter((item) => linked.has(item.id)),
    links,
    notes: spec.notes.map((note) => pick(note, locale)),
    seriesIds: [...used],
    missing,
    from: isoDay(fromDay),
    to: isoDay(toDay),
  };
}

export interface PlacedNode extends FlowNode {
  layer: number;
  x: number;
  y: number;
  width: number;
  height: number;
  value: number;
}

export interface PlacedLink extends FlowLink {
  path: string;
  thickness: number;
}

export interface FlowLayout {
  width: number;
  height: number;
  layers: number;
  nodes: PlacedNode[];
  links: PlacedLink[];
}

/**
 * Places a graph as columns of bars joined by ribbons. A node's column is the
 * longest path that reaches it, so money always reads left to right, and a
 * node nothing flows into sits right before what it feeds. Bars keep the
 * order the graph lists them in. Bar heights and ribbon widths share one
 * scale: the fullest column fills the height.
 */
export function layoutFlow(graph: Pick<FlowGraph, "nodes" | "links">, width: number, height: number, options: { nodeWidth?: number; gap?: number } = {}): FlowLayout {
  const nodeWidth = options.nodeWidth ?? 12;
  const gap = options.gap ?? 10;
  const layer = new Map<string, number>();
  for (const node of graph.nodes) layer.set(node.id, 0);
  // Longest path, with a pass limit so a cycle in bad input cannot loop.
  for (let pass = 0; pass <= graph.nodes.length; pass += 1) {
    let moved = false;
    for (const link of graph.links) {
      const next = (layer.get(link.source) ?? 0) + 1;
      if (next > (layer.get(link.target) ?? 0)) {
        layer.set(link.target, next);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const fed = new Set(graph.links.map((link) => link.target));
  for (const node of graph.nodes) {
    if (fed.has(node.id)) continue;
    const targets = graph.links.filter((link) => link.source === node.id).map((link) => layer.get(link.target) ?? 0);
    if (targets.length > 0) layer.set(node.id, Math.max(0, Math.min(...targets) - 1));
  }
  const last = Math.max(0, ...layer.values());
  const total = (id: string, key: "source" | "target") => graph.links.reduce((sum, link) => sum + (link[key] === id ? link.value : 0), 0);
  const size = (id: string) => Math.max(total(id, "source"), total(id, "target"));
  const columns: string[][] = Array.from({ length: last + 1 }, () => []);
  for (const node of graph.nodes) columns[layer.get(node.id) ?? 0]?.push(node.id);

  let scale = Number.POSITIVE_INFINITY;
  for (const column of columns) {
    const sum = column.reduce((value, id) => value + size(id), 0);
    if (sum <= 0) continue;
    const room = height - gap * Math.max(0, column.length - 1);
    scale = Math.min(scale, Math.max(room, height * 0.3) / sum);
  }
  if (!Number.isFinite(scale) || scale <= 0) scale = 0;
  const step = last > 0 ? (width - nodeWidth) / last : 0;
  const placed = new Map<string, PlacedNode>();
  columns.forEach((column, position) => {
    const bars = column.map((id) => Math.max(1, size(id) * scale));
    const room = height - bars.reduce((sum, bar) => sum + bar, 0);
    // A crowded column closes its gaps instead of running past the bottom.
    const space = column.length > 1 ? Math.max(1, Math.min(gap, room / (column.length - 1))) : 0;
    let y = Math.max(0, (room - space * Math.max(0, column.length - 1)) / 2);
    column.forEach((id, order) => {
      const node = graph.nodes.find((item) => item.id === id);
      if (!node) return;
      const tall = bars[order] as number;
      placed.set(id, { ...node, layer: position, x: position * step, y, width: nodeWidth, height: tall, value: size(id) });
      y += tall + space;
    });
  });

  // Ribbons leave a bar in the order of the bars they reach, and enter in the order of the bars they come from.
  const top = (id: string) => placed.get(id)?.y ?? 0;
  const leaving = [...graph.links].sort((a, b) => top(a.target) - top(b.target));
  const entering = [...graph.links].sort((a, b) => top(a.source) - top(b.source));
  const outAt = new Map<string, number>();
  const inAt = new Map<string, number>();
  const sourceOffset = new Map<FlowLink, number>();
  const targetOffset = new Map<FlowLink, number>();
  for (const link of leaving) {
    const used = outAt.get(link.source) ?? 0;
    sourceOffset.set(link, used);
    outAt.set(link.source, used + link.value * scale);
  }
  for (const link of entering) {
    const used = inAt.get(link.target) ?? 0;
    targetOffset.set(link, used);
    inAt.set(link.target, used + link.value * scale);
  }
  const links: PlacedLink[] = [];
  for (const link of graph.links) {
    const source = placed.get(link.source);
    const target = placed.get(link.target);
    if (!source || !target) continue;
    const thickness = Math.max(1, link.value * scale);
    const y0 = source.y + (sourceOffset.get(link) ?? 0) + thickness / 2;
    const y1 = target.y + (targetOffset.get(link) ?? 0) + thickness / 2;
    const x0 = source.x + source.width;
    const x1 = target.x;
    const mid = (x0 + x1) / 2;
    links.push({ ...link, thickness, path: `M${x0.toFixed(1)},${y0.toFixed(1)}C${mid.toFixed(1)},${y0.toFixed(1)} ${mid.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}` });
  }
  return { width, height, layers: last + 1, nodes: [...placed.values()], links };
}

/** Every node and link on a path through `nodeId`: what feeds it and what it feeds. Links are positions in `graph.links`. */
export function traceFlow(
  graph: Pick<FlowGraph, "links">,
  nodeId: string,
): { nodes: Set<string>; links: Set<number>; before: Map<string, number>; after: Map<string, number> } {
  const nodes = new Set<string>([nodeId]);
  const links = new Set<number>();
  /** Fewest links between a node and the one traced, going back to what feeds it and forward to what it feeds. */
  const before = new Map<string, number>();
  const after = new Map<string, number>();
  const walk = (from: "source" | "target", to: "source" | "target", hops: Map<string, number>) => {
    let frontier = [nodeId];
    const seen = new Set<string>([nodeId]);
    let depth = 0;
    while (frontier.length > 0) {
      depth += 1;
      const next: string[] = [];
      for (const current of frontier) {
        graph.links.forEach((link, position) => {
          if (link[from] !== current) return;
          links.add(position);
          nodes.add(link[to]);
          if (!seen.has(link[to])) {
            seen.add(link[to]);
            hops.set(link[to], depth);
            next.push(link[to]);
          }
        });
      }
      frontier = next;
    }
  };
  walk("source", "target", after);
  walk("target", "source", before);
  return { nodes, links, before, after };
}

// ── The money map ──────────────────────────────────────────────────────────
//
// The four ledgers above joined by account. A link between two accounts is a
// published series that is, by its own definition, a flow between them, or the
// sum of several that are. Money is fungible: a link never says that the peso
// that entered an account is the one that left it. What the published lines do
// not reconcile is a remainder, drawn as such. Pesos and dollars are never
// converted: each currency is its own band with its own scale.

interface CircuitNodeSpec {
  label: Text;
  role: FlowNode["role"];
  unit: CircuitUnit;
}

interface CircuitEdge {
  id: string;
  from: string;
  to: string;
  series: string[];
  label: Text;
  /** A signed series: a positive total flows from `from` to `to`, a negative one the other way. */
  signed: boolean;
}

interface CircuitSpec {
  nodes: Record<string, CircuitNodeSpec>;
  edges: CircuitEdge[];
  /** The published stocks the two central accounts close against. */
  stocks: { base: string; reserves: string };
}

/** Top to bottom order of the accounts inside a band. Both columns of a band follow it. */
export const CIRCUIT_ORDER: readonly string[] = [
  "in.tax",
  "in.property",
  "in.otherRevenue",
  "base",
  "creditors",
  "treasury",
  "bcra",
  "market",
  "banks",
  "otherOps",
  "out.social",
  "out.subsidies",
  "out.running",
  "out.provinces",
  "out.otherCurrent",
  "out.capital",
  "rest.treasury",
  "rest.bcra",
  "fx",
  "ifi",
  "publicUsd",
  "requirement",
  "otherUsd",
  "reserves",
  "stock",
  "rest.reserves",
];

const CIRCUIT_REMAINDER: Record<string, { in: Text; out: Text }> = {
  treasury: {
    in: { es: "Resto del Tesoro, sin explicar (suma)", en: "Treasury remainder, unexplained (adds)" },
    out: { es: "Resto del Tesoro, sin explicar (resta)", en: "Treasury remainder, unexplained (subtracts)" },
  },
  bcra: {
    in: { es: "Resto de la base, sin explicar (suma)", en: "Monetary base remainder, unexplained (adds)" },
    out: { es: "Resto de la base, sin explicar (resta)", en: "Monetary base remainder, unexplained (subtracts)" },
  },
  reserves: {
    in: { es: "Resto de las reservas, sin explicar (suma)", en: "Reserves remainder, unexplained (adds)" },
    out: { es: "Resto de las reservas, sin explicar (resta)", en: "Reserves remainder, unexplained (subtracts)" },
  },
};

const CIRCUIT_HUBS: Array<{ id: string; unit: CircuitUnit }> = [
  { id: "treasury", unit: "ARS" },
  { id: "bcra", unit: "ARS" },
  { id: "reserves", unit: "USD" },
];

const CIRCUIT_TITLE: Text = { es: "Mapa del dinero", en: "Money map" };
const CIRCUIT_UNIT: Text = { es: "millones de ARS y millones de USD, cada uno en su escala", en: "millions of ARS and millions of USD, each on its own scale" };
const CIRCUIT_BANDS: Record<CircuitUnit, Text> = {
  ARS: { es: "Pesos · millones de ARS", en: "Pesos · millions of ARS" },
  USD: { es: "Dólares · millones de USD", en: "Dollars · millions of USD" },
};
const CIRCUIT_BASE_DELTA: { up: Text; down: Text } = {
  up: { es: "Variación publicada de la base: expansión", en: "Published change in the base: expansion" },
  down: { es: "Variación publicada de la base: contracción", en: "Published change in the base: contraction" },
};
const CIRCUIT_NOTES: Text[] = [
  {
    es: "Une las cuentas de los cuatro circuitos. Cada flecha es una serie publicada sumada en el rango (o varias sumadas), o un resto marcado como tal. Solo se une un par de cuentas donde una serie publicada es, por definición, un flujo entre ellas: las operaciones de la base monetaria con el Tesoro (compra de divisas al Tesoro, adelantos transitorios, transferencia de utilidades y resto), y los intereses, el endeudamiento y la amortización con los acreedores. A la izquierda de cada banda está quien paga y a la derecha quien recibe; cada cuenta aparece en las dos columnas. Resaltar una ruta muestra qué cuentas están conectadas, no que el mismo dinero haya pasado por todas: el dinero es fungible.",
    en: "It joins the accounts of the four circuits. Each arrow is a published series added up over the range (or several added together), or a remainder marked as one. Two accounts are joined only where a published series is, by its own definition, a flow between them: the monetary base's operations with the Treasury (currency purchases from the Treasury, temporary advances, profit transfers and the rest), and interest, borrowing and repayment with creditors. On the left of each band is who pays and on the right who receives; each account appears in both columns. Highlighting a route shows which accounts are connected, not that the same money went through all of them: money is fungible.",
  },
  {
    es: "Pesos y dólares no se convierten ni se suman. La banda de arriba está en millones de ARS y la de abajo en millones de USD, cada una con su propia escala: el ancho de una cinta de una banda no se compara con el de la otra. Entre las dos bandas no hay ningún vínculo: la compra de divisas aparece una vez en pesos (lo que pagó el BCRA) y otra en dólares (lo que entró a las reservas), y ninguna serie publicada une una con la otra.",
    en: "Pesos and dollars are neither converted nor added. The top band is in millions of ARS and the bottom one in millions of USD, each on its own scale: the width of a ribbon in one band is not comparable with one in the other. There is no link between the two bands: currency purchases appear once in pesos (what the BCRA paid) and once in dollars (what entered the reserves), and no published series ties one to the other.",
  },
  {
    es: "El Tesoro junta el informe mensual de ingresos y gastos (IMIG, base caja), las fuentes y aplicaciones financieras (deuda) y las operaciones con el BCRA. Son informes distintos y no cierran: lo que falta para que lo que entra sea igual a lo que sale se dibuja como resto, y puede incluir cambios de caja y diferencias entre informes. Las transferencias de utilidades del BCRA y los adelantos transitorios pueden estar también dentro de los ingresos o del endeudamiento del informe fiscal: si es así se cuentan dos veces entre las entradas del Tesoro y el resto lo muestra; con las series publicadas no se pueden separar. Los intereses son los netos del IMIG y no incluyen los que capitalizan en letras y bonos.",
    en: "The Treasury joins the monthly revenue and spending report (IMIG, cash basis), the financing sources and uses (debt) and the operations with the BCRA. They are different reports and do not close: what is missing for inflows to equal outflows is drawn as a remainder, and it may include changes in cash and differences between reports. The BCRA's profit transfers and temporary advances may also sit inside the revenue or borrowing of the fiscal report: if so they are counted twice among the Treasury's inflows and the remainder shows it; published series cannot separate them. Interest is the IMIG's net figure and leaves out interest that capitalises inside bills and bonds.",
  },
  {
    es: "El BCRA y las reservas cierran contra la variación publicada de su stock (base monetaria y reservas): el resto es esa variación menos la suma de los factores publicados, e incluye valuación y lo que el BCRA no desagrega. Un factor positivo de la base es dinero que el BCRA entrega; uno negativo, dinero que absorbe.",
    en: "The BCRA and the reserves close against the published change in their stock (monetary base and reserves): the remainder is that change minus the sum of the published factors, and includes valuation and what the BCRA does not break out. A positive base factor is money the BCRA hands out; a negative one is money it takes in.",
  },
];

let circuitCache: CircuitSpec | null = null;

function circuitSpec(): CircuitSpec {
  if (circuitCache) return circuitCache;
  const get = <T extends FlowSpec["type"]>(id: Exclude<FlowId, "circuit">, type: T) => {
    const spec = FLOW_SPECS[id];
    if (spec.type !== type) throw new Error(`The ${id} flow is not a ${type} flow`);
    return spec as Extract<FlowSpec, { type: T }>;
  };
  const fiscal = get("fiscal", "ledger");
  const debt = get("debt", "ledger");
  const base = get("monetary-base", "balance");
  const reserves = get("reserves", "balance");
  const nodes: Record<string, CircuitNodeSpec> = {};
  const edges: CircuitEdge[] = [];

  nodes.treasury = { label: { es: "Tesoro nacional", en: "National Treasury" }, role: "hub", unit: "ARS" };
  nodes.bcra = { label: { es: "BCRA (base monetaria)", en: "BCRA (monetary base)" }, role: "hub", unit: "ARS" };
  nodes.creditors = { label: { es: "Acreedores de la deuda", en: "Debt creditors" }, role: "use", unit: "ARS" };
  nodes.market = { label: { es: "Sector privado (compra de divisas)", en: "Private sector (currency purchases)" }, role: "use", unit: "ARS" };
  nodes.banks = { label: { es: "Entidades financieras", en: "Financial institutions" }, role: "use", unit: "ARS" };
  nodes.otherOps = { label: { es: "Cuasimonedas, letras de liquidez y otros", en: "Scrip, liquidity bills and other" }, role: "use", unit: "ARS" };
  nodes.base = { label: CIRCUIT_BASE_DELTA.up, role: "result", unit: "ARS" };
  nodes["rest.treasury"] = { label: CIRCUIT_REMAINDER.treasury?.in as Text, role: "remainder", unit: "ARS" };
  nodes["rest.bcra"] = { label: CIRCUIT_REMAINDER.bcra?.in as Text, role: "remainder", unit: "ARS" };

  // The revenue and spending groups of the fiscal report, one account each.
  for (const key of ["tax", "property", "otherRevenue"]) {
    const group = fiscal.groups[key] as Text;
    nodes[`in.${key}`] = { label: group, role: "source", unit: "ARS" };
    const lines = fiscal.receipts.filter((line) => line.group === key);
    edges.push({ id: `fiscal.${key}`, from: `in.${key}`, to: "treasury", series: lines.flatMap(seriesOf), label: group, signed: false });
  }
  for (const key of ["social", "subsidies", "running", "provinces", "otherCurrent", "capital"]) {
    const group = fiscal.groups[key] as Text;
    nodes[`out.${key}`] = { label: group, role: "use", unit: "ARS" };
    const lines = fiscal.payments.filter((line) => line.group === key);
    edges.push({ id: `fiscal.${key}`, from: "treasury", to: `out.${key}`, series: lines.flatMap(seriesOf), label: group, signed: false });
  }
  if (fiscal.below) edges.push({ id: `fiscal.interest`, from: "treasury", to: "creditors", series: seriesOf(fiscal.below), label: fiscal.below.label, signed: false });
  // Borrowing comes in from the creditors and repayment goes back to them.
  for (const line of debt.receipts) edges.push({ id: `debt.${seriesOf(line)[0]}`, from: "creditors", to: "treasury", series: seriesOf(line), label: line.label, signed: false });
  for (const line of debt.payments) edges.push({ id: `debt.${seriesOf(line)[0]}`, from: "treasury", to: "creditors", series: seriesOf(line), label: line.label, signed: false });

  // The base's factors. The ones that are operations with the Treasury join the two ledgers.
  const baseCounterparty: Record<string, string> = {
    [bcra(47)]: "market",
    [bcra(48)]: "treasury",
    [bcra(49)]: "treasury",
    [bcra(50)]: "treasury",
    [bcra(51)]: "treasury",
    [bcra(52)]: "banks",
    [bcra(53)]: "banks",
    [bcra(54)]: "banks",
    [bcra(55)]: "banks",
    [bcra(56)]: "banks",
    [bcra(57)]: "otherOps",
    [bcra(58)]: "otherOps",
    [bcra(59)]: "otherOps",
  };
  for (const line of base.factors) {
    const id = seriesOf(line)[0] as string;
    const to = baseCounterparty[id];
    if (to) edges.push({ id: `base.${id}`, from: "bcra", to, series: seriesOf(line), label: line.label, signed: true });
  }

  // The reserves' factors, in dollars.
  nodes.reserves = { label: reserves.hub, role: "hub", unit: "USD" };
  nodes.stock = { label: reserves.stock.up, role: "result", unit: "USD" };
  nodes["rest.reserves"] = { label: CIRCUIT_REMAINDER.reserves?.in as Text, role: "remainder", unit: "USD" };
  nodes.fx = { label: { es: "Mercado de cambios (compra de divisas)", en: "Currency market (purchases)" }, role: "source", unit: "USD" };
  nodes.ifi = { label: { es: "Organismos internacionales", en: "International organisations" }, role: "source", unit: "USD" };
  nodes.publicUsd = { label: { es: "Sector público (otras operaciones)", en: "Public sector (other operations)" }, role: "source", unit: "USD" };
  nodes.requirement = { label: { es: "Entidades financieras (efectivo mínimo)", en: "Financial institutions (reserve requirements)" }, role: "source", unit: "USD" };
  nodes.otherUsd = { label: { es: "Otras operaciones en dólares", en: "Other operations in dollars" }, role: "source", unit: "USD" };
  const reserveCounterparty: Record<string, string> = {
    [bcra(78)]: "fx",
    [bcra(79)]: "ifi",
    [bcra(80)]: "publicUsd",
    [bcra(81)]: "requirement",
    [bcra(82)]: "otherUsd",
  };
  for (const line of reserves.factors) {
    const id = seriesOf(line)[0] as string;
    const from = reserveCounterparty[id];
    if (from) edges.push({ id: `reserves.${id}`, from, to: "reserves", series: seriesOf(line), label: line.label, signed: true });
  }

  circuitCache = { nodes, edges, stocks: { base: base.stock.series, reserves: reserves.stock.series } };
  return circuitCache;
}

/** Every series the money map reads: the lines of the four ledgers and the two stocks. */
function circuitSeriesIds(): string[] {
  const spec = circuitSpec();
  return [...new Set([...spec.edges.flatMap((edge) => edge.series), spec.stocks.base, spec.stocks.reserves])];
}

function buildCircuit(index: SeriesIndex, range: { from: string; to: string }, locale: "es" | "en"): FlowGraph {
  const spec = circuitSpec();
  const fromDay = dayNumber(range.from);
  const toDay = dayNumber(range.to);
  const links: FlowLink[] = [];
  const missing: string[] = [];
  const used = new Set<string>();
  const labels = new Map<string, string>();
  const unitOf = (id: string): CircuitUnit => spec.nodes[id]?.unit ?? "ARS";

  const readSeries = (id: string): number | null => {
    const meta = index.get(id);
    if (!meta || !index.has(id)) return null;
    const value = sumOver(index.column(id), meta.frequency === "D", fromDay, toDay);
    if (value != null) used.add(id);
    return value;
  };
  const add = (id: string, source: string, target: string, value: number, label: string, series: string[], remainder = false) => {
    if (!(value > EPSILON)) return;
    links.push({ id, source, target, value, unit: unitOf(source), label, seriesIds: series, ...(remainder ? { remainder: true } : {}) });
  };

  for (const edge of spec.edges) {
    let total = 0;
    const read: string[] = [];
    for (const id of edge.series) {
      const value = readSeries(id);
      if (value == null) continue;
      read.push(id);
      total += value;
    }
    const label = pick(edge.label, locale);
    if (read.length === 0) {
      missing.push(label);
      continue;
    }
    if (!edge.signed) add(edge.id, edge.from, edge.to, total, label, read);
    else if (total > EPSILON) add(edge.id, edge.from, edge.to, total, label, read);
    else if (total < -EPSILON) add(edge.id, edge.to, edge.from, -total, label, read);
  }

  /** The published change of a stock over the range, or null when the snapshot has no such change. */
  const change = (stock: string): number | null => {
    const column = index.has(stock) ? index.column(stock) : undefined;
    const first = column ? valueAt(column, fromDay) : null;
    const last = column ? valueAt(column, toDay) : null;
    if (!first || !last) {
      missing.push(index.get(stock)?.title ?? stock);
      return null;
    }
    used.add(stock);
    return last.value - first.value;
  };
  const baseChange = change(spec.stocks.base);
  if (baseChange != null) {
    // Pesos the base grew by are what the BCRA put out net: they feed the account. A fall is what it took in.
    if (baseChange > EPSILON) add("base.delta", "base", "bcra", baseChange, pick(CIRCUIT_BASE_DELTA.up, locale), [spec.stocks.base]);
    else if (baseChange < -EPSILON) {
      labels.set("base", pick(CIRCUIT_BASE_DELTA.down, locale));
      add("base.delta", "bcra", "base", -baseChange, pick(CIRCUIT_BASE_DELTA.down, locale), [spec.stocks.base]);
    }
  }
  const reservesChange = change(spec.stocks.reserves);
  if (reservesChange != null) {
    const reserves = FLOW_SPECS.reserves as BalanceSpec;
    if (reservesChange > EPSILON) add("reserves.delta", "reserves", "stock", reservesChange, pick(reserves.stock.up, locale), [spec.stocks.reserves]);
    else if (reservesChange < -EPSILON) {
      labels.set("stock", pick(reserves.stock.down, locale));
      add("reserves.delta", "stock", "reserves", -reservesChange, pick(reserves.stock.down, locale), [spec.stocks.reserves]);
    }
  }

  // Every central account is closed with a remainder: what comes in minus what goes out. The stocks are
  // what the BCRA and the reserves close against, so they are left open when that stock was not read.
  const open = new Set<string>();
  if (baseChange == null) open.add("bcra");
  if (reservesChange == null) open.add("reserves");
  for (const hub of CIRCUIT_HUBS) {
    if (open.has(hub.id) || !links.some((link) => link.source === hub.id || link.target === hub.id)) continue;
    const into = links.reduce((sum, link) => sum + (link.target === hub.id ? link.value : 0), 0);
    const out = links.reduce((sum, link) => sum + (link.source === hub.id ? link.value : 0), 0);
    // What the account is short of is what the remainder adds; what it has left over, the remainder takes.
    const gap = out - into;
    // Series keep ten significant digits, so a gap this small against what flows is rounding, not money. Nor is a gap
    // under half a million, which the figures round to zero: a remainder of "0" would be a ribbon with nothing in it.
    const noise = Math.max(EPSILON, 1e-7 * Math.max(into, out), 0.5);
    const text = CIRCUIT_REMAINDER[hub.id] as { in: Text; out: Text };
    const rest = `rest.${hub.id}`;
    if (gap > noise) {
      labels.set(rest, pick(text.in, locale));
      add(`${rest}.in`, rest, hub.id, gap, pick(text.in, locale), [], true);
    } else if (gap < -noise) {
      labels.set(rest, pick(text.out, locale));
      add(`${rest}.out`, hub.id, rest, -gap, pick(text.out, locale), [], true);
    }
  }

  const rank = (id: string) => {
    const position = CIRCUIT_ORDER.indexOf(id);
    return position < 0 ? CIRCUIT_ORDER.length : position;
  };
  const ids = [...new Set(links.flatMap((link) => [link.source, link.target]))].sort((a, b) => rank(a) - rank(b));
  const nodes: FlowNode[] = ids.map((id) => {
    const node = spec.nodes[id] as CircuitNodeSpec;
    const series = [...new Set(links.filter((link) => !link.remainder && (link.source === id || link.target === id)).flatMap((link) => link.seriesIds ?? []))];
    return {
      id,
      label: labels.get(id) ?? pick(node.label, locale),
      role: node.role,
      unit: node.unit,
      ...(node.role !== "hub" && node.role !== "remainder" && series.length > 0 ? { seriesIds: series } : {}),
    };
  });
  const units = (["ARS", "USD"] as const).filter((unit) => links.some((link) => link.unit === unit));
  return {
    flow: "circuit",
    title: pick(CIRCUIT_TITLE, locale),
    unit: pick(CIRCUIT_UNIT, locale),
    bands: units.map((unit) => ({ unit, label: pick(CIRCUIT_BANDS[unit], locale) })),
    nodes,
    links,
    notes: CIRCUIT_NOTES.map((note) => pick(note, locale)),
    seriesIds: [...used],
    missing,
    from: isoDay(fromDay),
    to: isoDay(toDay),
  };
}

export interface CircuitBar {
  /** `<account>:<side>`. An account has an `out` bar when it pays and an `in` bar when it receives. */
  key: string;
  id: string;
  node: FlowNode;
  side: "out" | "in";
  x: number;
  y: number;
  width: number;
  height: number;
  value: number;
  /** Positions in `graph.links` of the links that leave or enter this bar. */
  links: number[];
}

export interface CircuitRibbon {
  /** Position in `graph.links`. */
  position: number;
  link: FlowLink;
  path: string;
  /** The ribbon's width in pixels, on the scale of its band. */
  thickness: number;
  /** The width it is drawn with: two pixels less where it is wide enough, so neighbours show a gap. */
  stroke: number;
}

export interface CircuitBandLayout {
  unit: CircuitUnit;
  top: number;
  /** Where the bars start, under the band's title. */
  bodyTop: number;
  height: number;
  total: number;
  /** Pixels per unit of this band. A band never shares it with the other currency. */
  scale: number;
}

export interface CircuitLayout {
  width: number;
  height: number;
  bands: CircuitBandLayout[];
  bars: CircuitBar[];
  ribbons: CircuitRibbon[];
}

/**
 * Places the money map as two columns per currency: who pays on the left, who
 * receives on the right, with an account in both when it does both. A ribbon
 * runs from the payer's bar to the receiver's, so a link back to an account
 * never has to loop around the rest. Within a band, bar heights and ribbon
 * widths share one scale; each currency has its own. Bars keep two pixels or
 * more of space between them.
 */
export function layoutCircuit(
  graph: Pick<FlowGraph, "nodes" | "links">,
  width: number,
  options: { margin?: number; barWidth?: number; gap?: number; rowHeight?: number; header?: number; bandGap?: number } = {},
): CircuitLayout {
  const barWidth = options.barWidth ?? 12;
  const gap = Math.max(2, options.gap ?? 4);
  const margin = options.margin ?? Math.min(200, Math.max(120, width * 0.28));
  const rowHeight = options.rowHeight ?? 26;
  const header = options.header ?? 26;
  const bandGap = options.bandGap ?? 18;
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const rank = (id: string) => {
    const position = CIRCUIT_ORDER.indexOf(id);
    return position < 0 ? CIRCUIT_ORDER.length : position;
  };
  const bands: CircuitBandLayout[] = [];
  const bars: CircuitBar[] = [];
  const ribbons: CircuitRibbon[] = [];
  let top = 0;

  for (const unit of ["ARS", "USD"] as const) {
    const positions = graph.links.flatMap((link, position) => ((link.unit ?? "ARS") === unit && nodeById.has(link.source) && nodeById.has(link.target) ? [position] : []));
    if (positions.length === 0) continue;
    const outs = new Map<string, number[]>();
    const ins = new Map<string, number[]>();
    for (const position of positions) {
      const link = graph.links[position] as FlowLink;
      outs.set(link.source, [...(outs.get(link.source) ?? []), position]);
      ins.set(link.target, [...(ins.get(link.target) ?? []), position]);
    }
    const column = (side: Map<string, number[]>) => [...side.keys()].sort((a, b) => rank(a) - rank(b));
    const left = column(outs);
    const right = column(ins);
    const sizeOf = (side: Map<string, number[]>, id: string) => (side.get(id) ?? []).reduce((sum, position) => sum + (graph.links[position] as FlowLink).value, 0);
    const total = positions.reduce((sum, position) => sum + (graph.links[position] as FlowLink).value, 0);
    const height = Math.max(150, Math.max(left.length, right.length) * rowHeight);
    const fits = (scale: number) =>
      [
        { ids: left, side: outs },
        { ids: right, side: ins },
      ].every(({ ids, side }) => ids.reduce((sum, id) => sum + Math.max(2, sizeOf(side, id) * scale), 0) + gap * Math.max(0, ids.length - 1) <= height + 0.5);
    let scale = total > 0 ? Math.min(...[left, right].map((ids) => (height - gap * Math.max(0, ids.length - 1)) / total)) : 0;
    // A very small bar is still two pixels tall, so a crowded column may need a smaller scale to fit.
    for (let pass = 0; pass < 40 && !fits(scale); pass += 1) scale *= 0.93;
    const bodyTop = top + header;
    bands.push({ unit, top, bodyTop, height, total, scale });

    const leftX = margin;
    const rightX = width - margin - barWidth;
    const place = (ids: string[], side: Map<string, number[]>, kind: "out" | "in", x: number) => {
      let y = bodyTop;
      const placed = new Map<string, CircuitBar>();
      for (const id of ids) {
        const bar: CircuitBar = {
          key: `${id}:${kind}`,
          id,
          node: nodeById.get(id) as FlowNode,
          side: kind,
          x,
          y,
          width: barWidth,
          height: Math.max(2, sizeOf(side, id) * scale),
          value: sizeOf(side, id),
          links: side.get(id) ?? [],
        };
        placed.set(id, bar);
        bars.push(bar);
        y += bar.height + gap;
      }
      return placed;
    };
    const leftBars = place(left, outs, "out", leftX);
    const rightBars = place(right, ins, "in", rightX);

    // Ribbons leave a bar in the order of the bars they reach, and enter in the order of the bars they come from.
    const thickness = (position: number) => Math.max(1, (graph.links[position] as FlowLink).value * scale);
    const outAt = new Map<number, number>();
    const inAt = new Map<number, number>();
    for (const [id, list] of outs) {
      let offset = 0;
      for (const position of [...list].sort((a, b) => (rightBars.get((graph.links[a] as FlowLink).target)?.y ?? 0) - (rightBars.get((graph.links[b] as FlowLink).target)?.y ?? 0))) {
        outAt.set(position, (leftBars.get(id)?.y ?? 0) + offset);
        offset += thickness(position);
      }
    }
    for (const [id, list] of ins) {
      let offset = 0;
      for (const position of [...list].sort((a, b) => (leftBars.get((graph.links[a] as FlowLink).source)?.y ?? 0) - (leftBars.get((graph.links[b] as FlowLink).source)?.y ?? 0))) {
        inAt.set(position, (rightBars.get(id)?.y ?? 0) + offset);
        offset += thickness(position);
      }
    }
    for (const position of positions) {
      const link = graph.links[position] as FlowLink;
      const wide = thickness(position);
      const x0 = leftX + barWidth;
      const x1 = rightX;
      const y0 = (outAt.get(position) ?? bodyTop) + wide / 2;
      const y1 = (inAt.get(position) ?? bodyTop) + wide / 2;
      const mid = (x0 + x1) / 2;
      ribbons.push({
        position,
        link,
        thickness: wide,
        stroke: wide > 4 ? wide - 2 : wide,
        path: `M${x0.toFixed(1)},${y0.toFixed(1)}C${mid.toFixed(1)},${y0.toFixed(1)} ${mid.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`,
      });
    }
    top = bodyTop + height + bandGap;
  }
  return { width, height: Math.max(0, top - bandGap), bands, bars, ribbons };
}
