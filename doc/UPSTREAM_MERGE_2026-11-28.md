# Ciutatis Upstream Merge

**Date:** 2026-11-28
**Branch:** `merge/upstream-2026-11-28`
**Upstream:** `paperclipai/paperclip` `master` (`629281b1e`)
**Base:** `3cc40efa0` (integration checkpoint)

## Summary

Conservative merge of upstream Paperclip into Ciutatis, using the 2026-07-11 playbook.

### Preserved

- Civic schema: institutions shim for `companies`, requests, public portal, governments, tenants, usage metering
- Cloudflare / D1 / Workers AI and the landing admin shell
- Better Auth customizations
- Default branch `main`, GitHub-hosted runners, no commitperclip
- Legacy `ui/` stays deleted

### Intentionally excluded

- Feedback / telemetry
- Routines product (stub route and stub table only)
- Board-auth CLI surfaces and board API keys
- Company-skills product and inbox-dismissals (compat stubs only)

### Follow-ups before promoting to `main`

- [ ] `pnpm install` and regenerate the lockfile
- [ ] `pnpm -r typecheck`, `pnpm test:run`, and `pnpm build`
- [ ] Confirm excluded features are not mounted as product surfaces
- [ ] Smoke `pnpm dev` on port 3100
