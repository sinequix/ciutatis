export type ServiceStatus = "ok" | "degraded" | "down";

export interface Freshness {
  vintage: string | null;
  generatedAt: string | null;
  retrievedAt: string | null;
  ageMs: number | null;
  stale: boolean;
  maxAgeMs: number | null;
}

export interface ServiceCheck {
  id: string;
  name: string;
  url: string;
  status: ServiceStatus;
  latencyMs: number | null;
  httpStatus: number | null;
  freshness: Freshness | null;
  summary: string;
  details: string;
}

export interface CheckOptions {
  now?: Date;
  maxAgeDays?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export const DEFAULT_MAX_VINTAGE_AGE_DAYS = 7;
export const CHECK_TIMEOUT_MS = 10_000;
const PREFIX_BYTES = 2_048;
const DAY_MS = 24 * 60 * 60 * 1000;

const ECONOMY_HEALTH_ID = "economy-health";
const ECONOMY_PANEL_ID = "economy-panel";
const MUNICIPIOS_INDEX_ID = "municipios-index";

export function economyCheckUrls(publicOrigin: string): {
  health: string;
  panel: string;
  municipios: string;
} {
  const origin = publicOrigin.replace(/\/+$/, "");
  return {
    health: `${origin}/api/economy/health`,
    panel: `${origin}/api/economy/panel`,
    municipios: `${origin}/data/municipios/index.json`,
  };
}

export function parseMaxAgeDays(value: string | undefined, fallback = DEFAULT_MAX_VINTAGE_AGE_DAYS): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function parseIsoDateMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T00:00:00.000Z`);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

export function freshnessFromTimestamp(
  timestamp: string | null,
  now: Date,
  maxAgeDays: number,
  fields: Partial<Pick<Freshness, "vintage" | "generatedAt" | "retrievedAt">> = {},
): Freshness {
  const maxAgeMs = maxAgeDays * DAY_MS;
  const timestampMs = parseIsoDateMs(timestamp);
  const ageMs = timestampMs === null ? null : Math.max(0, now.getTime() - timestampMs);
  return {
    vintage: fields.vintage ?? null,
    generatedAt: fields.generatedAt ?? null,
    retrievedAt: fields.retrievedAt ?? null,
    ageMs,
    stale: ageMs === null ? true : ageMs > maxAgeMs,
    maxAgeMs,
  };
}

export function extractJsonStringField(raw: string, field: string): string | null {
  const match = raw.match(new RegExp(`"${field}"\\s*:\\s*"([^"]+)"`));
  return match?.[1] ?? null;
}

async function readPrefix(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    return response.text();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  const merged = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const remaining = merged.length - offset;
    if (remaining <= 0) break;
    const slice = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk;
    merged.set(slice, offset);
    offset += slice.byteLength;
  }

  return new TextDecoder().decode(merged);
}

