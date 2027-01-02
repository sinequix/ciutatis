# Ciutatis deploy

Deploy is manual. No GitHub Action publishes a Cloudflare Worker. After a merge that changes a worker, deploy that worker, then run the production smoke test.

Read [ARCHITECTURE.md](ARCHITECTURE.md) for routes and bindings. Use Node 24.11 or newer. Run the commands from the repository root unless a step says otherwise.

## Before you deploy

1. Confirm the working tree is the revision you intend to publish.
2. Confirm Workers AI stays off in the Wrangler files you are about to deploy:
   - `CLOUDFLARE_WORKERS_AI_ENABLED="false"` in `workers/api/wrangler.toml` and `workers/api/wrangler.public.toml`
   - `ECONOMY_DECIDE_ENABLED="false"`, `ECONOMY_DECIDE_DAILY_CAP="0"`, and `ECONOMY_INGEST_ENABLED="false"` in `workers/economy/wrangler.toml`
3. Authenticate Wrangler against the Ciutatis account (`b9f5ebc6c05975fab56f056782461b77`).
4. If the change includes D1 migrations, apply them before the workers that need the new schema:

```sh
cd workers/api
pnpm exec wrangler d1 migrations apply ciutatis-db --remote
```

Secrets stay out of git. Set them with `wrangler secret put` as described in `workers/api/README.md`.

## Why some deploys pass `--env=""`

`workers/api/wrangler.toml` and `apps/landing/wrangler.toml` declare named environments `[env.production]` and `[env.staging]`. Those named blocks set only the worker name. They do not repeat D1, R2, KV, vars, or service bindings.

Wrangler does not inherit those bindings into a named environment. A deploy with `--env production` would publish a worker without `DB`, `ASSETS`, `CIUTATIS_SESSIONS`, or `ECONOMY`.

`--env=""` selects the top-level config, which has the live bindings. Use it for `ciutatis-admin-api` and `ciutatis-web`.

The other live workers have no named environments. Deploy them without `--env`.

## Deploy each worker

Deploy only the workers whose code or config changed. When several workers change, use this order so service bindings point at workers that already exist:

1. `ciutatis-admin-api`
2. `ciutatis-api`
3. `ciutatis-economy`
4. `ciutatis-web`
5. `ciutatis-dispatcher`
6. `ciutatis-status`

### `ciutatis-admin-api`

```sh
cd workers/api
pnpm exec wrangler deploy --env=""
```

This publishes `workers/api/wrangler.toml`: `admin.ciutatis.com/api/*` and `ciutatis.com/api/public/*`.

The deploy output must list the service binding `ECONOMY` to `ciutatis-economy`. Deleting an account (`POST /api/public/auth/delete-account`) asks that worker to stop what the person pays and to delete the numbers of their shared links, and deletes nothing unless it answers 200. Without the binding, or while `ciutatis-economy` is a version without `POST /api/economy/me/leave`, the route answers 503 and the account stays. So the order above is safe for this: the page that shows the button, `ciutatis-web`, goes last. `ciutatis-economy` binds this worker too, to ask who is signed in; each of the two deploys by itself.

### `ciutatis-api`

```sh
cd workers/api
pnpm exec wrangler deploy --config wrangler.public.toml
```

This publishes `ciutatis.com/api/*` and `www.ciutatis.com/api/*`. Do not pass `--config wrangler.toml` here: that file is the admin API.

### `ciutatis-economy`

```sh
cd workers/economy
pnpm exec wrangler deploy
```

Confirm the deploy output still shows `ECONOMY_DECIDE_ENABLED="false"`, `ECONOMY_DECIDE_DAILY_CAP="0"`, and `ECONOMY_INGEST_ENABLED="false"`.

`ECONOMY_DECIDE_PAID` must not be `"false"` in a deploy: any other value keeps the paid gate in front of the model routes. The gate reads `account_subscriptions` (migration `0015`), so apply the D1 migrations before `ECONOMY_DECIDE_ENABLED` is ever set to `"true"`. While the routes are off they answer 404 without reading that table.

`GET /api/economy/me/subscription` does read that table, with charging on or off, and the account page asks it on every visit. Without migration `0015` it answers 500: the page then draws no subscription block and the worker logs an error for each visit. So apply the D1 migrations before deploying the worker that has these routes, and deploy that worker before the page.

