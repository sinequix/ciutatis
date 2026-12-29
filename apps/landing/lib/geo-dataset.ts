const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function municipiosDatasetLastmod(index: { retrievedAt?: unknown }): string | null {
  return typeof index.retrievedAt === "string" && DATE.test(index.retrievedAt) ? index.retrievedAt : null;
}
