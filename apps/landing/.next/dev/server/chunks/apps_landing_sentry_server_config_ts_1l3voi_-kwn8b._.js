;!function(){try { var e="undefined"!=typeof globalThis?globalThis:"undefined"!=typeof global?global:"undefined"!=typeof window?window:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&((e._debugIds|| (e._debugIds={}))[n]="8fcfe6df-3467-8556-19ae-ea8ae1694075")}catch(e){}}();
module.exports=["[project]/apps/landing/sentry.server.config.ts [instrumentation] (ecmascript)",((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f40$sentry$2b$nextjs$40$10$2e$78$2e$0_$40$opentelemetry$2b$core$40$2$2e$10$2e$0_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$5f40$opentelemetry$2b$sd_etybiumhpdvzkckadpj6zu4wge$2f$node_modules$2f40$sentry$2f$nextjs$2f$build$2f$cjs$2f$index$2e$server$2e$js__$5b$instrumentation$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/@sentry+nextjs@10.78.0_@opentelemetry+core@2.10.0_@opentelemetry+api@1.9.1__@opentelemetry+sd_etybiumhpdvzkckadpj6zu4wge/node_modules/@sentry/nextjs/build/cjs/index.server.js [instrumentation] (ecmascript)");
;
/**
 * Next.js server runtime for landing + admin host.
 * Prefer SENTRY_ADMIN_DSN when explicitly targeting the admin project; otherwise
 * public-site DSN remains the default for ciutatis.com.
 */ const PUBLIC_DSN = "https://dbe2a85e0768cbf6427765b62a2a920c@o4510991955263488.ingest.us.sentry.io/4511718039289856";
const ADMIN_DSN = "https://8308468049519770565f0442f19a7862@o4510991955263488.ingest.us.sentry.io/4511718399541253";
const dsn = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN ?? (process.env.SENTRY_PROJECT === "ciutatis-admin" ? ADMIN_DSN : PUBLIC_DSN);
__TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f40$sentry$2b$nextjs$40$10$2e$78$2e$0_$40$opentelemetry$2b$core$40$2$2e$10$2e$0_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$5f40$opentelemetry$2b$sd_etybiumhpdvzkckadpj6zu4wge$2f$node_modules$2f40$sentry$2f$nextjs$2f$build$2f$cjs$2f$index$2e$server$2e$js__$5b$instrumentation$5d$__$28$ecmascript$29$__["init"]({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? ("TURBOPACK compile-time value", "development"),
    sendDefaultPii: true,
    enableLogs: true,
    includeLocalVariables: true,
    tracesSampleRate: 1.0
});
})];

//# debugId=8fcfe6df-3467-8556-19ae-ea8ae1694075
//# sourceMappingURL=apps_landing_sentry_server_config_ts_1l3voi_-kwn8b._.js.map