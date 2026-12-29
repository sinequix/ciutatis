export const SCHEMA_ID = "subnational-finance-v3";
export const SCHEMA_VERSION = 3;
export const CURRENCY = "ARS";
export const LEGACY_PBA_FILE_SCHEMA = "ciutatis.municipio-finance/1";
export const LEGACY_PBA_INDEX_SCHEMA = "ciutatis.municipio-finance-index/2";

export const PROVINCE_CODES = Object.freeze({
  "02": "Ciudad Autónoma de Buenos Aires",
  "06": "Buenos Aires",
  "10": "Catamarca",
  "14": "Córdoba",
  "18": "Corrientes",
  "22": "Chaco",
  "26": "Chubut",
  "30": "Entre Ríos",
  "34": "Formosa",
  "38": "Jujuy",
  "42": "La Pampa",
  "46": "La Rioja",
  "50": "Mendoza",
  "54": "Misiones",
  "58": "Neuquén",
  "62": "Río Negro",
  "66": "Salta",
  "70": "San Juan",
  "74": "San Luis",
  "78": "Santa Cruz",
  "82": "Santa Fe",
  "86": "Santiago del Estero",
  "90": "Tucumán",
  "94": "Tierra del Fuego",
});

const finite = (value) => typeof value === "number" && Number.isFinite(value);

export const round2 = (n) => Math.round(n * 100) / 100;

export function safeRatio(numerator, denominator) {
  if (!finite(numerator) || !finite(denominator) || denominator === 0) return null;
  const value = numerator / denominator;
  return Number.isFinite(value) ? value : null;
}

export function usablePopulation(value) {
  if (!finite(value) || value <= 0) return null;
  return value;
}

export function perCapitaAmount(amount, population) {
  return safeRatio(amount, usablePopulation(population));
}

export function fiscalAutonomyRatio(ownSourceRevenue, totalRevenue) {
  return safeRatio(ownSourceRevenue, totalRevenue);
}

export function derivedPerCapita(record) {
  return {
    totalRevenue: perCapitaAmount(record.totalRevenue, record.population),
    ownSourceRevenue: perCapitaAmount(record.ownSourceRevenue, record.population),
    transfers: perCapitaAmount(record.transfers, record.population),
  };
}

export function withDerivedFields(record) {
  const next = { ...record, schemaVersion: SCHEMA_VERSION, currency: CURRENCY };
  next.perCapita = derivedPerCapita(next);
  next.fiscalAutonomyRatio = fiscalAutonomyRatio(next.ownSourceRevenue, next.totalRevenue);
  return next;
}

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function push(errors, condition, message) {
  if (!condition) errors.push(message);
}

function checkNullableAmount(errors, record, field) {
  const value = record[field];
  if (value == null) return;
  push(errors, finite(value), `${field} must be a finite number or null`);
  if (finite(value)) push(errors, value >= 0, `${field} must be >= 0`);
}