async function fetchWithTiming(
  url: string,
  options: CheckOptions,
): Promise<{ response: Response; latencyMs: number }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CHECK_TIMEOUT_MS;
  const startedAt = Date.now();
  const response = await fetchImpl(url, {
    headers: {
      accept: "application/json",
      "cache-control": "no-cache",
      pragma: "no-cache",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { response, latencyMs: Date.now() - startedAt };
}

function downCheck(
  id: string,
  name: string,
  url: string,
  details: string,
  latencyMs: number | null,
  httpStatus: number | null,
  freshness: Freshness | null = null,
): ServiceCheck {
  return {
    id,
    name,
    url,
    status: "down",
    latencyMs,
    httpStatus,
    freshness,
    summary: "Check failed",
    details,
  };
}

export async function checkEconomyHealth(url: string, options: CheckOptions = {}): Promise<ServiceCheck> {
  const name = "Economy health";
  try {
    const { response, latencyMs } = await fetchWithTiming(url, options);
    const rawBody = await response.text();
    let body: { ok?: unknown } | null = null;
    try {
      body = JSON.parse(rawBody) as { ok?: unknown };
    } catch {
      body = null;
    }

    if (response.ok && body?.ok === true) {
      return {
        id: ECONOMY_HEALTH_ID,
        name,
        url,
        status: "ok",
        latencyMs,
        httpStatus: response.status,
        freshness: null,
        summary: "Healthy",
        details: "Economy health endpoint returned ok=true.",
      };
    }

    return downCheck(
      ECONOMY_HEALTH_ID,
      name,
      url,
      `Expected JSON body with ok=true, received HTTP ${response.status}${rawBody ? ` and body ${rawBody.slice(0, 160)}` : ""}.`,
      latencyMs,
      response.status,
    );
  } catch (error) {
    return downCheck(
      ECONOMY_HEALTH_ID,
      name,
      url,
      error instanceof Error ? error.message : "Unknown fetch error",
      null,
      null,
    );
  }
}

export async function checkEconomyPanel(url: string, options: CheckOptions = {}): Promise<ServiceCheck> {
  const name = "Economy panel";
  const now = options.now ?? new Date();
  const maxAgeDays = options.maxAgeDays ?? DEFAULT_MAX_VINTAGE_AGE_DAYS;

  try {
    const { response, latencyMs } = await fetchWithTiming(url, options);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return downCheck(
        ECONOMY_PANEL_ID,
        name,
        url,
        `Expected HTTP 200 from the economy panel, received ${response.status}.`,
        latencyMs,
        response.status,
      );
    }

    const prefix = await readPrefix(response, PREFIX_BYTES);
    const vintage = extractJsonStringField(prefix, "vintage");
    const generatedAt = extractJsonStringField(prefix, "generatedAt");
    const freshnessTimestamp = vintage ?? generatedAt;
    const freshness = freshnessFromTimestamp(freshnessTimestamp, now, maxAgeDays, { vintage, generatedAt });

    if (!vintage && !generatedAt) {
      return {
        id: ECONOMY_PANEL_ID,
        name,
        url,
        status: "degraded",
        latencyMs,
        httpStatus: response.status,
        freshness,
        summary: "Panel vintage missing",
        details: "Panel responded, but the snapshot did not include a vintage or generatedAt timestamp.",
      };
    }

    if (freshness.stale) {
      return {
        id: ECONOMY_PANEL_ID,
        name,
        url,
        status: "degraded",
        latencyMs,
        httpStatus: response.status,
        freshness,
        summary: "Panel data is stale",
        details: `Panel vintage ${vintage ?? generatedAt} is older than ${maxAgeDays} days.`,
      };
    }

    return {
      id: ECONOMY_PANEL_ID,
      name,
      url,
      status: "ok",
      latencyMs,
      httpStatus: response.status,
      freshness,
      summary: "Panel is fresh",
      details: `Panel vintage ${vintage ?? generatedAt} is within the ${maxAgeDays}-day freshness window.`,
    };
  } catch (error) {
    return downCheck(
      ECONOMY_PANEL_ID,
      name,
      url,
      error instanceof Error ? error.message : "Unknown fetch error",
      null,
      null,
    );
  }
}

export async function checkMunicipiosIndex(url: string, options: CheckOptions = {}): Promise<ServiceCheck> {
  const name = "Municipios index";
  const now = options.now ?? new Date();
  const maxAgeDays = options.maxAgeDays ?? DEFAULT_MAX_VINTAGE_AGE_DAYS;

  try {
    const { response, latencyMs } = await fetchWithTiming(url, options);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return downCheck(
        MUNICIPIOS_INDEX_ID,
        name,
        url,
        `Expected HTTP 200 from the municipios index, received ${response.status}.`,
        latencyMs,
        response.status,
      );
    }

    const prefix = await readPrefix(response, PREFIX_BYTES);
    const retrievedAt = extractJsonStringField(prefix, "retrievedAt");
    const hasMunicipios = prefix.includes('"municipios"');
    const freshness = retrievedAt
      ? freshnessFromTimestamp(retrievedAt, now, maxAgeDays, { retrievedAt })
      : null;

    if (!hasMunicipios) {
      return downCheck(
        MUNICIPIOS_INDEX_ID,
        name,
        url,
        "Municipios index responded, but the JSON prefix did not include a municipios collection.",
        latencyMs,
        response.status,
        freshness,
      );
    }

    return {
      id: MUNICIPIOS_INDEX_ID,
      name,
      url,
      status: "ok",
      latencyMs,
      httpStatus: response.status,
      freshness,
      summary: "Index available",
      details: retrievedAt
        ? `Municipios index is available (retrievedAt=${retrievedAt}).`
        : "Municipios index is available.",
    };
  } catch (error) {
    return downCheck(
      MUNICIPIOS_INDEX_ID,
      name,
      url,
      error instanceof Error ? error.message : "Unknown fetch error",
      null,
      null,
    );
  }
}

export async function runEconomyChecks(
  publicOrigin: string,
  options: CheckOptions = {},
): Promise<ServiceCheck[]> {
  const urls = economyCheckUrls(publicOrigin);
  return Promise.all([
    checkEconomyHealth(urls.health, options),
    checkEconomyPanel(urls.panel, options),
    checkMunicipiosIndex(urls.municipios, options),
  ]);
}

export function overallServiceStatus(statuses: ServiceStatus[]): ServiceStatus {
  if (statuses.some((status) => status === "down")) return "down";
  if (statuses.some((status) => status === "degraded")) return "degraded";
  return "ok";
}
