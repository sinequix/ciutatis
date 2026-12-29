const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function utcDateFromTimestamp(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const millis = value < 1e12 ? value * 1000 : value;
  const date = new Date(millis);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function geoSitemapLastmod(entityUpdatedAt: number, datasetUpdatedAt: string | null): string {
  const entityDate = utcDateFromTimestamp(entityUpdatedAt);
  const datasetDate = datasetUpdatedAt && DATE.test(datasetUpdatedAt) ? datasetUpdatedAt : null;
  if (entityDate && datasetDate) return entityDate > datasetDate ? entityDate : datasetDate;
  return entityDate ?? datasetDate ?? "";
}

export function buildGeoSitemapXml(
  rows: Array<{ path_prefix: string; updated_at: number }>,
  datasetUpdatedAt: string | null,
  origin = "https://ciutatis.com",
): string {
  const urls = rows
    .map((row) => {
      const lastmod = geoSitemapLastmod(Number(row.updated_at), datasetUpdatedAt);
      const lastmodTag = lastmod ? `<lastmod>${lastmod}</lastmod>` : "";
      return `<url><loc>${origin}${row.path_prefix}</loc>${lastmodTag}</url>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}

export function municipiosRetrievedAt(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const retrievedAt = (payload as { retrievedAt?: unknown }).retrievedAt;
  return typeof retrievedAt === "string" && DATE.test(retrievedAt) ? retrievedAt : null;
}