That route never waits for Rebill. It answers with what the table says, and when Rebill has to be asked it asks after the answer went out (`ctx.waitUntil`), which the runtime stops 30 seconds after the response. The answer then carries `refreshing: true` and the page reads again by itself, seven times, five seconds apart. That is 35 seconds: more than the 30 the worker may go on asking, and less than the minute after which it asks again about a checkout and says `refreshing` again. Keep the page's `REFRESH_LOOKS` and `LOOK_MS` and the worker's `RECOVER_MS` inside those two bounds. A page deployed before the worker ignores a missing `refreshing`, so the order of those two deploys does not matter for it.

Migration `0017` adds a unique index: one checkout that waits to be paid per person. The worker runs without it, but then two requests of one person that start a checkout at the same moment each make a payment link, and a person who pays both is charged twice. It is applied to the production database since 2026-12-31. A new database needs it before `BILLING_MODE` is set.

The limit of `POST /api/economy/me/subscription/cancel` is the one limit of this worker that does not refuse when its counter (the `ECONOMY_DECIDE_BUDGET` Durable Object) cannot be reached: a person who cannot cancel keeps being charged. The worker then counts in its own memory, which is a weaker limit, one count for each isolate. Every other limit still refuses.

Charging is off in `wrangler.toml`, and a deploy must leave it off until the decision to charge is made: the deploy output must show no `BILLING_MODE`. Turning it on takes migration `0016`, `BILLING_MODE`, `REBILL_PLAN_ID`, and two secrets loaded with `wrangler secret put` by whoever holds them: `REBILL_API_KEY` and `REBILL_WEBHOOK_SECRET`. The webhook is created in Rebill's Developer Center for `https://ciutatis.com/api/economy/billing/rebill` with the events `payment.created`, `payment.updated`, `subscription.created` and `subscription.updated`; its signing secret is shown once. `BILLING_MODE = "test"` with the keys of Rebill's test organization makes a test card buy access on that worker, so it never goes to production.

Two calls the worker makes were seen only in Rebill's test mode, and there they differ from Rebill's documentation: the search of subscriptions, and closing an unpaid checkout's link (`PATCH` with `archive`, after which the link is no longer found). Right after turning charging on, start one checkout and cancel it without paying: the cancel must answer 200 and the link's page must say it was not found. A 503 there means live mode does not behave as test mode did, and nobody can cancel an unpaid checkout until the worker is changed. That one cancel makes both calls.

Before `BILLING_MODE = "live"`, all of these must be true:

- Migrations `0015` to `0018` are applied to the production database: `wrangler d1 migrations list ciutatis-db --remote` must show none to apply. `0015`, `0016` and `0017` are, since 2026-12-31. `0018` goes in with the deploy of the change that brings it. Do not set `BILLING_MODE` to `"live"` while that command shows a migration to apply.
- No open row made in test mode is left in the production database: `SELECT COUNT(*) FROM account_subscriptions WHERE test = 1 AND status <> 'cancelled'` must give 0. A live worker does not see such a row, so its cancel route cannot close it, and the row keeps the person from being deleted. If there is one, cancel it at Rebill with the test keys first, then set the row to `cancelled`. Production has never run in test mode, so there is none today.
- Nothing deletes a row of `user` while that person has a subscription that charges. The rows of `account_subscriptions` are deleted with the person, and Rebill then keeps charging a subscription that nothing here can find. Migration `0018` makes the database refuse it: a `DELETE` on `user` fails while the person has a row that is `pending`, `active`, `past_due` or `paused`, in test mode or not. This applies to code and to a deletion by hand. The way through is to cancel at Rebill first: `POST /api/economy/me/subscription/cancel` does that for the person who is signed in, and only then sets the rows to `cancelled`. Do not set a row to `cancelled` by hand to get past the refusal: cancel the subscription at Rebill, then the row. The only code that deletes an account is `POST /api/public/auth/delete-account`, and it asks this worker to cancel first (`POST /api/economy/me/leave`).
- The check of the two undocumented calls, above, was done in live mode and answered 200.
- The model routes are turned on in the same change, by the owner's decision: with charging on and the models off, the account page sells something that does not work.

### `ciutatis-web`

```sh
pnpm --filter @ciutatis/landing exec opennextjs-cloudflare build
pnpm --filter @ciutatis/landing exec wrangler deploy --env=""
```

