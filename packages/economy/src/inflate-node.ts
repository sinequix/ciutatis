import { inflateRawSync } from "node:zlib";

import type { Inflate } from "./xlsx.js";

/**
 * The inflater for Node. It lives in its own file, and the package index does
 * not export it, so nothing that the browser bundles reaches `node:zlib`.
 */
export const inflateRaw: Inflate = (raw, maxBytes) => inflateRawSync(raw, { maxOutputLength: maxBytes });
