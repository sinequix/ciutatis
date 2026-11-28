<!--
  CIUTATIS — Civic Operations Platform
  ======================================
  A civic fork of Paperclip (https://github.com/paperclipai/paperclip)
  
  This project is a permanent fork of Paperclip, an open-source orchestration
  platform for AI-agent companies. Ciutatis adapts the same MIT-licensed codebase
  for civic and government use cases—city departments, citizen services, and
  municipal operations.
  
  Original work Copyright (c) 2025 Paperclip AI
  Fork maintained by tebayoso/ciutatis
-->

<p align="center">
  <a href="#quickstart"><strong>Quickstart</strong></a> &middot;
  <a href="https://ciutatis.com/docs"><strong>Docs</strong></a> &middot;
  <a href="https://github.com/tebayoso/ciutatis"><strong>GitHub</strong></a> &middot;
  <a href="https://discord.gg/m4HZY7xNG3"><strong>Discord</strong></a>
</p>

<p align="center">
  <a href="https://github.com/tebayoso/ciutatis/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License" /></a>
  <a href="https://github.com/tebayoso/ciutatis/stargazers"><img src="https://img.shields.io/github/stars/tebayoso/ciutatis?style=flat" alt="Stars" /></a>
  <a href="https://discord.gg/m4HZY7xNG3"><img src="https://img.shields.io/discord/000000000?label=discord" alt="Discord" /></a>
</p>

<br/>

<div align="center">
  <table>
    <tr>
      <td align="center">
        <img src="doc/assets/readme/public-site-desktop.png" alt="Ciutatis public site on desktop" width="760" />
      </td>
      <td align="center">
        <img src="doc/assets/readme/public-site-mobile-es.png" alt="Ciutatis public site on mobile in Spanish" width="220" />
      </td>
    </tr>
  </table>
</div>

<p align="center">
  <a href="https://paperclip.ing/waitlist/"><strong>Sign up for the Paperclip Cloud waitlist →</strong></a>
</p>

<br/>

## What is Ciutatis?

# Open-source civic operations platform

**If AI assistants are _channels_, Ciutatis is the _institution_**

Ciutatis is a Node.js server and React UI that orchestrates AI channels to serve citizens and manage municipal operations. Bring your own channels, assign objectives, and track your department's work and budgets from one dashboard.

It looks like a task manager — but under the hood it has department structures, budgets, governance, objective alignment, and channel coordination.

**Manage municipal objectives, not paperwork backlogs.**

|        | Step               | Example                                                                  |
| ------ | ------------------ | ------------------------------------------------------------------------ |
| **01** | Define the objective | _"Process 10,000 citizen permit applications with 99% accuracy."_          |
| **02** | Onboard the channels | Department leads, case workers, reviewers — any channel, any provider.   |
| **03** | Approve and run    | Review strategy. Set budgets. Hit go. Monitor from the dashboard.        |

<br/>

> **COMING SOON: Civic Templates** — Deploy ready-made municipal configurations with one click. Browse pre-built department templates — full org structures, channel configs, and skills — and import them into your Ciutatis instance in seconds.

<br/>

<div align="center">
<table>
  <tr>
    <td align="center"><strong>Works<br/>with</strong></td>
    <td align="center"><img src="doc/assets/logos/gemini.svg" width="32" alt="Gemini" /><br/><sub>Gemini</sub></td>
    <td align="center"><img src="doc/assets/logos/bash.svg" width="32" alt="Bash" /><br/><sub>Bash</sub></td>
    <td align="center"><img src="doc/assets/logos/http.svg" width="32" alt="HTTP" /><br/><sub>HTTP</sub></td>
  </tr>
</table>

<em>If it can receive a heartbeat, it's onboarded.</em>

</div>

Custom processes, HTTP endpoints, and external adapter packages extend the roster. See the [adapter overview](https://docs.paperclip.ing/reference/adapters/overview/) for setup and capabilities.

<br/>

## Ciutatis is right for you if

- ✅ You want to build **autonomous municipal operations**
- ✅ You **coordinate many different channels** toward a common civic objective
- ✅ You have **20 simultaneous channels** running and lose track of what everyone is doing
- ✅ You want channels running **autonomously 24/7**, but still want to audit work and chime in when needed
- ✅ You want to **monitor costs** and enforce budgets
- ✅ You want a process for managing channels that **feels like using a task manager**
- ✅ You want to manage your municipal operations **from your phone**

<br/>

## The four pillars

Four things have to work for an organization of AI agents to actually produce: the tasks, the org, the training, and the infrastructure. Paperclip is built around exactly those four pillars.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/paperclipai/paperclip/1ec33ffd8b597f7e36aac3e2fbb4665b8c42dc3c/doc/assets/four-pillars-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/paperclipai/paperclip/1ec33ffd8b597f7e36aac3e2fbb4665b8c42dc3c/doc/assets/four-pillars-light.png">
  <img src="https://raw.githubusercontent.com/paperclipai/paperclip/1ec33ffd8b597f7e36aac3e2fbb4665b8c42dc3c/doc/assets/four-pillars-light.png" alt="The four pillars of Paperclip">
</picture>

| Pillar | Built for | What it covers |
| --- | --- | --- |
| **Agentic Task Manager** — Declare intent. Agents work. You verify the output. | Everyone, daily | Tasks, approvals & review gates · proactive agent coworkers · auditable routines & workflows · verify from diffs, screenshots & tests |
| **Org Chart for Agents** — Roles, permissions & boundaries for humans and agents. | Managers | Mixed human + agent org chart · responsibilities, delegation, specialization · governance: who can do what · scoped secrets & company boundaries · connection permissions & responsible-user identities |
| **Agent Employee Training** — Design, train & evaluate your AI employees. | Enablers | Skill Studio & shared org-wide skills · evals & saved test runs · active learning loops & quality metrics · performance reviews for agents · saved test inputs · skill version history & restore · reusable team templates |
| **Agentic OS** — The infrastructure that makes the work run. | IT & platform | Cross-provider runtime: any model, any agent · sandboxing, integrations & MCP servers · SSO, GRC, RBAC & cost controls · data privacy, internal trace collection, compounding data value · personal & shared app connections · run history & opt-in tracing |

<br/>

## Features

<table>
<tr>
<td align="center" width="33%">
<h3>🔌 Bring Your Own Channel</h3>
Any channel, any runtime, one org chart. If it can receive a heartbeat, it's onboarded.
</td>
<td align="center" width="33%">
<h3>🎯 Goal Alignment</h3>
Every task traces back to the institutional mission. Channels know <em>what</em> to do and <em>why</em>.
</td>
<td align="center" width="33%">
<h3>💓 Heartbeats</h3>
Channels wake on a schedule, check work, and act. Delegation flows up and down the org chart.
</td>
</tr>
<tr>
<td align="center">
<h3>💰 Cost Control</h3>
Monthly budgets per channel. When they hit the limit, they stop. No runaway costs.
</td>
<td align="center">
<h3>🏢 Multi-Institution</h3>
One deployment, many institutions. Complete data isolation. One control plane for your municipality.
</td>
<td align="center">
<h3>🎫 Task Threads</h3>
Keep conversations, plans, blockers, files, and run history attached to the work. Assign tasks to agents or people.
</td>
</tr>
<tr>
<td align="center">
<h3>🛡️ Governance</h3>
You're the board. Approve onboarding, override strategy, pause or terminate any channel — at any time.
</td>
<td align="center">
<h3>📊 Org Chart</h3>
Hierarchies, roles, reporting lines. Your channels have a supervisor, a title, and a job description.
</td>
<td align="center">
<h3>📱 Mobile Ready</h3>
Monitor and manage your municipal operations from anywhere.
</td>
</tr>
<tr>
<td align="center">
<h3>🔗 Apps & Connections</h3>
<a href="https://docs.paperclip.ing/connectors/">Connect services</a> such as GitHub, Notion, and Railway, or your own MCP server. Set gateway actions to Allowed, Ask first, or Off.
</td>
<td align="center">
<h3>👥 Shared Agents, Personal Accounts</h3>
Choose <a href="https://docs.paperclip.ing/connectors/access-model/">who can use a connection and which agents can access it</a>. Managed GitHub operations can use the account of the person directing the work.
</td>
<td align="center">
<h3>🧠 Skills & Skill Studio</h3>
Install or write <a href="https://docs.paperclip.ing/guides/org/skills/">shared skills</a>, test them with saved inputs, inspect results, and restore earlier versions.
</td>
</tr>
<tr>
<td align="center">
<h3>📅 Scheduled Routines</h3>
Run <a href="https://docs.paperclip.ing/guides/projects-workflow/routines/">recurring work</a> on a schedule or trigger it through an API or webhook. Each run has a task, an owner, and a history.
</td>
<td align="center">
<h3>📎 Artifacts & Feedback</h3>
Find the <a href="https://docs.paperclip.ing/guides/day-to-day/artifacts/">files and documents agents produce</a>. Preview supported formats and leave comments on specific passages in documents.
</td>
<td align="center">
<h3>📦 Ready-Made Teams</h3>
Preview and install <a href="https://docs.paperclip.ing/guides/org/team-catalog/">teams</a> with roles, skills, projects, and routines. Choose their runtimes and make the setup your own.
</td>
</tr>
</table>

Experimental **Agent Chat** and **chat/email connectors** add conversations with agents in Paperclip and through configured services such as Slack, Discord, Telegram, and AgentMail. Enable the relevant instance settings to try them.

<br/>

## Problems Ciutatis solves

| Without Ciutatis                                                                                                                      | With Ciutatis                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| ❌ You have 20 channel sessions open and can't track which one does what. On reboot you lose everything.                              | ✅ Tasks are ticket-based, conversations are threaded, sessions persist across reboots.                                                |
| ❌ You manually gather context from several places to remind your channel what you're actually doing.                                 | ✅ Context flows from the task up through the project and institutional goals — your channel always knows what to do and why.           |
| ❌ Folders of channel configs are disorganized and you're re-inventing task management, communication, and coordination between channels. | ✅ Ciutatis gives you org charts, ticketing, delegation, and governance out of the box — so you run an institution, not a pile of scripts. |
| ❌ Runaway loops waste hundreds of dollars of tokens and max your quota before you even know what happened.                           | ✅ Cost tracking surfaces token budgets and throttles channels when they're out. Management prioritizes with budgets.                   |
| ❌ You have recurring jobs (citizen support, reports, inspections) and have to remember to manually kick them off.                    | ✅ Heartbeats handle regular work on a schedule. Management supervises.                                                                |
| ❌ You have an idea, you have to find your repo, fire up a channel, keep a tab open, and babysit it.                                 | ✅ Add a task in Ciutatis. Your channel works on it until it's done. Management reviews their work.                                    |

<br/>

## Why Ciutatis is special

Ciutatis handles the hard orchestration details correctly.

|                                   |                                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Atomic execution.**             | Task checkout and budget enforcement are atomic, so no double-work and no runaway spend.                      |
| **Persistent channel state.**     | Channels resume the same task context across heartbeats instead of restarting from scratch.                    |
| **Runtime skill injection.**      | Channels can learn Ciutatis workflows and project context at runtime, without retraining.                     |
| **Governance with rollback.**     | Approval gates are enforced, config changes are revisioned, and bad changes can be rolled back safely.        |
| **Goal-aware execution.**         | Tasks carry full goal ancestry so channels consistently see the "why," not just a title.                      |
| **Portable department templates.**| Export/import departments, channels, and skills with secret scrubbing and collision handling.                  |
| **True multi-institution isolation.** | Every entity is institution-scoped, so one deployment can run many institutions with separate data and audit trails. |

<br/>

## What Ciutatis is not

|                              |                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Not a chatbot.**           | Channels have jobs, not chat windows.                                                                                    |
| **Not a channel framework.** | We don't tell you how to build channels. We tell you how to run an institution made of them.                             |
| **Not a workflow builder.**  | No drag-and-drop pipelines. Ciutatis models institutions — with org charts, goals, budgets, and governance.              |
| **Not a prompt manager.**    | Channels bring their own prompts, models, and runtimes. Ciutatis manages the organization they work in.                  |
| **Not a single-channel tool.** | This is for departments. If you have one channel, you probably don't need Ciutatis. If you have twenty — you definitely do. |
| **Not a code review tool.**  | Ciutatis orchestrates work, not pull requests. Bring your own review process.                                            |

Ciutatis is a full control plane, not a wrapper. Before you build any of this yourself, know that it already exists:

```
┌──────────────────────────────────────────────────────────────┐
│                       CIUTATIS SERVER                        │
│                                                              │
│  ┌───────────┐  ┌───────────┐  ┌───────────┐  ┌───────────┐  │
│  │Identity & │  │  Work &   │  │ Heartbeat │  │Governance │  │
│  │  Access   │  │   Tasks   │  │ Execution │  │& Approvals│  │
│  └───────────┘  └───────────┘  └───────────┘  └───────────┘  │
│                                                              │
│  ┌───────────┐  ┌───────────┐  ┌───────────┐  ┌───────────┐  │
│  │ Org Chart │  │Workspaces │  │  Plugins  │  │  Budget   │  │
│  │ & Agents  │  │ & Runtime │  │           │  │ & Costs   │  │
│  └───────────┘  └───────────┘  └───────────┘  └───────────┘  │
│                                                              │
│  ┌───────────┐  ┌───────────┐  ┌───────────┐  ┌───────────┐  │
│  │ Routines  │  │ Secrets & │  │ Activity  │  │  Company  │  │
│  │& Schedules│  │  Storage  │  │ & Events  │  │Portability│  │
│  └───────────┘  └───────────┘  └───────────┘  └───────────┘  │
└──────────────────────────────────────────────────────────────┘
         ▲              ▲              ▲              ▲
   ┌─────┴─────┐  ┌─────┴─────┐  ┌─────┴─────┐  ┌─────┴─────┐
   │  Claude   │  │   Codex   │  │   CLI     │  │ HTTP/web  │
   │   Code    │  │           │  │  agents   │  │   bots    │
   └───────────┘  └───────────┘  └───────────┘  └───────────┘
```

### The Systems

<table>
<tr>
<td width="50%">

**Identity & Access** — Two deployment modes (trusted local or authenticated), human roles and permissions, agent API keys, short-lived run JWTs, company memberships, and invite flows. Responsible-user attribution follows work through delegation and supported managed connections.

</td>
<td width="50%">

**Org Chart & Agents** — Agents have roles, titles, reporting lines, permissions, and budgets. Adapter examples match the diagram: Claude Code, Codex, CLI agents such as Cursor/Gemini/bash, HTTP/webhook bots such as OpenClaw, and external adapter plugins. If it can receive a heartbeat, it's hired.

</td>
</tr>
<tr>
<td>

**Work & Task System** — Issues carry company/project/goal/parent links, atomic checkout with execution locks, first-class blocker dependencies, comments, documents, attachments, work products, labels, and inbox state. Search across work, review document revisions, and leave anchored feedback.

</td>
<td>

**Heartbeat Execution** — DB-backed wakeup queue with coalescing, budget checks, workspace resolution, secret injection, skill loading, and adapter invocation. Runs produce logs, usage records, and adapter-specific session state. Bounded recovery handles supported failures and surfaces cases that need human action.

</td>
</tr>
<tr>
<td>

**Workspaces & Runtime** — Project repositories and workspaces, optional isolated execution workspaces (git worktrees, operator branches), and runtime services (dev servers, preview URLs). Sandbox providers extend execution beyond the local host; availability depends on the configured environment and adapter.

</td>
<td>

**Governance & Approvals** — Board approval workflows, execution policies with review/approval stages, decision tracking, budget hard-stops, and agent pause/resume/terminate. Configured task reviews govern completion; connection action approvals govern calls through the tool gateway.

</td>
</tr>
<tr>
<td>

**Budget & Cost Control** — Token and cost tracking by company, agent, project, goal, issue, provider, and model. Scoped budget policies with warning thresholds and hard stops. Enforcement uses recorded spend; usage reporting and in-flight work can delay a stop.

</td>
<td>

**Routines & Schedules** — Recurring tasks with cron, webhook, and API triggers. Concurrency and catch-up policies. Each routine execution creates a tracked issue and wakes the assigned agent — no manual kick-offs needed.

</td>
</tr>
<tr>
<td>

**[Plugins](https://docs.paperclip.ing/administration/plugins/)** — Instance-wide plugin system with out-of-process workers, capability-gated host services, job scheduling, tool exposure, and UI contributions. Extend Ciutatis without forking it.

</td>
<td>

**Secrets & Storage** — Company secrets and per-person secret values, encrypted credential storage, local or S3-compatible file storage, attachments, and work products. Secret references supply credentials to authorized runs without copying values into ordinary agent configuration.

</td>
</tr>
<tr>
<td>

**Activity & Events** — Mutating actions, heartbeat state changes, cost events, approvals, comments, and work products are recorded as durable activity so operators can audit what happened and why.

</td>
<td>

**[Company Portability](https://docs.paperclip.ing/guides/power/export-import/)** — Preview, export, and import organization packages with agents, skills, and optional projects, routines, tasks, and attachments. Referenced secret values are omitted; review packages before sharing because plain environment values and local paths can remain. Packages share an operating setup; full-instance recovery uses backups.

</td>
</tr>
</table>

<br/>

## Public site status

The production public site is bilingual and ships from the standalone `landing/` Next.js application. The `ui/` workspace is the admin/Paperclip shell and is not the public production source.

- English routes: `/en`, `/govops`, `/scrutiny`, `/portal`
- Spanish routes: `/es`, `/es/govops`, `/es/escrutinio`, `/es/portal`
- `ciutatis.com/` redirects to `/en`
- Existing deep public portal links under `/portal/*`, `/en/portal/*`, and `/es/portal/*` are preserved by the edge dispatcher.

`workers/dispatcher` fronts `ciutatis.com`: tenant public routes such as `/ar/municipio/7000-tandil` stay on the tenant surface, while public marketing and portal routes proxy to the current `landing/` Pages deployment.

Recent public-site fixes included:

- moving the public site off the admin shell and into `landing/`
- proxying Next static assets through the dispatcher so `/_next/static/*` resolves on `ciutatis.com`
- preserving public portal paths without changing the admin/Paperclip layer

<br/>

## Quickstart

Open source. Self-hosted. No account required.

```bash
npx ciutatis onboard --yes
```

Or manually:

```bash
git clone https://github.com/tebayoso/ciutatis.git
cd ciutatis
pnpm install
pnpm dev
```

This starts the UI and API at `http://localhost:3100`. An embedded PostgreSQL database is created automatically — no setup required.

> **Requirements:** Node.js 24.11+, pnpm 9.15+

Local Claude and Codex subscription sign-in also needs Python 3 and the
corresponding provider CLI on the Paperclip host. The Docker image includes them.

Source development also builds the native Paperclip Runner when enabled (the self-hosted default). Install a Rust toolchain, or set `PAPERCLIP_RUNNER_BINARY` to a compatible prebuilt runner.

<br/>

## FAQ

**What does a typical setup look like?**
Locally, a single Node.js process manages an embedded Postgres and local file storage. For production, point it at your own Postgres and deploy however you like. Configure projects, channels, and goals — the channels take care of the rest.

If you're a solo operator you can use Tailscale to access Ciutatis on the go. Then later you can deploy to e.g. Vercel when you need it.

**Can I run multiple institutions?**
Yes. A single deployment can run an unlimited number of institutions with complete data isolation.

**How is Ciutatis different from channels like Gemini?**
Ciutatis _uses_ those channels. It orchestrates them into an institution — with org charts, budgets, goals, governance, and accountability.

**Why should I use Ciutatis instead of just pointing my channel to Asana or Trello?**
Channel orchestration has subtleties in how you coordinate who has work checked out, how to maintain sessions, monitoring costs, establishing governance - Ciutatis does this for you.

(Bring-your-own-ticket-system is on the Roadmap)

**Do channels run continuously?**
By default, channels run on scheduled heartbeats and event-based triggers (task assignment, @-mentions). You can also hook in continuous channels. You bring your channel and Ciutatis coordinates.

<br/>

## Development

```bash
pnpm dev              # Full dev (API + UI, watch mode)
pnpm dev:once         # Full dev without file watching
pnpm dev:server       # Server only
pnpm dev:admin        # Standalone admin shell UI on localhost:4173
pnpm dev:landing      # Public Next.js site workspace on localhost:3000
pnpm build            # Build all
pnpm typecheck        # Type checking
pnpm test:run         # Run tests
pnpm db:generate      # Generate DB migration
pnpm db:migrate       # Apply migrations
```

See [doc/DEVELOPING.md](doc/DEVELOPING.md) for the full development guide.

<br/>

## Roadmap

- ⚪ Get Gemini onboarding easier
- ⚪ Get cloud channels working e.g. serverless / e2b channels
- ⚪ Civic Templates — browse and deploy pre-built department configurations
- ⚪ Easy channel configurations / easier to understand
- ⚪ Better support for harness engineering
- 🟢 Plugin system (e.g. if you want to add a knowledgebase, custom tracing, queues, etc)
- ⚪ Better docs

<br/>

## Community & Plugins

Find Plugins and more at [awesome-paperclip](https://github.com/gsxdsm/awesome-paperclip)

## Observability

Ciutatis ships with opt-in OpenTelemetry auto-instrumentation for the server (traces only). It activates when `OTEL_EXPORTER_OTLP_ENDPOINT` is set and supports `grpc`, `http/protobuf`, and `http/json` via the standard `OTEL_EXPORTER_OTLP_PROTOCOL` env var. `@opentelemetry/api` is a normal server dependency; the SDK, auto-instrumentation, and exporter packages are optional peer dependencies — install them only if you want tracing. See [doc/observability.md](doc/observability.md) for install commands and the full env-var reference.

Opt-in Sentry error monitoring is also available for the server and the browser. Set `SENTRY_DSN_FRONTEND` to activate it for the browser and `SENTRY_DSN_BACKEND` to activate it for the server — each variable is optional, and the legacy `SENTRY_DSN` variable still works as a fallback for either component. The supported server SDK version is `@sentry/node@10.71.0`; it is an optional peer dependency for the server, so install it only if you want error monitoring. The browser SDK, `@sentry/browser`, is pinned to the same exact version. See [doc/observability.md](doc/observability.md#sentry-error-monitoring) for the install command, the privacy settings, and the full default capture set.



We welcome contributions. See the [contributing guide](CONTRIBUTING.md) for details.

<br/>

## Community

- [Discord](https://discord.gg/m4HZY7xNG3) — Join the community
- [GitHub Issues](https://github.com/tebayoso/ciutatis/issues) — bugs and feature requests
- [GitHub Discussions](https://github.com/tebayoso/ciutatis/discussions) — ideas and RFC

<br/>

## License

MIT &copy; 2026 Ciutatis

## Star History

[![Star History Chart](https://api.star-history.com/image?repos=tebayoso/ciutatis&type=date&legend=top-left)](https://www.star-history.com/?repos=tebayoso%2Fciutatis&type=date&legend=top-left)

<br/>

---

<p align="center">
  <sub>Open source under MIT. Built for people who want to run institutions, not babysit channels.</sub>
</p>
