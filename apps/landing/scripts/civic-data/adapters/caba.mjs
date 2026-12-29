import {
  CURRENCY,
  SCHEMA_VERSION,
  jsonRows,
  parseArgentineAmount,
  parseCsv,
  parseDotDecimal,
  requireColumns,
  round2,
  validateNormalizedRecord,
  withDerivedFields,
} from "../schema-v3.mjs";

export const CABA_ADAPTER_ID = "caba";
export const CABA_JURISDICTION = "ar:02";
export const CABA_NAME = "Ciudad Autónoma de Buenos Aires";
export const CABA_RECAUDACION_COLUMNS = [
  "periodo",
  "total",
  "impuestos_sobre_ingresos_brutos",
  "inmobiliario_alumbrado_barrido_limpieza",
  "patentes",
  "impuesto_sellos",
  "plan_facilidades_pago",
  "contribucion_por_publicidad",
  "gravamenes_varios",
];
export const CABA_EJECUCION_COLUMNS = ["Car", "Fte", "Desc_Fte", "Devengado"];
export const MILLIONS_TO_ARS = 1_000_000;

export const CABA_SOURCES = {
  recaudacion: {
    name: "Recaudación impositiva",
    url: "https://data.buenosaires.gob.ar/dataset/recaudacion-impositiva",
    csvUrl: "https://cdn.buenosaires.gob.ar/datosabiertos/datasets/administracion-gubernamental-de-ingresos-publicos/recaudacion-impositiva/recaudacion-impositiva.csv",
    license: "CC-BY-2.5-AR",
    publisher: "Ministerio de Hacienda y Finanzas. Administración Gubernamental de Ingresos Públicos (AGIP)",
  },
  ejecucion: {
    name: "Presupuesto Ejecutado",
    url: "https://data.buenosaires.gob.ar/dataset/presupuesto-ejecutado",
    license: "CC-BY-2.5-AR",
    publisher: "Ministerio de Hacienda y Finanzas. DG Oficina de Gestión Pública y Presupuesto",
  },
  presupuesto: {
    name: "Presupuesto Sancionado",
    url: "https://data.buenosaires.gob.ar/dataset/presupuesto-sancionado",
    license: "CC-BY-2.5-AR",
    publisher: "Ministerio de Hacienda y Finanzas. Dirección General de Presupuesto",
  },
};

function parseMaybeJson(value) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return JSON.parse(trimmed);
  return value;
}

export function parseRecaudacionRows(raw) {
  const value = parseMaybeJson(raw);
  const rows = typeof value === "string" ? parseCsv(value) : jsonRows(value);
  requireColumns(rows, ["periodo", "total"], "CABA recaudación");
  const parsed = [];
  for (const row of rows) {
    const periodo = String(row.periodo ?? "").trim();
    const match = /^(\d{4})-(\d{2})$/.exec(periodo);
    const totalMillions = parseDotDecimal(row.total);
    if (!match) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (!Number.isInteger(year) || month < 1 || month > 12) continue;
    if (!Number.isFinite(totalMillions)) continue;
    parsed.push({ year, month, periodo, totalMillions, totalArs: round2(totalMillions * MILLIONS_TO_ARS) });
  }
  if (parsed.length === 0) throw new Error("CABA recaudación parsed no valid monthly rows");
  return parsed;
}

export function aggregateRecaudacionByYear(rows) {
  const byYear = new Map();
  for (const row of rows) {
    let entry = byYear.get(row.year);
    if (!entry) {
      entry = { year: row.year, months: new Set(), totalArs: 0 };
      byYear.set(row.year, entry);
    }
    entry.months.add(row.month);
    entry.totalArs += row.totalArs;
  }
  return [...byYear.values()]
    .sort((a, b) => a.year - b.year)
    .map((entry) => ({
      year: entry.year,
      monthsReported: entry.months.size,
      ownSourceRevenue: round2(entry.totalArs),
    }));
}

export function parseTransfersRows(raw) {
  if (raw == null) return [];
  const value = parseMaybeJson(raw);
  const rows = typeof value === "string" ? parseCsv(value) : jsonRows(value);
  const yearKey = rows[0] && ("year" in rows[0] || "anio" in rows[0] || "periodo" in rows[0]);
  if (!yearKey) throw new Error("CABA transfers input is missing columns: year");
  const amountKey = rows[0] && ("transfers" in rows[0] || "monto" in rows[0] || "amount" in rows[0] || "total" in rows[0]);
  if (!amountKey) throw new Error("CABA transfers input is missing columns: transfers");
  const byYear = new Map();
  for (const row of rows) {
    let year = Number(row.year ?? row.anio);
    let month = null;
    if (!Number.isInteger(year) && row.periodo) {
      const match = /^(\d{4})(?:-(\d{2}))?$/.exec(String(row.periodo).trim());
      if (!match) continue;
      year = Number(match[1]);
      month = match[2] ? Number(match[2]) : null;
    }
    const amount = parseDotDecimal(row.transfers ?? row.monto ?? row.amount ?? row.total);
    if (!Number.isInteger(year) || year < 1900 || !Number.isFinite(amount)) continue;
    let entry = byYear.get(year);
    if (!entry) {
      entry = { year, months: new Set(), transfers: 0, annual: false };
      byYear.set(year, entry);
    }
    if (month) entry.months.add(month);
    else entry.annual = true;
    entry.transfers += amount;
  }
  return [...byYear.values()]
    .sort((a, b) => a.year - b.year)
    .map((entry) => ({
      year: entry.year,
      monthsReported: entry.annual ? 12 : entry.months.size,
      transfers: round2(entry.transfers),
    }));
}

