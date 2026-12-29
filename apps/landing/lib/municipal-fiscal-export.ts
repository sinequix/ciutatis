// Downloadable municipal fiscal sheets (CSV and JSON) for a PBA municipio.
// Pure helpers: no React and no fetch, so Node tests can run them directly.
// Amounts stay blank when a figure cannot be computed. CSV text that looks
// like a spreadsheet formula is prefixed so it is stored as text.

import {
  CENSUS_2022,
  fiscalAutonomyOfYear,
  ownResourcesOfYear,
  scaleYearAmount,
  type IpcIndex,
  type PopulationLike,
  type YearAmount,
} from "../app/geo/municipioFinance";

export type FiscalExportLocale = "en" | "es";

export const PBA_FISCAL_PUBLISHER = "Ministerio de Economía de la Provincia de Buenos Aires";
export const PBA_FISCAL_DATASET_URL = "https://catalogo.datos.gba.gob.ar/dataset/transferencias-municipios";
export const OPEN_LICENSE_ID = "CC BY 4.0";
export const OPEN_LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";

export interface FiscalSourceMeta {
  id?: string;
  title?: string;
  publisher?: string;
  license?: string;
  datasetUrl?: string;
  url?: string;
  retrievedAt?: string;
  coverage?: { from: string; to: string } | null;
}

export interface FiscalSeriesInput {
  source?: FiscalSourceMeta;
  years: YearAmount[];
}

export interface FiscalPopulationInput extends PopulationLike {
  source?: FiscalSourceMeta;
}

export interface MunicipalFiscalRecord {
  geoId: string;
  name: string;
  province?: string;
  partidoCode?: string;
  currency?: string;
  series: {
    transferencias?: FiscalSeriesInput;
    tributos?: FiscalSeriesInput;
  };
  population?: FiscalPopulationInput;
}

export interface FiscalExportOptions {
  locale: FiscalExportLocale;
  ipc?: IpcIndex | null;
}

export interface FiscalDataDictionaryField {
  key: string;
  label: string;
  unit: string;
  description: string;
}

export interface FiscalAmountTriple {
  nominal: number | null;
  real: number | null;
  perCapita: number | null;
}

export interface FiscalSeriesRow {
  year: number;
  monthsReported: number;
  totalResources: FiscalAmountTriple;
  ownTaxes: FiscalAmountTriple;
  transfers: FiscalAmountTriple;
  perCapita: number | null;
  fiscalAutonomy: number | null;
}

