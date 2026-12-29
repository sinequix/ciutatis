import { readFile } from "node:fs/promises";
import path from "node:path";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function municipiosDatasetLastmod(index: { retrievedAt?: unknown }): string | null {
  return typeof index.retrievedAt === "string" && DATE.test(index.retrievedAt) ? index.retrievedAt : null;
}

export async function readMunicipiosDatasetLastmod(
  indexPath = path.join(process.cwd(), "public/data/municipios/index.json"),
): Promise<string | null> {
  try {
    const raw = await readFile(indexPath, "utf8");
    return municipiosDatasetLastmod(JSON.parse(raw) as { retrievedAt?: unknown });
  } catch {
    return null;
  }
}
