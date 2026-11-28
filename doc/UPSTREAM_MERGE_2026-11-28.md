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

## Commits

| SHA | Role |
| --- | --- |
| `ea39cd1fd` | Merge commit (`3cc40efa0` + `629281b1e`) |
| `6440eca9c` | Restore embedded-postgres vendor patch |
| `7c4efd10c` | Regenerated lockfile after `pnpm install` |
| `490af190a` | Restore civic shared types the merge dropped |
| `ee9d230ab` | Database package typecheck repairs |
| `5012e7b40` | Dispatcher `module` target for import attributes |
| `2c0682eca` | Repair smashed CLI files and restore imported modules |

`main` stays at `3cc40efa0`. This branch has no upstream and was not pushed.

## Conflict categories

Counts are reconstructed from the merge base `e4e12bfb` (deleted on the fork vs added or modified upstream). The live unmerged index was not kept after the merge commit. Both-modified files include clean auto-merges, so that number is larger than the hunk conflicts git stopped on.

| Category | Count | Resolution |
| --- | --- | --- |
| Upstream files added under deleted `ui/` | 2527 | Kept deleted. `git ls-files ui` is empty. |
| Modify/delete, including 185 under `ui/` | 358 | Kept the fork deletion. 173 are outside `ui/` (routines, feedback, telemetry, board-auth, company-skills, inbox-dismissals, and their tests/docs). |
| Both sides modified | 300 | Hunk resolution. `server` 134, `packages` 77, `cli` 28, `docs` 22, `doc` 14, `.github` 6, `scripts` 4, plus root files. |
| Modified on the fork, deleted upstream | 4 | Kept the fork side. |

## Typecheck baseline

HEAD `2c0682eca`. 42 workspace projects with a `typecheck` script: **38 pass, 4 fail**.

Commands:

- `pnpm -r typecheck` exited **1** (`ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` on `@paperclipai/adapter-cursor-local` before `skills.ts` was restored).
- `PAPERCLIP_TYPECHECK_LOW_MEMORY=1 pnpm -r --no-bail --workspace-concurrency=2 typecheck` exited **1** (5 fails / 37 passes at that tree).
- After `2c0682eca`, `pnpm --filter @paperclipai/server --filter @paperclipai/adapter-pi-local --filter @paperclipai/adapter-cursor-local --filter @paperclipai/adapter-opencode-local --no-bail typecheck` exited **1**. Adapters passed. Server reported **3804** errors.
- `pnpm --filter paperclipai --filter @ciutatis/workers-api --no-bail typecheck` exited **1**. CLI **52** errors, workers API **3** errors.

| Package | Errors | Representative signatures |
| --- | --- | --- |
| `@paperclipai/server` | 3804 | `TS2769` no overload (1508), `TS2339` missing `CompanySkillService` members (`getById`, `readFile`, `createLocalSkill`) in skill tests and `skill-installation-maintenance.ts`, `TS2305` missing exports (`routineRevisions`, telemetry helpers). Hottest files: `skill-sources.test.ts` (135), `managed-skill-content.test.ts` (130), `skill-installation-maintenance.ts` (105). |
| `@ciutatis/landing` | 1689 | `TS2307` (570), `TS2339` (513) missing `pipelines` / `companySkills` / `cases` on the admin API client. Hottest: `SkillStudio.tsx` (100), `AgentDetail.tsx` (96), `Pipelines.tsx` (93). |
| `paperclipai` (cli) | 52 | `TS2305` `apiPath` (and related helpers) not exported from `commands/client/common.ts` across the client commands. `common.ts` also redeclares `apiKey` and calls missing `resolveApiBase`. `board-auth.ts` cannot find `./command-label.js`. `secrets-check.ts` has a duplicate object key (`TS1117`). |
| `@ciutatis/workers-api` | 3 | `TS2345` in shared adapter-utils: `URL` not assignable to `string \| URL` (`local-process-sandbox.ts`, `workspace-snapshot-thread.ts`) and `TextDecoder` options (`workspace-manifest.ts`). Import-attribute errors cleared once `module` is `esnext`. |

`pnpm test:run` and `pnpm build` were not run.

### Playbook deviation in `2c0682eca`

That commit restores full upstream files the merge had deleted because committed code imports them: `cli/src/client/board-auth.ts`, `cli/src/commands/client/auth.ts`, `server/src/services/feedback-redaction.ts`, `server/src/services/feedback-share-client.ts`, `server/src/routes/auth.ts`, `server/src/worktree-config.ts`. The 2026-07-11 rule was to keep those deletions and stub only what compile requires. They should be reviewed before promotion.

## Follow-ups before promoting to `main`

- [ ] Stub or drop the board-auth and feedback files restored in `2c0682eca`
- [ ] `pnpm test:run` and `pnpm build`
- [ ] Smoke `pnpm dev` on port 3100