`pnpm --filter @ciutatis/landing deploy` builds and deploys, but it does not pass `--env=""`. Prefer the two commands above so Wrangler uses the top-level bindings, including the `ECONOMY` service binding.

Give the deployment a message that starts with `Landing from main <commit>`, for example `--message "Landing from main ee9f9f4b5c (PR 108)"`. The economy refresh reads that commit to decide whether it may deploy the page (see "What `page` deploys").

### `ciutatis-dispatcher`

```sh
cd workers/dispatcher
pnpm exec wrangler deploy
```

Deploy the dispatcher after `ciutatis-web` when both changed. The dispatcher binds `LANDING` to `ciutatis-web`.

### `ciutatis-status`

```sh
cd workers/status
pnpm exec wrangler deploy
```

## Data refresh workflows

These workflows open a pull request. They do not deploy.

### Civic data

Workflow: `.github/workflows/civic-data-refresh.yml`

- Schedule: Mondays at 12:00 UTC
- Manual run: GitHub Actions → Civic data refresh → Run workflow
- Local equivalent:

```sh
node --test apps/landing/scripts/civic-data/pba-municipios.test.mjs apps/landing/scripts/civic-data/compare.test.mjs
node apps/landing/scripts/civic-data/pba-municipios.mjs
```

The job tests the scripts, rebuilds `apps/landing/public/data/municipios/`, and opens or updates `civic-data/refresh` when the numbers changed. Review and merge that pull request, then deploy `ciutatis-web`.

### Economy snapshot

Workflow: `.github/workflows/economy-data-refresh.yml`

- Schedule: weekdays at 12:00 UTC. GitHub starts it hours later on most days.
- Manual run: GitHub Actions → Economy data refresh → Run workflow
- The run sets `ECONOMY_DECIDE_ENABLED=false`
- Local equivalent:

```sh
pnpm --filter @ciutatis/economy snapshot-check
pnpm --filter @ciutatis/economy typecheck
pnpm --filter @ciutatis/economy test
pnpm --filter @ciutatis/economy refresh
```

The snapshot has two copies:

- The copy in the bucket `ciutatis-economy-raw`, at `snapshots/panel.json`. `ciutatis-economy` reads it on each request. The live page gets it from `GET /api/economy/panel`. The shared links and the model routes read it too.
- The copy in the repo. The page bundles it and uses it only when that route does not answer. A preview URL of the page shows this copy, because the route is not there.

A merge of a new file does not change the data on ciutatis.com: the file must also go to the bucket.

#### What a run does

A run on `main` can do the whole refresh with no person in between. Its jobs:

1. `refresh` rebuilds the file and checks it. It has no secret.
2. `land` pushes `economy-data/refresh`, opens the pull request and starts the three required checks on that branch. When they pass, it merges the commit it pushed.
3. `publish` writes the file on `main` to the bucket, then reads `GET /api/economy/panel` until the site serves those bytes.
4. `page` builds `apps/landing` from `main` and deploys `ciutatis-web`.

Two repository variables turn the writes on. Each is off unless its value is `true`:

| Variable | On | Off |
| --- | --- | --- |
| `ECONOMY_REFRESH_MERGE` | `land` merges the pull request. | `land` stops after the checks. A person compares the numbers and merges. |
| `ECONOMY_PAGE_ACTIVATE` | `page` makes the new version live. | `page` uploads the version and prints its preview URL. |

When the content of the series did not change, `land` does not run.

Each run on `main` also compares the file that `main` has with the copy that the site serves, before the refresh. When they differ and the run merges no newer file, `publish` writes the file of `main`. `page` runs in each run and compares the live page with `main`. So a file that a person merged reaches the bucket and the page on the next run, and a deploy that failed is tried again. Start a run by hand when you do not want to wait.

A run on another branch is a rehearsal. It rebuilds the file, plans the publish and builds the page, and it writes nothing.

A red run means that one step stopped. Its message says which one and what to do. No later job runs, so the site keeps what it had before that step.

#### The checks that stand in for a person

`refresh` stops, and the earlier file stays, when the new file does one of these things to a series (`refreshRegressions` in `packages/economy/src/snapshot-integrity.ts`):

- The series is gone.
- The series ends on an earlier day.
- The series loses more than a tenth of its observations.

`refresh` applies the same rules between the copy that the site serves and the file that will be on `main`, before `publish` gets its go-ahead.

