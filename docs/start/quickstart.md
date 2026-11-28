---
title: Quickstart
summary: Get Ciutatis running in minutes
---

Get Ciutatis running locally in under 5 minutes.

## Quick Start (Recommended)

```sh
npx ciutatis onboard --yes
```

This walks you through setup, configures your environment, and gets Ciutatis running.

## Local Development

For contributors working on Ciutatis itself. Prerequisites: Node.js 24.11+ and pnpm 9+.

Clone the repository, then:

```sh
pnpm install
pnpm dev
```

This starts the API server and UI at [http://localhost:3100](http://localhost:3100).

No external database required — Ciutatis uses an embedded PostgreSQL instance by default.

## One-Command Bootstrap

```sh
pnpm ciutatis run
```

This auto-onboards if config is missing, runs health checks with auto-repair, and starts the server.

## What's Next

Once Ciutatis is running:

1. Create your first company in the web UI
2. Define a company goal
3. Create a CEO agent and configure its adapter
4. Build out the org chart with more agents
5. Set budgets and assign initial tasks
6. Hit go — agents start their heartbeats and the company runs

<Card title="Core Concepts" href="/start/core-concepts">
  Learn the key concepts behind Ciutatis
</Card>
