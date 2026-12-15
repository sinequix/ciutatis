;!function(){try { var e="undefined"!=typeof globalThis?globalThis:"undefined"!=typeof global?global:"undefined"!=typeof window?window:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&((e._debugIds|| (e._debugIds={}))[n]="a53a8fdb-5a56-8b08-5f13-b5a7167b04ca")}catch(e){}}();
module.exports=["[project]/apps/landing/instrumentation.ts [instrumentation] (ecmascript)",((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "onRequestError",
    ()=>onRequestError,
    "register",
    ()=>register
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f40$sentry$2b$nextjs$40$10$2e$78$2e$0_$40$opentelemetry$2b$core$40$2$2e$10$2e$0_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$5f40$opentelemetry$2b$sd_etybiumhpdvzkckadpj6zu4wge$2f$node_modules$2f40$sentry$2f$nextjs$2f$build$2f$cjs$2f$index$2e$server$2e$js__$5b$instrumentation$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/@sentry+nextjs@10.78.0_@opentelemetry+core@2.10.0_@opentelemetry+api@1.9.1__@opentelemetry+sd_etybiumhpdvzkckadpj6zu4wge/node_modules/@sentry/nextjs/build/cjs/index.server.js [instrumentation] (ecmascript)");
globalThis["__SENTRY_SERVER_MODULES__"] = {
    "@ciutatis/adapter-cloudflare-workers-ai": "workspace:*",
    "@dnd-kit/core": "^6.3.1",
    "@dnd-kit/sortable": "^10.0.0",
    "@dnd-kit/utilities": "^3.2.2",
    "@mdxeditor/editor": "^3.52.4",
    "@paperclipai/adapter-claude-local": "workspace:*",
    "@paperclipai/adapter-codex-local": "workspace:*",
    "@paperclipai/adapter-cursor-cloud": "workspace:*",
    "@paperclipai/adapter-cursor-local": "workspace:*",
    "@paperclipai/adapter-gemini-local": "workspace:*",
    "@paperclipai/adapter-kimi-local": "workspace:*",
    "@paperclipai/adapter-grok-local": "workspace:*",
    "@paperclipai/adapter-openclaw-gateway": "workspace:*",
    "@paperclipai/adapter-opencode-local": "workspace:*",
    "@paperclipai/adapter-pi-local": "workspace:*",
    "@paperclipai/hermes-paperclip-adapter": "workspace:*",
    "@base-ui/react": "^1.7.0",
    "@codemirror/lang-yaml": "^6.1.3",
    "@codemirror/language": "^6.12.4",
    "@codemirror/state": "^6.7.2",
    "@codemirror/view": "^6.43.11",
    "@lezer/highlight": "^1.2.3",
    "codemirror": "^6.0.2",
    "i18next": "^26.4.2",
    "motion": "^13.1.1",
    "@paperclipai/adapter-utils": "workspace:*",
    "@ciutatis/civic-shared": "workspace:*",
    "@paperclipai/shared": "workspace:*",
    "@radix-ui/react-slot": "^1.2.4",
    "@sentry/browser": "^10.65.0",
    "@sentry/nextjs": "^10.65.0",
    "@tailwindcss/typography": "^0.5.19",
    "@tanstack/react-query": "^5.90.21",
    "class-variance-authority": "^0.7.1",
    "clsx": "^2.1.1",
    "cmdk": "^1.1.1",
    "leaflet": "^1.9.4",
    "lucide-react": "^0.574.0",
    "mermaid": "^11.12.0",
    "next": "^16.2.6",
    "radix-ui": "^1.4.3",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "react-i18next": "^17.0.15",
    "react-markdown": "^10.1.0",
    "react-resizable-panels": "^4.12.3",
    "react-router-dom": "^7.1.5",
    "remark-gfm": "^4.0.1",
    "tailwind-merge": "^3.4.1",
    "@opennextjs/cloudflare": "^1.3.0",
    "@tailwindcss/postcss": "^4.0.7",
    "@types/leaflet": "^1.9.21",
    "@types/node": "^25.2.3",
    "@types/react": "^19.0.8",
    "@types/react-dom": "^19.0.3",
    "tailwindcss": "^4.0.7",
    "typescript": "^5.7.3",
    "wrangler": "^4.40.0"
};
globalThis["_sentryRewritesTunnelPath"] = "/monitoring";
globalThis["_sentryTunnelRouteMode"] = "rewrite";
globalThis["_sentryNextJsVersion"] = "16.5.0";
;
async function register() {
    if ("TURBOPACK compile-time truthy", 1) {
        await __turbopack_context__.A("[project]/apps/landing/sentry.server.config.ts [instrumentation] (ecmascript, async loader)");
    }
    if ("TURBOPACK compile-time falsy", 0) //TURBOPACK unreachable
    ;
}
const onRequestError = __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f40$sentry$2b$nextjs$40$10$2e$78$2e$0_$40$opentelemetry$2b$core$40$2$2e$10$2e$0_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$5f40$opentelemetry$2b$sd_etybiumhpdvzkckadpj6zu4wge$2f$node_modules$2f40$sentry$2f$nextjs$2f$build$2f$cjs$2f$index$2e$server$2e$js__$5b$instrumentation$5d$__$28$ecmascript$29$__["captureRequestError"];
}),"[turbopack]/shared/module-cache.ts [instrumentation] (ecmascript)",((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "cache",
    ()=>cache
]);
'use turbopack: no side effects';
const moduleCache = __turbopack_context__.c;
/**
 * Property keys always reach a `Proxy` trap as strings, but `ModuleId` is
 * `string | number` and the id kind is fixed for a build: either every id is a
 * number or every id is a string. Detect this by testing our own id.
 */ const idsAreNumeric = typeof __turbopack_context__.m.id === 'number';
// Coerce a string object propty to a ModuleId so it can match the cache.
function toKey(key) {
    if (!idsAreNumeric) return key;
    // A non-canonical spelling (`"0123"`, `"1e3"`, `" 1"`) is not any module's
    // id, so leave it as a string: it will simply miss, as it would have against
    // the object cache.  Without this "1x" would coerce to 1 which might match a module, incorrectly
    const numeric = Number(key);
    return String(numeric) === key ? numeric : key;
}
const cache = new Proxy(// Use an empty object as the 'target' so we can implement ownKeys
{}, {
    get (_target, key) {
        if (typeof key !== 'string') return undefined;
        return moduleCache.get(toKey(key));
    },
    set (_target, key, value) {
        if (typeof key !== 'string') return false;
        moduleCache.set(toKey(key), value);
        return true;
    },
    has (_target, key) {
        return typeof key === 'string' && moduleCache.has(toKey(key));
    },
    deleteProperty (_target, key) {
        if (typeof key !== 'string') return false;
        moduleCache.delete(toKey(key));
        return true;
    },
    ownKeys () {
        return Array.from(moduleCache.keys(), String);
    },
    // `ownKeys` alone is not enough: `Object.keys()` filters by enumerability, so
    // it invokes this trap for every key returned above.
    getOwnPropertyDescriptor (_target, key) {
        if (typeof key !== 'string') return undefined;
        const id = toKey(key);
        if (!moduleCache.has(id)) return undefined;
        return {
            value: moduleCache.get(id),
            writable: true,
            enumerable: true,
            configurable: true
        };
    }
});
}),"[externals]/child_process [external] (child_process, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("child_process", () => require("child_process"));

