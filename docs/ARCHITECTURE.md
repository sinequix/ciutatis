# Ciutatis architecture

This document describes the live Cloudflare stack that serves Ciutatis. The source of truth is the Wrangler config and worker code in this repository.

`server/` and `ui/` remain the inherited Paperclip control plane for the internal operations panel. They are not the public edge path.

## Request path

```
Browser
  ├─ ciutatis.com/*                  → ciutatis-dispatcher
  │                                    ├─ /__dispatcher/health
  │                                    ├─ /sitemaps/geo-ar.xml
  │                                    ├─ tenant /__tenant/* APIs
  │                                    └─ everything else → env.LANDING → ciutatis-web
  ├─ ciutatis.com/api/economy/*      → ciutatis-economy
  ├─ ciutatis.com/api/public/*       → ciutatis-admin-api
  ├─ ciutatis.com/api/*              → ciutatis-api
  ├─ www.ciutatis.com/api/*          → ciutatis-api
  ├─ admin.ciutatis.com/*            → ciutatis-web
  ├─ admin.ciutatis.com/api/*        → ciutatis-admin-api
  └─ status.ciutatis.com/*           → ciutatis-status
```

Cloudflare sends a request to the most specific matching route. `/api/economy/*` and `/api/public/*` therefore win over `/api/*`. The dispatcher route `ciutatis.com/*` receives the remaining public pages and proxies them to `ciutatis-web`.

More specific Worker routes also win over the dispatcher. A browser call to `https://ciutatis.com/api/health` never enters `ciutatis-dispatcher`.

## Workers

| Worker | Config | Public routes | Role |
| --- | --- | --- | --- |
| `ciutatis-dispatcher` | `workers/dispatcher/wrangler.toml` | `ciutatis.com/*`, `www.ciutatis.com/*` | Edge router, security headers, tenant APIs, geo sitemap |
| `ciutatis-web` | `apps/landing/wrangler.toml` | `admin.ciutatis.com/*`, plus `workers.dev` | Unified Next.js site (public pages and admin shell) |
| `ciutatis-admin-api` | `workers/api/wrangler.toml` | `admin.ciutatis.com/api/*`, `ciutatis.com/api/public/*` | Admin API, cookie auth, public portal API |
| `ciutatis-api` | `workers/api/wrangler.public.toml` | `ciutatis.com/api/*`, `www.ciutatis.com/api/*` | Public API host for `/api/*` |
| `ciutatis-economy` | `workers/economy/wrangler.toml` | `ciutatis.com/api/economy/*` | Economy panel, guide, saved panels, published shares |
| `ciutatis-status` | `workers/status/wrangler.toml` | `status.ciutatis.com/*` | Status page and `/api/status` |

`workers/tenant-runtime` is a template worker (`ciutatis-tenant-runtime-template`). It is not one of the six live production workers above.

`ciutatis-web` keeps `workers_dev = true` because the dispatcher still has `LANDING_ORIGIN = "https://ciutatis-web.jorge-b9f.workers.dev"` as a fallback when the service binding is absent. Production traffic uses the `LANDING` binding.

`ciutatis-economy` sets `workers_dev = false` and `preview_urls = false`. Every request arrives through the `ciutatis.com` zone.

## Bindings

Account: `b9f5ebc6c05975fab56f056782461b77`.

### Shared data stores

| Resource | Name / id | Bound as |
| --- | --- | --- |
| D1 | `ciutatis-db` / `2978f493-067e-40c8-ab7d-ca4b2926d17c` | `DB` on dispatcher, admin API, public API, and economy |
| R2 | `ciutatis-assets` | `ASSETS` on dispatcher, admin API, and public API |
| R2 | `ciutatis-economy-raw` | `RAW` on economy |
| R2 | `ciutatis-economy-shares` | `SHARES` on economy |
| KV | `9e5684759e4c44c9afb714a552f709b0` | `ROUTING_CACHE` and `TENANT_CACHE` on dispatcher |
| KV | `ab19e1c5abe54868a89462c46570cad1` | `CIUTATIS_SESSIONS` on admin API and public API |
| KV | `4977305446284d7eb8a00dac7fc9e500` | `STATUS_CACHE` on status |

