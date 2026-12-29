# workers/api

Cloudflare Workers API for Ciutatis.

## Local Development

Copy the example env file and fill in real values:

```sh
cp .env.example .dev.vars
# edit .dev.vars with your local credentials
```

Then run:

```sh
wrangler dev
```

`.dev.vars` is loaded automatically by `wrangler dev` and is gitignored — never commit it.

## Configuration

Plain-text variables are defined in `wrangler.toml` under `[vars]` and are safe to commit.

| Variable | Values | Purpose |
|---|---|---|
| `DEPLOYMENT_MODE` | `local_trusted` / `authenticated` | Auth mode. Use `local_trusted` for local dev; `authenticated` requires Better Auth. |
| `AUTH_DISABLE_SIGNUP` | `true` / `false` | Disables new user registration in authenticated mode. |

## Secrets

Secrets are encrypted by Cloudflare and must **never** be stored in `wrangler.toml` or committed to git.
Set them with `wrangler secret put`:

### BETTER_AUTH_SECRET

Required when `DEPLOYMENT_MODE=authenticated`. Signs and verifies auth sessions.

Generate a secure value:

```sh
openssl rand -hex 32
```

Set in Cloudflare:

```sh
wrangler secret put BETTER_AUTH_SECRET
# paste the generated value when prompted
```

### R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY

Credentials for the R2 bucket used for asset storage.

```sh
wrangler secret put R2_ACCESS_KEY_ID
wrangler secret put R2_SECRET_ACCESS_KEY
```

### TURNSTILE_SECRET_KEY

Secret key of the Turnstile widget in the public sign-up form. See below.

## Public OpenAPI

`GET /api/public/openapi.json` returns the OpenAPI 3.1 document of the public portal and economy APIs.
The response is `Cache-Control: public, max-age=300` and `Access-Control-Allow-Origin: *`.

```sh
curl -sS https://ciutatis.com/api/public/openapi.json
```

## Public accounts

`/api/public/auth/*` serves the citizen accounts of ciutatis.com. Both workers in this folder answer it:
`wrangler.toml` on `ciutatis.com` and `wrangler.public.toml` on `www.ciutatis.com`, so configure the two the same way.

- **Sessions.** A citizen session lasts 30 days and renews when a page asks `/session`, at most once a day. Anyone with an
  instance role or a membership keeps 24 hours, even if they became an operator with a longer session open.
- **Email.** Off by default. To turn it on: put the account on Workers Paid (the free plan only delivers to verified
  addresses of the account), onboard `ciutatis.com` to Email Sending, and uncomment `[[send_email]]`. With it off, accounts
  work, nobody can verify an email or recover a password, and the page says so.
- **Turnstile.** The worker requires a token when `TURNSTILE_SECRET_KEY` is set. The page draws the widget only when
  `TURNSTILE_SITE_KEY` is set as well. When the secret is empty, sign-up goes on without the check and still keeps the
  rate limit. While it is off on the public site, every sign-up logs `[public-auth] Turnstile is off`. Allow
  `ciutatis.com` and `www.ciutatis.com` in the widget.
- **Attempt limits** count by IP in `CIUTATIS_SESSIONS`. If KV is missing or throws, the same counter falls back to a
  short-lived row of the `verification` table. A 429 carries `Retry-After` in seconds. The operators' sign-in
  (`/api/auth/sign-in/email`) shares the sign-in limits: failures on either route count for the same account.
  Public request creates (`POST /api/public/requests`), follow-ups (`POST /api/public/requests/:publicId/comments`)
  and Collaborate uploads (`POST /api/public/collaborate`) use the same helper.
- **Single-use links** are rows of the `verification` table that expire.
- **Operators** cannot recover a password here: the request gets the same answer as any other and no email goes out.

### One account per email

The unique index on `user.email` comes with migration `0012_user_email_unique.sql`. It fails, and changes nothing, if an
email is already repeated. Before applying it, look for repeated emails. This only reads:

```sh
wrangler d1 execute ciutatis-db --remote --command 'SELECT lower(trim(email)) AS email, count(*) AS accounts, group_concat(id) AS ids FROM "user" GROUP BY lower(trim(email)) HAVING count(*) > 1'
```

No rows means it is safe to apply. The worker runs with or without the index, so either can be deployed first. Until the
index is there, two sign-ups at the same time can still create two accounts.

Tests run the routes on SQLite in memory with the real migrations. From the repository root:

```sh
pnpm exec vitest run --root workers/api
```

## Deployment

```sh
# ciutatis-admin-api: use the top-level config, not --env production
pnpm exec wrangler deploy --env=""

# ciutatis-api
pnpm exec wrangler deploy --config wrangler.public.toml
```

See [docs/DEPLOY.md](../../docs/DEPLOY.md) for the full worker deploy order, data-refresh workflows, and `pnpm run smoke:prod`.