module.exports = mod;
}),"[externals]/diagnostics_channel [external] (diagnostics_channel, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("diagnostics_channel", () => require("diagnostics_channel"));

module.exports = mod;
}),"[externals]/events [external] (events, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("events", () => require("events"));

module.exports = mod;
}),"[externals]/fs [external] (fs, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("fs", () => require("fs"));

module.exports = mod;
}),"[externals]/module [external] (module, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("module", () => require("module"));

module.exports = mod;
}),"[externals]/node:async_hooks [external] (node:async_hooks, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:async_hooks", () => require("node:async_hooks"));

module.exports = mod;
}),"[externals]/node:child_process [external] (node:child_process, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:child_process", () => require("node:child_process"));

module.exports = mod;
}),"[externals]/node:diagnostics_channel [external] (node:diagnostics_channel, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:diagnostics_channel", () => require("node:diagnostics_channel"));

module.exports = mod;
}),"[externals]/node:events [external] (node:events, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:events", () => require("node:events"));

module.exports = mod;
}),"[externals]/node:fs [external] (node:fs, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:fs", () => require("node:fs"));

module.exports = mod;
}),"[externals]/node:http [external] (node:http, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:http", () => require("node:http"));

module.exports = mod;
}),"[externals]/node:https [external] (node:https, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:https", () => require("node:https"));

module.exports = mod;
}),"[externals]/node:module [external] (node:module, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:module", () => require("node:module"));

module.exports = mod;
}),"[externals]/node:net [external] (node:net, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:net", () => require("node:net"));

module.exports = mod;
}),"[externals]/node:os [external] (node:os, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:os", () => require("node:os"));

module.exports = mod;
}),"[externals]/node:path [external] (node:path, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:path", () => require("node:path"));

module.exports = mod;
}),"[externals]/node:readline [external] (node:readline, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:readline", () => require("node:readline"));

module.exports = mod;
}),"[externals]/node:stream [external] (node:stream, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:stream", () => require("node:stream"));

module.exports = mod;
}),"[externals]/node:tls [external] (node:tls, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:tls", () => require("node:tls"));

module.exports = mod;
}),"[externals]/node:tty [external] (node:tty, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:tty", () => require("node:tty"));

module.exports = mod;
}),"[externals]/node:url [external] (node:url, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:url", () => require("node:url"));

module.exports = mod;
}),"[externals]/node:util [external] (node:util, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:util", () => require("node:util"));

module.exports = mod;
}),"[externals]/node:worker_threads [external] (node:worker_threads, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:worker_threads", () => require("node:worker_threads"));

module.exports = mod;
}),"[externals]/node:zlib [external] (node:zlib, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("node:zlib", () => require("node:zlib"));

module.exports = mod;
}),"[externals]/path [external] (path, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("path", () => require("path"));

module.exports = mod;
}),"[externals]/perf_hooks [external] (perf_hooks, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("perf_hooks", () => require("perf_hooks"));

module.exports = mod;
}),"[externals]/url [external] (url, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("url", () => require("url"));

module.exports = mod;
}),"[externals]/util [external] (util, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("util", () => require("util"));

module.exports = mod;
}),"[externals]/worker_threads [external] (worker_threads, cjs)",((__turbopack_context__, module, exports) => {

var mod = __turbopack_context__.x("worker_threads", () => require("worker_threads"));

module.exports = mod;
})];

//# debugId=a53a8fdb-5a56-8b08-5f13-b5a7167b04ca
//# sourceMappingURL=%5Broot-of-the-server%5D__06ug6ynvtspzu._.js.map