D1 migrations for the hosted schema live in `packages/db-cloudflare/src/migrations`.

### Service bindings

| From | Binding | Target |
| --- | --- | --- |
| `ciutatis-dispatcher` | `LANDING` | `ciutatis-web` |
| `ciutatis-web` | `ECONOMY` | `ciutatis-economy` |
| `ciutatis-web` | `ASSETS` | OpenNext static assets |
| `ciutatis-economy` | `ACCOUNTS` | `ciutatis-admin-api` |
| `ciutatis-status` | `PUBLIC_API` | `ciutatis-api` |
| `ciutatis-status` | `ADMIN_API` | `ciutatis-admin-api` |

The dispatcher calls `env.LANDING.fetch(...)` when the binding is present. If it is missing, the dispatcher falls back to `fetch(LANDING_ORIGIN)`.

`ciutatis-web` needs the `ECONOMY` binding because a `fetch` from one Worker to another Worker on the same zone does not reach the target. The published-panel page uses that binding for the title, description, and 404.

`ciutatis-economy` asks `ciutatis-admin-api` who the caller is before it serves saved panels. If that service is down, saved panels answer 503 and the rest of the economy worker keeps working.

### Durable Objects and queues

Only `ciutatis-economy` declares Durable Objects:

| Binding | Class | Use |
| --- | --- | --- |
| `ECONOMY_GUIDE` | `EconomyGuide` | Guide session state |
| `ECONOMY_DECIDE_BUDGET` | `DecideBudget` | Daily model-run budget (`all`), per-address rate-limit windows (`rate:<bucket>:<address>`) and, with the paid gate, per-person windows (`rate:<bucket>:user:<id>`) and quotas (`person:<id>`) |

Economy also binds queue `ciutatis-economy-ingest` as producer `INGEST_QUEUE` and as a consumer. Ingest stays off, so the consumer drops messages.

`ciutatis-economy` also declares an `AI` binding. The binding can exist while model calls stay disabled. See Workers AI below.

## Workers AI

Workers AI is off in production config. A deploy of the committed Wrangler files does not call models.

| Variable | Worker | Committed value | Effect |
| --- | --- | --- | --- |
| `CLOUDFLARE_WORKERS_AI_ENABLED` | `ciutatis-admin-api`, `ciutatis-api` | `"false"` | Heartbeats and the environment probe call `ai/run` only when this is `"true"` |
| `ECONOMY_DECIDE_ENABLED` | `ciutatis-economy` | `"false"` | `POST /api/economy/decide`, `/decide/shape`, and `/decide/formula` stay closed |
| `ECONOMY_DECIDE_DAILY_CAP` | `ciutatis-economy` | `"0"` | Zero refuses every model run. A missing or invalid value also means 0 |
| `ECONOMY_DECIDE_PAID` | `ciutatis-economy` | `"true"` | Anything but `"false"` keeps the paid gate: once the three routes are open, only a signed-in person with a paid row in `account_subscriptions` reaches a model |
| `ECONOMY_DECIDE_USER_DAILY`, `ECONOMY_DECIDE_USER_MONTHLY` | `ciutatis-economy` | `"600"`, `"3300"` | Model runs for one paying person, a UTC day and a UTC month. They divide the daily cap and never add to it. A missing or invalid value means 0 |
| `BILLING_MODE`, `REBILL_PLAN_ID`, and the secrets `REBILL_API_KEY`, `REBILL_WEBHOOK_SECRET` | `ciutatis-economy` | not set | Charging is off: `/api/economy/me/subscription` shows what a person has and starts nothing, and `POST /api/economy/billing/rebill` answers 404. With all four, a person starts a card subscription at Rebill and Rebill's signed notices update `account_subscriptions`. `"test"` takes only Rebill's test organization, and only then does a test payment give access |
| `ECONOMY_INGEST_ENABLED` | `ciutatis-economy` | `"false"` | Ingest routes and the queue consumer stay off |
| `ECONOMY_PRIVATE_SERIES` | `ciutatis-economy` | `"false"` | `/api/economy/panel` does not serve private series |

