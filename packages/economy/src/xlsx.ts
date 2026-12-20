/**
 * A minimal XLSX reader with no dependencies. It reads only what the Treasury
 * workbooks use: stored or deflated zip entries, shared and inline strings,
 * numeric cells. The XML is machine-written, so regular expressions are enough.
 *
 * This file imports nothing from Node, because the package index is bundled
 * for the browser. The caller passes the function that inflates a deflated
 * entry: `inflateRaw` from `inflate-node.ts` on Node.
 */

/** Inflates one raw-deflate entry and refuses to write more than `maxBytes`. */
export type Inflate = (raw: Uint8Array, maxBytes: number) => Uint8Array;

export type Cell = string | number | null;
export interface Sheet {
  name: string;
  rows: Cell[][];
}

/** Largest uncompressed entry accepted, so a hostile file cannot exhaust memory. */
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

/** Reads every entry of a zip archive into memory, keyed by entry name. */
export function readZip(bytes: Uint8Array, inflate: Inflate): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is at least 22 bytes and may be followed by a comment of up to 65535 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip file: no end of central directory record");
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const entries = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== CENTRAL_SIGNATURE) {
      throw new Error("Corrupt zip: bad central directory entry");
    }
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const size = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
    pos += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith("/")) continue;
    if (flags & 1) throw new Error(`Zip entry ${name} is encrypted`);
    if (method !== 0 && method !== 8) throw new Error(`Zip entry ${name} uses unsupported method ${method}`);
    if (size > MAX_ENTRY_BYTES) throw new Error(`Zip entry ${name} declares ${size} bytes, over the limit`);
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
      throw new Error(`Corrupt zip: bad local header for ${name}`);
    }
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    if (dataStart + compressedSize > bytes.length) throw new Error(`Corrupt zip: ${name} runs past the end`);
    const raw = bytes.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? raw : inflate(raw, MAX_ENTRY_BYTES);
    if (data.length !== size) throw new Error(`Corrupt zip: ${name} has the wrong size`);
    entries.set(name, data);
  }
  return entries;
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (match, body: string) => {
    switch (body) {
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "amp":
        return "&";
      case "quot":
        return '"';
      case "apos":
        return "'";
    }
    const code = body[1] === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function attributes(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[m[1]!] = decodeEntities(m[2] ?? m[3] ?? "");
  }
  return out;
}

/** Concatenates every text run of a rich-text or plain string item. */
function textOf(xml: string): string {
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const m of withoutPhonetic.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) out += m[1] ?? "";
  return decodeEntities(out);
}

function readSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  for (const m of xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) out.push(textOf(m[1] ?? ""));
  return out;
}

/** Zero-based column index of a reference such as `B7`. */
function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

function readSheetRows(xml: string, shared: string[]): Cell[][] {
  const rows: Cell[][] = [];
  let nextRow = 0;
  for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowAttrs = attributes(rowMatch[1] ?? "");
    const rowIndex = rowAttrs.r ? Number(rowAttrs.r) - 1 : nextRow;
    nextRow = rowIndex + 1;
    const cells: Cell[] = [];
    let nextColumn = 0;
    for (const cellMatch of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = attributes(cellMatch[1] ?? "");
      const column = attrs.r ? columnIndex(attrs.r) : nextColumn;
      nextColumn = column + 1;
      const body = cellMatch[2] ?? "";
      let value: Cell = null;
      const v = /<v\b[^>]*?>([\s\S]*?)<\/v>/.exec(body)?.[1];
      switch (attrs.t) {
        case "s":
          value = v === undefined ? null : (shared[Number(v)] ?? null);
          break;
        case "inlineStr":
          value = textOf(/<is\b[^>]*?>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? "");
          break;
        case "str":
          value = v === undefined ? null : decodeEntities(v);
          break;
        case "b":
          value = v === undefined ? null : Number(v);
          break;
        case "e":
          value = null;
          break;
        default: {
          const n = v === undefined || v.trim() === "" ? NaN : Number(v);
          value = Number.isFinite(n) ? n : null;
        }
      }
      if (value === null || column < 0) continue;
      while (cells.length < column) cells.push(null);
      cells[column] = value;
    }
    while (rows.length < rowIndex) rows.push([]);
    rows[rowIndex] = cells;
  }
  return rows;
}

function entryText(zip: Map<string, Uint8Array>, name: string): string | undefined {
  const data = zip.get(name);
  return data ? new TextDecoder().decode(data) : undefined;
}

/** Reads every sheet of a workbook, in workbook order, with sparse cells kept in their columns. */
export function readWorkbook(bytes: Uint8Array, inflate: Inflate): Sheet[] {
  const zip = readZip(bytes, inflate);
  const workbook = entryText(zip, "xl/workbook.xml");
  const rels = entryText(zip, "xl/_rels/workbook.xml.rels");
  if (!workbook || !rels) throw new Error("Not a workbook: missing xl/workbook.xml or its relationships");
  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = attributes(m[1] ?? "");
    if (a.Id && a.Target) targets.set(a.Id, a.Target);
  }
  const shared = readSharedStrings(entryText(zip, "xl/sharedStrings.xml"));
  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const a = attributes(m[1] ?? "");
    const target = a["r:id"] ? targets.get(a["r:id"]) : undefined;
    if (!a.name || !target) continue;
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const xml = entryText(zip, path);
    if (xml === undefined) continue;
    sheets.push({ name: a.name, rows: readSheetRows(xml, shared) });
  }
  return sheets;
}