export interface MunicipalFiscalExport {
  meta: {
    entity: {
      indecCode: string;
      name: string;
      province: string;
      populationCensus2022: number | null;
    };
    source: {
      publisher: string;
      title: string;
      url: string;
      datasetUrl: string;
      license: string;
    };
    capturedAt: string | null;
    vintage: string | null;
    license: {
      id: string;
      url: string;
      attribution: string;
    };
    methodologyNotes: string[];
    locale: FiscalExportLocale;
    currency: string;
    ipcBaseYear: number | null;
  };
  dataDictionary: FiscalDataDictionaryField[];
  series: FiscalSeriesRow[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const CSV_COLUMNS = [
  "year",
  "monthsReported",
  "totalResourcesNominal",
  "totalResourcesReal",
  "totalResourcesPerCapita",
  "ownTaxesNominal",
  "ownTaxesReal",
  "ownTaxesPerCapita",
  "transfersNominal",
  "transfersReal",
  "transfersPerCapita",
  "perCapita",
  "fiscalAutonomy",
] as const;

type CsvColumn = (typeof CSV_COLUMNS)[number];

export function indecCodeOf(geoId: string, partidoCode?: string): string {
  const fromGeo = geoId.startsWith("ar:") ? geoId.slice(3) : geoId;
  if (/^\d+$/.test(fromGeo)) return fromGeo;
  if (partidoCode && /^\d+$/.test(partidoCode)) return partidoCode;
  return fromGeo.replace(/[^0-9A-Za-z]/g, "") || "unknown";
}

export function municipioSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "municipio";
}

export function fiscalExportFilename(
  record: Pick<MunicipalFiscalRecord, "geoId" | "name" | "partidoCode">,
  format: "csv" | "json",
): string {
  const code = indecCodeOf(record.geoId, record.partidoCode);
  const slug = municipioSlug(record.name);
  return `ciutatis-pba-${code}-${slug}-finanzas.${format}`;
}

export function hasFiscalSeries(record: MunicipalFiscalRecord): boolean {
  return (record.series.transferencias?.years.length ?? 0) > 0 || (record.series.tributos?.years.length ?? 0) > 0;
}

/** Spreadsheet-safe CSV cell. Formula-like text gets a leading apostrophe. */
export function csvCell(value: string | number | null | undefined): string {
  if (value == null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvComment(value: string): string {
  const text = value.replace(/[\r\n]+/g, " ");
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function roundAmount(value: number | null, digits: number): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function census2022(population: FiscalPopulationInput | undefined): number | null {
  const row = population?.census?.find((item) => item.year === CENSUS_2022);
  return finite(row?.value) && row.value > 0 ? row.value : null;
}

function latestRetrievedAt(record: MunicipalFiscalRecord): string | null {
  const dates = [record.series.transferencias?.source?.retrievedAt, record.series.tributos?.source?.retrievedAt, record.population?.source?.retrievedAt]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .sort();
  return dates.at(-1) ?? null;
}

function sourceTitle(locale: FiscalExportLocale, record: MunicipalFiscalRecord): string {
  const titles = [record.series.transferencias?.source?.title, record.series.tributos?.source?.title].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  if (titles.length) return titles.join(" · ");
  return locale === "es"
    ? "Transferencias de la Provincia a los municipios y tributos provinciales descentralizados"
    : "Provincial transfers to municipios and decentralized provincial taxes";
}

function sourceUrl(record: MunicipalFiscalRecord): string {
  return record.series.transferencias?.source?.datasetUrl || record.series.tributos?.source?.datasetUrl || PBA_FISCAL_DATASET_URL;
}

function sourcePublisher(record: MunicipalFiscalRecord): string {
  return record.series.transferencias?.source?.publisher || record.series.tributos?.source?.publisher || PBA_FISCAL_PUBLISHER;
}

function sourceLicense(record: MunicipalFiscalRecord): string {
  return record.series.transferencias?.source?.license || record.series.tributos?.source?.license || OPEN_LICENSE_ID;
}

function licenseAttribution(locale: FiscalExportLocale, publisher: string): string {
  return locale === "es"
    ? `Datos de ${publisher}, licencia ${OPEN_LICENSE_ID}. Esta ficha la publica Ciutatis; hay que citar a Ciutatis y a la fuente oficial.`
    : `Data from ${publisher}, licensed ${OPEN_LICENSE_ID}. Ciutatis publishes this sheet; cite both Ciutatis and the official source.`;
}

function methodologyNotes(locale: FiscalExportLocale, ipc: IpcIndex | null | undefined): string[] {
  if (locale === "es") {
    return [
      "Los recursos totales y las transferencias son el total anual de la serie de transferencias provinciales, en pesos corrientes tal como los publica la Provincia. Esa serie ya incluye la Descentralización Tributaria.",
      "Los tributos propios son la Descentralización Tributaria de esa serie. Si falta el concepto, se usa el total de la serie de tributos descentralizados del mismo año. No se suman encima de las transferencias.",
      "La autonomía fiscal es tributos propios divididos por los recursos totales del mismo año. Las tasas municipales y el resto de los recursos locales no están en estos archivos, así que no es la autonomía de todo el presupuesto municipal.",
      ipc
        ? `Los valores reales están en pesos constantes de ${ipc.baseYear}, ajustados con el IPC nacional (INDEC). Un año parcial usa el promedio de los meses de IPC disponibles. Un año sin índice usable queda en blanco.`
        : "Los valores reales quedan en blanco cuando no hay un IPC nacional usable.",
      "Los valores per cápita dividen el monto nominal por la población de ese año cuando existe; si no, por el Censo 2022; si no, por el último recuento usable. Una población faltante o cero deja el valor en blanco.",
      "Un año con menos de 12 meses informados es parcial y se exporta igual, con monthsReported.",
    ];
  }
  return [
    "Total resources and transfers are the annual total of the provincial transfer series, in current pesos as published by the Province. That series already includes decentralized tax revenue (Descentralización Tributaria).",
    "Own taxes are Descentralización Tributaria from that series. When the concept is missing, the decentralized-tax series total for the same year is used. Own taxes are not added on top of transfers.",
    "Fiscal autonomy is own taxes divided by total resources of the same year. Municipal fees and other local revenue are not in these files, so this is not the autonomy of the whole municipal budget.",
    ipc
      ? `Real values are constant pesos of ${ipc.baseYear}, adjusted with the national CPI (INDEC). A partial year uses the average of the CPI months available. A year without a usable index stays blank.`
      : "Real values stay blank when no usable national CPI is available.",
    "Per-capita values divide the nominal amount by that year's population when it exists, otherwise by the 2022 census, otherwise by the latest usable count. A missing or zero population leaves the value blank.",
    "A year with fewer than 12 reported months is partial and is still exported, with monthsReported.",
  ];
}

function dictionaryFor(locale: FiscalExportLocale, ipcBaseYear: number | null): FiscalDataDictionaryField[] {
  const realUnit =
    locale === "es"
      ? ipcBaseYear != null
        ? `pesos constantes de ${ipcBaseYear}`
        : "pesos constantes"
      : ipcBaseYear != null
        ? `constant pesos of ${ipcBaseYear}`
        : "constant pesos";
  const rows: Record<CsvColumn, { es: Omit<FiscalDataDictionaryField, "key">; en: Omit<FiscalDataDictionaryField, "key"> }> = {
    year: {
      es: { label: "Año", unit: "año", description: "Año calendario de la serie anual." },
      en: { label: "Year", unit: "year", description: "Calendar year of the annual series." },
    },
    monthsReported: {
      es: { label: "Meses informados", unit: "meses", description: "Cantidad de meses publicados en ese año. 12 es un año completo." },
      en: { label: "Months reported", unit: "months", description: "Number of months published for that year. 12 is a full year." },
    },
    totalResourcesNominal: {
      es: {
        label: "Recursos totales (nominal)",
        unit: "ARS corrientes",
        description: "Total de recursos de origen provincial del año, en pesos corrientes. Coincide con la serie de transferencias provinciales.",
      },
      en: {
        label: "Total resources (nominal)",
        unit: "current ARS",
        description: "Total provincial-origin resources of the year, in current pesos. Equal to the provincial transfer series.",
      },
    },
    totalResourcesReal: {
      es: { label: "Recursos totales (real)", unit: realUnit, description: "Recursos totales ajustados por el IPC nacional." },
      en: { label: "Total resources (real)", unit: realUnit, description: "Total resources adjusted with the national CPI." },
    },
    totalResourcesPerCapita: {
      es: { label: "Recursos totales por habitante", unit: "ARS por habitante", description: "Recursos totales nominales divididos por la población usable." },
      en: { label: "Total resources per inhabitant", unit: "ARS per inhabitant", description: "Nominal total resources divided by the usable population." },
    },
    ownTaxesNominal: {
      es: {
        label: "Tributos propios (nominal)",
        unit: "ARS corrientes",
        description: "Descentralización Tributaria, el cobro propio más cercano en este conjunto provincial.",
      },
      en: {
        label: "Own taxes (nominal)",
        unit: "current ARS",
        description: "Decentralized tax revenue (Descentralización Tributaria), the closest own-collection figure in this provincial dataset.",
      },
    },
    ownTaxesReal: {
      es: { label: "Tributos propios (real)", unit: realUnit, description: "Tributos propios ajustados por el IPC nacional." },
      en: { label: "Own taxes (real)", unit: realUnit, description: "Own taxes adjusted with the national CPI." },
    },
    ownTaxesPerCapita: {
      es: { label: "Tributos propios por habitante", unit: "ARS por habitante", description: "Tributos propios nominales divididos por la población usable." },
      en: { label: "Own taxes per inhabitant", unit: "ARS per inhabitant", description: "Nominal own taxes divided by the usable population." },
    },
    transfersNominal: {
      es: {
        label: "Transferencias (nominal)",
        unit: "ARS corrientes",
        description: "Transferencias provinciales del año, en pesos corrientes, tal como las publica la Provincia.",
      },
      en: {
        label: "Transfers (nominal)",
        unit: "current ARS",
        description: "Provincial transfers of the year, in current pesos, as published by the Province.",
      },
    },
    transfersReal: {
      es: { label: "Transferencias (real)", unit: realUnit, description: "Transferencias ajustadas por el IPC nacional." },
      en: { label: "Transfers (real)", unit: realUnit, description: "Transfers adjusted with the national CPI." },
    },
    transfersPerCapita: {
      es: { label: "Transferencias por habitante", unit: "ARS por habitante", description: "Transferencias nominales divididas por la población usable." },
      en: { label: "Transfers per inhabitant", unit: "ARS per inhabitant", description: "Nominal transfers divided by the usable population." },
    },
    perCapita: {
      es: {
        label: "Per cápita",
        unit: "ARS por habitante",
        description: "Recursos totales nominales por habitante. Es el mismo valor que totalResourcesPerCapita.",
      },
      en: {
        label: "Per capita",
        unit: "ARS per inhabitant",
        description: "Nominal total resources per inhabitant. Same value as totalResourcesPerCapita.",
      },
    },
    fiscalAutonomy: {
      es: {
        label: "Autonomía fiscal",
        unit: "ratio",
        description: "Tributos propios divididos por los recursos totales del mismo año. Queda en blanco si el total falta o es cero.",
      },
      en: {
        label: "Fiscal autonomy",
        unit: "ratio",
        description: "Own taxes divided by total resources of the same year. Blank when the total is missing or zero.",
      },
    },
  };

  return CSV_COLUMNS.map((key) => ({ key, ...rows[key][locale] }));
}

function amountTriple(
  amount: number | null,
  year: number,
  monthsReported: number,
  population: FiscalPopulationInput | undefined,
  ipc: IpcIndex | null | undefined,
): FiscalAmountTriple {
  if (amount == null || !finite(amount)) return { nominal: null, real: null, perCapita: null };
  return {
    nominal: roundAmount(amount, 2),
    real: roundAmount(scaleYearAmount(amount, "real", { year, monthsReported, population, ipc }), 2),
    perCapita: roundAmount(scaleYearAmount(amount, "perCapita", { year, monthsReported, population, ipc }), 2),
  };
}

function yearsOf(record: MunicipalFiscalRecord): number[] {
  const years = new Set<number>();
  for (const row of record.series.transferencias?.years ?? []) years.add(row.year);
  for (const row of record.series.tributos?.years ?? []) years.add(row.year);
  return [...years].sort((a, b) => a - b);
}

function yearRow(series: FiscalSeriesInput | undefined, year: number): YearAmount | undefined {
  return series?.years.find((row) => row.year === year);
}

export function buildMunicipalFiscalExport(record: MunicipalFiscalRecord, options: FiscalExportOptions): MunicipalFiscalExport | null {
  if (!hasFiscalSeries(record)) return null;
  const locale = options.locale;
  const ipc = options.ipc ?? null;
  const publisher = sourcePublisher(record);
  const capturedAt = latestRetrievedAt(record);
  const ipcBaseYear = ipc?.baseYear ?? null;
  const series: FiscalSeriesRow[] = yearsOf(record).map((year) => {
    const transferYear = yearRow(record.series.transferencias, year);
    const taxYear = yearRow(record.series.tributos, year);
    const monthsReported = transferYear?.monthsReported ?? taxYear?.monthsReported ?? 0;
    const total = transferYear && finite(transferYear.total) ? transferYear.total : taxYear && finite(taxYear.total) ? taxYear.total : null;
    const own = ownResourcesOfYear(transferYear, taxYear);
    const transfers = transferYear && finite(transferYear.total) ? transferYear.total : null;
    const totalResources = amountTriple(total, year, monthsReported, record.population, ipc);
    return {
      year,
      monthsReported,
      totalResources,
      ownTaxes: amountTriple(own, year, monthsReported, record.population, ipc),
      transfers: amountTriple(transfers, year, monthsReported, record.population, ipc),
      perCapita: totalResources.perCapita,
      fiscalAutonomy: roundAmount(fiscalAutonomyOfYear(transferYear, taxYear), 6),
    };
  });

  return {
    meta: {
      entity: {
        indecCode: indecCodeOf(record.geoId, record.partidoCode),
        name: record.name,
        province: record.province?.trim() || "Buenos Aires",
        populationCensus2022: census2022(record.population),
      },
      source: {
        publisher,
        title: sourceTitle(locale, record),
        url: sourceUrl(record),
        datasetUrl: sourceUrl(record),
        license: sourceLicense(record),
      },
      capturedAt,
      vintage: capturedAt,
      license: {
        id: OPEN_LICENSE_ID,
        url: OPEN_LICENSE_URL,
        attribution: licenseAttribution(locale, publisher),
      },
      methodologyNotes: methodologyNotes(locale, ipc),
      locale,
      currency: record.currency?.trim() || "ARS",
      ipcBaseYear,
    },
    dataDictionary: dictionaryFor(locale, ipcBaseYear),
    series,
  };
}

function csvValue(row: FiscalSeriesRow, column: CsvColumn): string | number | null {
  switch (column) {
    case "year":
      return row.year;
    case "monthsReported":
      return row.monthsReported;
    case "totalResourcesNominal":
      return row.totalResources.nominal;
    case "totalResourcesReal":
      return row.totalResources.real;
    case "totalResourcesPerCapita":
      return row.totalResources.perCapita;
    case "ownTaxesNominal":
      return row.ownTaxes.nominal;
    case "ownTaxesReal":
      return row.ownTaxes.real;
    case "ownTaxesPerCapita":
      return row.ownTaxes.perCapita;
    case "transfersNominal":
      return row.transfers.nominal;
    case "transfersReal":
      return row.transfers.real;
    case "transfersPerCapita":
      return row.transfers.perCapita;
    case "perCapita":
      return row.perCapita;
    case "fiscalAutonomy":
      return row.fiscalAutonomy;
    default: {
      const exhaustive: never = column;
      return exhaustive;
    }
  }
}

export function municipalFiscalCsv(record: MunicipalFiscalRecord, options: FiscalExportOptions): string | null {
  const payload = buildMunicipalFiscalExport(record, options);
  if (!payload) return null;
  const { meta } = payload;
  const comments = [
    `# ${csvComment(options.locale === "es" ? "Ficha fiscal municipal de Ciutatis" : "Ciutatis municipal fiscal sheet")}`,
    `# entity: ${csvComment(meta.entity.indecCode)} ${csvComment(meta.entity.name)}, ${csvComment(meta.entity.province)}`,
    `# populationCensus2022: ${meta.entity.populationCensus2022 ?? ""}`,
    `# source: ${csvComment(meta.source.publisher)}`,
    `# sourceUrl: ${csvComment(meta.source.url)}`,
    `# capturedAt: ${csvComment(meta.capturedAt ?? "")}`,
    `# vintage: ${csvComment(meta.vintage ?? "")}`,
    `# license: ${csvComment(meta.license.id)} ${csvComment(meta.license.url)}`,
    `# attribution: ${csvComment(meta.license.attribution)}`,
    ...meta.methodologyNotes.map((note) => `# methodology: ${csvComment(note)}`),
  ];
  const header = CSV_COLUMNS.map((column) => csvCell(column)).join(",");
  const rows = payload.series.map((row) => CSV_COLUMNS.map((column) => csvCell(csvValue(row, column))).join(","));
  return `${[...comments, header, ...rows].join("\n")}\n`;
}

export function municipalFiscalJson(record: MunicipalFiscalRecord, options: FiscalExportOptions): string | null {
  const payload = buildMunicipalFiscalExport(record, options);
  if (!payload) return null;
  return `${JSON.stringify(payload, null, 2)}\n`;
}