The weekday economy refresh workflow also sets `ECONOMY_DECIDE_ENABLED=false`.

Do not raise these flags in a routine deploy. Turning model routes back on is a separate, billed change.

## Public surfaces

| URL | Served by |
| --- | --- |
| `https://ciutatis.com/` | dispatcher → `ciutatis-web` |
| `https://ciutatis.com/economy` | dispatcher → `ciutatis-web` |
| `https://ciutatis.com/api/health` | `ciutatis-api` |
| `https://ciutatis.com/api/public/openapi.json` | `ciutatis-admin-api` |
| `https://ciutatis.com/api/economy/health` | `ciutatis-economy` |
| `https://admin.ciutatis.com/` | `ciutatis-web` |
| `https://admin.ciutatis.com/api/health` | `ciutatis-admin-api` |
| `https://status.ciutatis.com/` | `ciutatis-status` |
| `https://status.ciutatis.com/api/status` | `ciutatis-status` |

The status worker checks the public site, public API, admin shell, admin API, economy health, economy panel vintage, and the municipios index. A cron runs every five minutes.

## Data refresh

Two GitHub Actions rebuild published data and open a pull request. Neither workflow deploys a Worker.

- `.github/workflows/civic-data-refresh.yml` rebuilds `apps/landing/public/data/municipios/` every Monday at 12:00 UTC.
- `.github/workflows/economy-data-refresh.yml` rebuilds `packages/economy/snapshots/` on weekdays at 12:00 UTC.

See [DEPLOY.md](DEPLOY.md) for the operator commands.

## Pull request checks

`.github/workflows/pr.yml` runs on every pull request. Its `scope` job lists the changed paths and passes them to `.github/scripts/ciutatis-pr-scope.mjs`.

- **A path outside the Ciutatis list changed.** The workflow runs the Paperclip suite (`paperclipai/paperclip/.github/workflows/pr-trusted.yml@master`), about 250 runner minutes for each push.
- **Only Ciutatis paths changed.** The suite is skipped. `.github/workflows/pr-ciutatis.yml` reports `ci / policy`, `ci / verify`, and `ci / e2e` instead, because the `main` ruleset requires those three names. `ci / policy` runs the Node version policy. `ci / verify` and `ci / e2e` run nothing.

The Paperclip suite does not run the Ciutatis tests, but its Build job (`pnpm -r build`) builds the Ciutatis packages. A pull request that skips the suite skips that build, so no job builds, typechecks, or tests the Ciutatis packages on it. Run the package checks locally.

The Ciutatis list is `CIUTATIS_DIRECTORIES` and `CIUTATIS_FILES` in the script: `apps/`, `workers/`, `packages/economy/`, `packages/civic-shared/`, `packages/db-cloudflare/`, `docs/`, `.cursor/`, `workfiles/`, and `CLOUDFLARE-MIGRATION.md`. Every other path counts as Paperclip, and so does a diff the job cannot read. Add a directory to the list only if no Paperclip package depends on it.

A `package.json` under a Ciutatis directory counts as Paperclip when the pull request adds it, removes it, or changes anything the shared workspace install reads: dependencies, `engines`, `name`, `pnpm` settings, or an install script (`preinstall`, `install`, `postinstall`, `prepare`). A change to its other scripts, `exports`, `files`, or `description` does not.

To run the Paperclip suite on a pull request that changes only Ciutatis paths, add the `full-ci` label.

## What this document does not replace

- [DEPLOY.md](DEPLOY.md) is the deploy and smoke runbook.
- `workers/api/README.md` covers API secrets, public accounts, and local `wrangler dev`.
- `docs/economy-dashboard/DESIGN.md` covers the economy panel design.
- `doc/DEVELOPING.md` covers the inherited control-plane development loop.
