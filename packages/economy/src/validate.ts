import { DEFINITION_GROUPS, MAX_OBSERVATIONS, MAX_SERIES_IDS, type DefinitionGroup } from "./types.js";

const SERIES_ID = /^[A-Za-z0-9._-]{1,80}$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const GROUPS = new Set<DefinitionGroup>(DEFINITION_GROUPS);

export class EconomyInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EconomyInputError";
  }
}

export function isSeriesId(value: string): boolean {
  return SERIES_ID.test(value);
}

export function parseIsoDate(value: string, label: string): string {
  const match = ISO_DATE.exec(value);
  if (!match) throw new EconomyInputError(`${label} must be YYYY-MM-DD`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new EconomyInputError(`${label} is not a real date`);
  }
  return value;
}

export function parseOptionalDate(value: string | undefined, label: string): string | undefined {
  if (value == null || value === "") return undefined;
  return parseIsoDate(value, label);
}

export function parseGroup(value: string | undefined): DefinitionGroup | undefined {
  if (value == null || value === "") return undefined;
  if (!GROUPS.has(value as DefinitionGroup)) {
    throw new EconomyInputError(`group must be one of ${DEFINITION_GROUPS.join(", ")}`);
  }
  return value as DefinitionGroup;
}

export function parseSeriesIds(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value.join(",") : (value ?? "");
  const ids = raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (ids.length === 0) throw new EconomyInputError("ids is required");
  if (ids.length > MAX_SERIES_IDS) {
    throw new EconomyInputError(`at most ${MAX_SERIES_IDS} series ids`);
  }
  for (const id of ids) {
    if (!isSeriesId(id)) throw new EconomyInputError(`invalid series id: ${id}`);
  }
  return ids;
}

export function parseLimit(value: string | number | undefined): number {
  if (value == null || value === "") return MAX_OBSERVATIONS;
  const limit = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_OBSERVATIONS) {
    throw new EconomyInputError(`limit must be an integer from 1 to ${MAX_OBSERVATIONS}`);
  }
  return limit;
}

export function tokensMatch(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  const length = Math.max(a.length, b.length);
  let diff = a.length === b.length ? 0 : 1;
  for (let i = 0; i < length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export function addDays(iso: string, days: number): string {
  const parsed = parseIsoDate(iso, "date");
  const time = Date.parse(`${parsed}T00:00:00Z`) + days * 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}

export function todayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * The calendar day in Argentina as YYYY-MM-DD. From 00:00 to 03:00 UTC it is the day before `todayIso`.
 * The formatter is built on each call: only the refresh calls this, and the modules that import this file pay nothing.
 */
export function todayInArgentina(now = new Date()): string {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(format.formatToParts(now).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
