# Ciutatis

**Datos públicos de tu municipio, explicados para cualquier vecino.**

Ciutatis is an open-source civic scrutiny project. It turns the public data
that Argentine provinces and municipalities already publish into pages any
resident can read, compare and download.

🌐 **[ciutatis.com](https://ciutatis.com)** · Start with
[Tandil](https://ciutatis.com/ar/municipio/7000-tandil)

## What you can explore today

All 135 municipalities of the Province of Buenos Aires:

| Data | Coverage | Source |
| --- | --- | --- |
| Provincial transfers to each municipality (coparticipación and others) | Jan 2010 – Jul 2026 | Buenos Aires Province open data catalog |
| Locally collected taxes (tributos descentralizados) | Jan 2016 – Aug 2026 | Buenos Aires Province open data catalog |
| Population | 2010 and 2022 census, 2025 projection | Buenos Aires Province open data catalog |

On the Province of Buenos Aires page you can search, sort and open a ranking of the 135 municipalities by population, transfers, decentralized taxes, fiscal autonomy and amounts per inhabitant.

On each municipality page you can:

- See yearly totals and the breakdown by concept.
- Read those amounts as published (nominal), in constant pesos of the latest full IPC year, or per inhabitant.
- See fiscal autonomy of provincial-origin revenue: decentralized taxes divided by total provincial transfers.
- Compare per-resident figures with the other 134 municipalities: rank and provincial median.
- Put any two municipalities side by side, starting with the one closest in population.
- Download the yearly totals as CSV (opens cleanly in Excel).

All source data is published under CC BY 4.0 and credited on each municipality page.

## How the data stays fresh

`apps/landing/scripts/civic-data/pba-municipios.mjs` downloads the official
CSVs, checks them, and writes one JSON file per municipality plus an index to
`apps/landing/public/data/municipios/`. Every Monday a GitHub Action tests the
script, downloads the latest data and, when the numbers change, opens a pull
request for review. Nothing reaches the site until that pull request is merged
and the site is deployed.

```sh
pnpm install                          # from the repository root
cd apps/landing
pnpm run test:civic-data              # data script tests
node scripts/civic-data/pba-municipios.mjs   # refresh the data
pnpm dev                              # local site on http://localhost:3000
```

The repository asks for Node 24.11 or newer. The data scripts alone also run on Node 22.18 or newer.

## Repository layout

| Path | What it is |
| --- | --- |
| `apps/landing` | The public site at ciutatis.com (Next.js on Cloudflare) |
| `apps/landing/scripts/civic-data` | Data download and validation scripts |
| `workers/` | Cloudflare Workers behind the site: API, dispatcher, status and tenant runtime |
| `docs/ARCHITECTURE.md` | Live workers, routes, and bindings |
| `docs/DEPLOY.md` | Deploy, data refresh, and smoke tests |
| `server/`, `ui/` | Internal operations panel, inherited from Paperclip |

## Roadmap

- Municipal budgets and spending, where municipalities publish them.
- Local ordinances and official bulletins (SIBOM) for more cities.
- Server-rendered pages so search engines index every municipality.
- More provinces.

## Contributing

Issues and pull requests are welcome, especially new data sources. If you know
where a municipality publishes its budget or spending, open an issue with the
link.

## License and credits

MIT. Ciutatis started as a fork of [Paperclip](https://github.com/paperclipai/paperclip)
(MIT, © 2025 Paperclip AI); the original license is kept in `LICENSE`.
Data © its publishers, used under CC BY 4.0.

Built by [Sinequix](https://sinequix.com) in Tandil, Argentina.