These rules are weaker than a comparison by a person. They do not look at the values: a revised value passes, and so does a wrong one that the source published. The three required checks add nothing here: `ci / verify` and `ci / e2e` only print a line for a Ciutatis path, and `ci / policy` reads the Node version. So keep `ECONOMY_REFRESH_MERGE` off until a person has compared the numbers of several data pull requests. `snapshot-check` and the package tests run before and after the refresh, as before.

When a run stops on these rules, compare the two files. To accept the new file, run the workflow by hand with `accept_regressions` set.

`land` merges only the commit that it pushed, and only when the pull request changes `packages/economy/snapshots/panel.json` and no other file.

#### The three checks of the data pull request

The main ruleset requires `ci / policy`, `ci / verify` and `ci / e2e`. GitHub creates the `pull_request` runs for a pull request that a workflow token opens, but those runs stop before their first job, so no check is reported (seen on #106).

A dispatch by the same token does run. `land` starts this workflow again with `mode` set to `checks` on `economy-data/refresh`. In that mode the job `ci` calls `pr-ciutatis.yml`, which reports the three names on the commit. The mode refuses another branch, and it refuses a branch that changes more than the snapshot.

If the checks do not pass in 15 minutes, the run stops. Close the pull request and reopen it to start the checks in the usual way, compare the numbers, merge it, and do the steps under "By hand" below.

No run has merged with these checks yet. The first data pull request shows whether the ruleset accepts them: GitHub must show the three checks as passed on that pull request. Turn `ECONOMY_REFRESH_MERGE` on after that.

#### Secrets

`publish` and `page` use the GitHub environment `economy-production`. It holds these secrets:

| Secret | What it is |
| --- | --- |
| `ECONOMY_R2_ACCESS_KEY_ID`, `ECONOMY_R2_SECRET_ACCESS_KEY` | The keys of an R2 API token with "Object Read & Write", applied to the bucket `ciutatis-economy-raw` only. Such a token works on the S3 API only. |
| `ECONOMY_PAGE_DEPLOY_TOKEN` | An account API token with the Editor role on the Worker `ciutatis-web` only. |

The environment must allow the branch `main` and no other branch (Settings → Environments → Deployment branches and tags → Selected branches). This rule is what keeps the secrets on `main`: a manual run on another branch uses that branch's copy of the workflow file. GitHub makes an environment that a run names and that does not exist, with no branch rule. So make the environment, with the rule, before the first run on `main`, and before you add a secret.

The R2 keys can read every object in that bucket, which includes `snapshots/panel-private.json`.

Without the R2 keys, `publish` writes nothing and `page` does not run. The run is green with a warning when it merged nothing. The run is red when it merged the data pull request itself, because `main` then has a file that the site does not serve. Without the page token, `page` ends with a warning. Do the steps under "By hand" in these cases.

The first run with the secrets is also their test: no run has written to the bucket with such keys or deployed with such a token yet. Keep the two variables off for that run.

#### What `page` deploys

A deploy of `ciutatis-web` puts everything on `main` on the site, not the snapshot only. So `page` deploys only when both of these are true:

- The message of the live deployment starts with `Landing from main <commit>`.
- `main` differs from that commit only in files that no page build reads: the snapshot, docs, workflows and tests (`.github/scripts/economy-page-deploy-scope.mjs`).

In any other case `page` ends with a warning and changes nothing. Deploy the page by hand, with a message in that form, and the next run deploys again.

A Markdown file passes only at the root of the repo, in a directory of docs, or with the name `README.md`, `AGENTS.md` or `CHANGELOG.md`. Another `.md` file can be content that the page imports.

`page` installs from the lockfile only, so the build uses the versions that `main` names. It fails when `main` has a dependency change without its lockfile. It uploads the version and reads three pages of its preview URL before it makes the version live. No person looks at the page in between. After that it takes the readings of this document again and runs `scripts/smoke-prod.mjs`. On a worse reading it puts the earlier version back, takes the readings once more, and fails. Its error says whether the earlier version is live again. "Page NOT rolled back" means that the new version can still be live: put the earlier one back by hand at once.

While `ECONOMY_PAGE_ACTIVATE` is off and `main` is ahead of the live page, each run uploads one more version and makes none live.

#### The private copy

`publish` writes `snapshots/panel.json` and `snapshots/<vintage>/panel.json`. It does not write `snapshots/panel-private.json`, because that file must not reach a runner. The private copy stays on the vintage of the last publish by hand. No worker serves it while `ECONOMY_PRIVATE_SERIES` is `"false"`. Publish by hand before you set that variable to `"true"`.

#### To hold the site on an earlier file

The next run writes the file on `main` to the bucket again, and a refresh reads the same sources again. So first stop the schedule, then publish the earlier file by hand:

```sh
gh workflow disable economy-data-refresh.yml --repo sinequix/ciutatis
```

Enable the workflow again when the source is right.

#### By hand

Use these steps when a run stopped, when the secrets are not set, when you do not want to wait for the next run, or for the private copy. Work from a tree equal to `origin/main`. Do not deploy `ciutatis-economy`: the worker does not bundle the snapshot.

1. Deploy `ciutatis-web`, so the bundled copy is the new one.
2. Publish the file to the bucket. The script writes through a local `ciutatis-economy`, whose `RAW` binding is the real bucket.

```sh
# Terminal 1, in workers/economy. Use a long random value, for this run only.
pnpm exec wrangler dev --port 8791 --var ECONOMY_INGEST_ENABLED:true --var ECONOMY_INGEST_TOKEN:<value>

# Terminal 2, in packages/economy. <vintage> is the `vintage` of snapshots/panel.json.
ECONOMY_INGEST_TOKEN=<value> pnpm exec tsx src/backfill-cli.ts --packed --only none \
  --merge-into snapshots/panel.json --vintage <vintage> \
  --from-raw --raw-store http://127.0.0.1:8791 --publish \
  --out ../../workfiles/panel-published.json
```

- `--only none` reads no source. `--merge-into` takes the data from the file in the repo.
- Keep `--from-raw`. Without it the run also writes the list of downloads of that vintage, with no download in this run.
- Keep `--out` away from `snapshots/`. Delete that file afterwards.
- Do not pass `--restricted` to the script or `--remote` to `wrangler dev`. Do not put the two ingest values in `wrangler.toml` or on the deployed worker.
- The run writes `snapshots/panel.json` and `snapshots/<vintage>/panel.json`. It also writes `snapshots/panel-private.json` again, with the private series that file had. The last line of the run gives their number, which must be the number that file had before (5 on 2027-01-01).
- The token on the command line shows in the process list of that machine while the worker runs. `workers/economy/.dev.vars`, which git ignores, can hold the two values instead (see `.dev.vars.example`).
- Stop the local worker when the run ends.

Then confirm the result on the live site, not on a preview:

```sh
curl -s https://ciutatis.com/api/economy/panel | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s);console.log(p.vintage,p.generatedAt,p.series.length)})'
```

The vintage must be the one you merged. ciutatis.com/economy must show that day after "Data as of". A browser can keep the old answer for five minutes.

To go back, publish the earlier file in the same way. Do not change `snapshots/panel.json` for this. Write the earlier file to `workfiles/`, give that path to `--merge-into`, and give its own vintage to `--vintage`:

```sh
git show <earlier sha>:packages/economy/snapshots/panel.json > ../../workfiles/panel-earlier.json
```

The script refuses a `--vintage` that is not the vintage of the file.

## Post-deploy smoke tests

After the workers are live:

```sh
pnpm run smoke:prod
```

That runs `node scripts/smoke-prod.mjs`. It checks:

- `https://ciutatis.com/`, `/en`, `/economy`, `/es/economia`, `/ar`
- `https://ciutatis.com/api/health`
- `https://ciutatis.com/api/economy/health`
- `https://ciutatis.com/api/public/openapi.json`
- `https://status.ciutatis.com/api/status`
- a missing public route
- security headers on `/`

Useful variants:

```sh
pnpm run test:smoke-prod
pnpm run smoke:prod -- --strict-404
```

`pnpm run test:smoke-prod` runs the smoke unit tests. `--strict-404` fails when a missing route does not return 404.

`.github/workflows/post-deploy-smoke.yml` runs the same production probe every six hours and on manual dispatch.

If smoke fails, do not raise Workers AI flags to "make the panel answer". Read the failing route, the worker that owns it, and `https://status.ciutatis.com/api/status`.

## Rollback

Wrangler keeps previous Worker versions. Roll back the worker that failed, then run `pnpm run smoke:prod` again.

D1 rollback is a separate data operation. See `doc/ROLLBACK-PLAN.md` for export and restore commands. Do not drop production tables as a first response to a Worker error.