export function validateNormalizedRecord(record) {
  const errors = [];
  if (!isPlainObject(record)) return { ok: false, errors: ["record must be an object"] };

  push(errors, record.schemaVersion === SCHEMA_VERSION, `schemaVersion must be ${SCHEMA_VERSION}`);
  push(errors, typeof record.jurisdictionCode === "string" && record.jurisdictionCode.trim() !== "", "jurisdictionCode is required");
  push(errors, typeof record.provinceCode === "string" && /^\d{2}$/.test(record.provinceCode), "provinceCode must be a two-digit INDEC code");
  if (typeof record.provinceCode === "string" && /^\d{2}$/.test(record.provinceCode)) {
    push(errors, Object.hasOwn(PROVINCE_CODES, record.provinceCode), `unknown provinceCode ${record.provinceCode}`);
  }
  push(errors, typeof record.name === "string" && record.name.trim() !== "", "name is required");
  push(errors, Number.isInteger(record.year) && record.year >= 1900 && record.year <= 2100, "year must be an integer between 1900 and 2100");
  if (record.population != null) {
    push(errors, finite(record.population) && record.population > 0, "population must be a positive finite number or null");
  }
  checkNullableAmount(errors, record, "totalRevenue");
  checkNullableAmount(errors, record, "ownSourceRevenue");
  checkNullableAmount(errors, record, "transfers");
  push(errors, isPlainObject(record.perCapita), "perCapita must be an object");
  if (isPlainObject(record.perCapita)) {
    for (const key of ["totalRevenue", "ownSourceRevenue", "transfers"]) {
      const value = record.perCapita[key];
      if (value == null) continue;
      push(errors, finite(value) && value >= 0, `perCapita.${key} must be a finite number >= 0 or null`);
    }
  }
  if (record.fiscalAutonomyRatio != null) {
    push(errors, finite(record.fiscalAutonomyRatio) && record.fiscalAutonomyRatio >= 0, "fiscalAutonomyRatio must be a finite number >= 0 or null");
  }
  push(errors, record.currency === CURRENCY, `currency must be ${CURRENCY}`);
  push(errors, isPlainObject(record.source), "source must be an object");
  if (isPlainObject(record.source)) {
    push(errors, typeof record.source.name === "string" && record.source.name.trim() !== "", "source.name is required");
    push(errors, typeof record.source.url === "string" && /^https?:\/\//.test(record.source.url), "source.url must be an http(s) URL");
    push(errors, typeof record.source.license === "string" && record.source.license.trim() !== "", "source.license is required");
  }
  push(errors, typeof record.capturedAt === "string" && record.capturedAt.trim() !== "", "capturedAt is required");
  push(errors, typeof record.methodologyNotes === "string", "methodologyNotes must be a string");

  if (finite(record.ownSourceRevenue) && finite(record.totalRevenue) && record.ownSourceRevenue - record.totalRevenue > 0.05) {
    errors.push("ownSourceRevenue cannot exceed totalRevenue");
  }
  if (finite(record.transfers) && finite(record.totalRevenue) && record.transfers - record.totalRevenue > 0.05) {
    errors.push("transfers cannot exceed totalRevenue");
  }
  if (finite(record.ownSourceRevenue) && finite(record.transfers) && finite(record.totalRevenue)) {
    const sum = record.ownSourceRevenue + record.transfers;
    if (Math.abs(sum - record.totalRevenue) > 0.05) {
      errors.push("totalRevenue must equal ownSourceRevenue + transfers when all three are present");
    }
  }

  const expectedPerCapita = derivedPerCapita(record);
  if (isPlainObject(record.perCapita)) {
    for (const key of ["totalRevenue", "ownSourceRevenue", "transfers"]) {
      const actual = record.perCapita[key] ?? null;
      const expected = expectedPerCapita[key];
      if (actual == null && expected == null) continue;
      if (!finite(actual) || !finite(expected) || Math.abs(actual - expected) > 1e-6) {
        errors.push(`perCapita.${key} does not match ${key} / population`);
      }
    }
  }
  const expectedAutonomy = fiscalAutonomyRatio(record.ownSourceRevenue, record.totalRevenue);
  const actualAutonomy = record.fiscalAutonomyRatio ?? null;
  if (!(actualAutonomy == null && expectedAutonomy == null)) {
    if (!finite(actualAutonomy) || !finite(expectedAutonomy) || Math.abs(actualAutonomy - expectedAutonomy) > 1e-9) {
      errors.push("fiscalAutonomyRatio does not match ownSourceRevenue / totalRevenue");
    }
  }

  return { ok: errors.length === 0, errors };
}

export function assertNormalizedRecord(record) {
  const result = validateNormalizedRecord(record);
  if (!result.ok) {
    throw new Error(`Invalid ${SCHEMA_ID} record: ${result.errors.join("; ")}`);
  }
  return record;
}

export function validateAdapter(adapter) {
  const errors = [];
  if (!isPlainObject(adapter)) return { ok: false, errors: ["adapter must be an object"] };
  for (const field of ["id", "provinceCode", "provinceName", "sourceName", "sourceUrl", "license"]) {
    push(errors, typeof adapter[field] === "string" && adapter[field].trim() !== "", `adapter.${field} is required`);
  }
  push(errors, typeof adapter.provinceCode === "string" && /^\d{2}$/.test(adapter.provinceCode), "adapter.provinceCode must be a two-digit INDEC code");
  push(errors, typeof adapter.parse === "function", "adapter.parse must be a function");
  push(errors, typeof adapter.validate === "function", "adapter.validate must be a function");
  return { ok: errors.length === 0, errors };
}

export function assertAdapter(adapter) {
  const result = validateAdapter(adapter);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return adapter;
}

export function isLegacyPbaMunicipioFile(value) {
  return isPlainObject(value) && value.schema === LEGACY_PBA_FILE_SCHEMA;
}

export function assertLegacyPbaMunicipioFile(value) {
  const errors = [];
  if (!isPlainObject(value)) throw new Error("legacy PBA file must be an object");
  push(errors, value.schema === LEGACY_PBA_FILE_SCHEMA, `schema must stay ${LEGACY_PBA_FILE_SCHEMA}`);
  push(errors, typeof value.geoId === "string" && /^ar:06\d{4}$/.test(value.geoId), "geoId must stay ar:06xxxx");
  push(errors, typeof value.partidoCode === "string" && /^\d{5}$/.test(value.partidoCode), "partidoCode must stay a 5-digit code");
  push(errors, typeof value.name === "string" && value.name.trim() !== "", "name is required");
  push(errors, value.province === "Buenos Aires", "province must stay Buenos Aires");
  push(errors, value.currency === CURRENCY, "currency must stay ARS");
  push(errors, value.amounts === "nominal", "amounts must stay nominal");
  push(errors, isPlainObject(value.series), "series is required");
  if (errors.length) throw new Error(`Legacy PBA file is incompatible: ${errors.join("; ")}`);
  return value;
}

export function assertLegacyPbaIndex(value) {
  const errors = [];
  if (!isPlainObject(value)) throw new Error("legacy PBA index must be an object");
  push(errors, value.schema === LEGACY_PBA_INDEX_SCHEMA, `schema must stay ${LEGACY_PBA_INDEX_SCHEMA}`);
  push(errors, Array.isArray(value.municipios), "municipios must stay an array");
  if (errors.length) throw new Error(`Legacy PBA index is incompatible: ${errors.join("; ")}`);
  return value;
}

export function detectDelimiter(text) {
  const first = String(text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  const commas = (first.match(/,/g) ?? []).length;
  const semis = (first.match(/;/g) ?? []).length;
  return semis > commas ? ";" : ",";
}

export function parseCsv(text, delimiter = detectDelimiter(text)) {
  const lines = String(text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return [];
  const header = splitCsvLine(lines[0], delimiter).map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line, delimiter);
    const row = {};
    header.forEach((key, i) => {
      row[key] = (cells[i] ?? "").trim();
    });
    return row;
  }).filter((row) => Object.values(row).some((value) => value !== ""));
}

function splitCsvLine(line, delimiter) {
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseDotDecimal(value) {
  const text = String(value ?? "").trim();
  if (text === "") return Number.NaN;
  return Number(text);
}

export function parseArgentineAmount(value) {
  const text = String(value ?? "").trim();
  if (text === "") return Number.NaN;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) {
    return Number(text.replace(/\./g, "").replace(",", "."));
  }
  if (/^\d+,\d+$/.test(text)) return Number(text.replace(",", "."));
  return Number(text);
}

export function requireColumns(rows, columns, label) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`${label} has no rows`);
  }
  const keys = new Set(Object.keys(rows[0]));
  const missing = columns.filter((column) => !keys.has(column));
  if (missing.length) throw new Error(`${label} is missing columns: ${missing.join(", ")}`);
}

export function jsonRows(raw) {
  if (Array.isArray(raw)) return raw;
  if (isPlainObject(raw) && Array.isArray(raw.records)) return raw.records;
  if (isPlainObject(raw) && isPlainObject(raw.result) && Array.isArray(raw.result.records)) return raw.result.records;
  throw new Error("JSON input must be an array, { records }, or a CKAN { result: { records } } payload");
}