export function parseEjecucionRows(raw) {
  const value = parseMaybeJson(raw);
  const rows = typeof value === "string" ? parseCsv(value) : jsonRows(value);
  requireColumns(rows, CABA_EJECUCION_COLUMNS, "CABA presupuesto ejecutado");
  const parsed = [];
  for (const row of rows) {
    const amount = parseArgentineAmount(row.Devengado);
    if (!Number.isFinite(amount)) continue;
    parsed.push({
      fuente: String(row.Desc_Fte ?? "").trim(),
      fuenteCode: String(row.Fte ?? "").trim(),
      devengado: amount,
    });
  }
  if (parsed.length === 0) throw new Error("CABA presupuesto ejecutado parsed no valid rows");
  return parsed;
}

export function summarizeEjecucion(rows) {
  const byFuente = {};
  let total = 0;
  for (const row of rows) {
    const key = row.fuente || "Sin fuente";
    byFuente[key] = round2((byFuente[key] ?? 0) + row.devengado);
    total += row.devengado;
  }
  return { totalDevengado: round2(total), byFuente };
}

function populationOf(raw, year) {
  if (raw == null) return null;
  if (typeof raw === "number") return raw > 0 ? raw : null;
  if (typeof raw === "object") {
    if (Number.isFinite(raw.value) && (raw.year == null || raw.year === year)) return raw.value;
    if (Array.isArray(raw.census)) {
      const same = raw.census.find((row) => row.year === year && row.value > 0);
      if (same) return same.value;
      const census2022 = raw.census.find((row) => row.year === 2022 && row.value > 0);
      if (census2022) return census2022.value;
    }
    if (raw.byYear && Number.isFinite(raw.byYear[year])) return raw.byYear[year];
  }
  return null;
}

function normalizeInput(rawInput) {
  if (typeof rawInput === "string") {
    const trimmed = rawInput.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) return { recaudacion: JSON.parse(trimmed) };
    return { recaudacion: rawInput };
  }
  if (rawInput && typeof rawInput === "object") return rawInput;
  throw new Error("CABA adapter expects CSV text, JSON text, or an input object");
}

export const cabaAdapter = {
  id: CABA_ADAPTER_ID,
  provinceCode: "02",
  provinceName: CABA_NAME,
  sourceName: CABA_SOURCES.recaudacion.name,
  sourceUrl: CABA_SOURCES.recaudacion.url,
  license: CABA_SOURCES.recaudacion.license,
  parse(rawInput) {
    const input = normalizeInput(rawInput);
    if (input.ejecucion != null && input.recaudacion == null && input.recaudacionCsv == null && input.recaudacionJson == null) {
      parseEjecucionRows(input.ejecucion);
      throw new Error("CABA presupuesto ejecutado is spending, not revenue; provide recaudación to build v3 records");
    }
    const recaudacionRaw = input.recaudacion ?? input.recaudacionCsv ?? input.recaudacionJson;
    if (recaudacionRaw == null) throw new Error("CABA adapter requires recaudación CSV or JSON");
    const monthly = parseRecaudacionRows(recaudacionRaw);
    const years = aggregateRecaudacionByYear(monthly);
    const transfersByYear = new Map(parseTransfersRows(input.transfers ?? input.transfersCsv ?? input.transfersJson).map((row) => [row.year, row]));
    const capturedAt = input.capturedAt ?? input.retrievedAt;
    if (!capturedAt) throw new Error("CABA adapter requires capturedAt");
    const includePartialYears = input.includePartialYears !== false;
    const records = [];
    for (const yearRow of years) {
      if (!includePartialYears && yearRow.monthsReported < 12) continue;
      const transferRow = transfersByYear.get(yearRow.year);
      const own = yearRow.ownSourceRevenue;
      const transfers = transferRow ? transferRow.transfers : null;
      const total = transfers == null ? null : round2(own + transfers);
      const population = populationOf(input.population, yearRow.year);
      const notes = [
        "ownSourceRevenue is AGIP monthly tax collection summed for the year and converted from millions of pesos to ARS.",
        transfers == null
          ? "transfers is null because Buenos Aires Data does not publish a CABA coparticipation series in the recaudación file."
          : "transfers come from the caller-supplied official transfer series.",
        total == null
          ? "totalRevenue stays null until transfers are present, so own-source collection is not treated as total revenue."
          : "totalRevenue is ownSourceRevenue + transfers.",
        `monthsReported=${yearRow.monthsReported}.`,
        population == null ? "population is missing, so perCapita stays null." : "perCapita uses the supplied population.",
      ].join(" ");
      records.push(withDerivedFields({
        schemaVersion: SCHEMA_VERSION,
        jurisdictionCode: CABA_JURISDICTION,
        provinceCode: "02",
        name: CABA_NAME,
        year: yearRow.year,
        population,
        totalRevenue: total,
        ownSourceRevenue: own,
        transfers,
        currency: CURRENCY,
        source: {
          name: CABA_SOURCES.recaudacion.name,
          url: CABA_SOURCES.recaudacion.url,
          license: CABA_SOURCES.recaudacion.license,
          publisher: CABA_SOURCES.recaudacion.publisher,
        },
        capturedAt,
        methodologyNotes: notes,
      }));
    }
    if (records.length === 0) throw new Error("CABA adapter produced no yearly records");
    return records;
  },
  validate(record) {
    return validateNormalizedRecord(record);
  },
};

export function parseCabaEjecucion(raw) {
  return summarizeEjecucion(parseEjecucionRows(raw));
}
