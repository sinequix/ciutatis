# Civic data schema: subnational finance v3

This document describes the extensible subnational-finance pipeline in
`apps/landing/scripts/civic-data/`. The public PBA municipio files under
`apps/landing/public/data/municipios/` stay on the legacy schemas
`ciutatis.municipio-finance/1` and `ciutatis.municipio-finance-index/2`.
Schema v3 is a normalized view on top of those files and of new provincial
adapters. It does not rewrite the published PBA JSON.

## Why v3 exists

The first civic-data pipeline publishes population and provincial transfers
for the 135 municipios of Buenos Aires province. Other jurisdictions, starting
with the Ciudad Autónoma de Buenos Aires (`02`), publish different columns,
units and file formats. Schema v3 gives every adapter the same yearly record
so a later province can join without changing the PBA site files.

## Adapter interface

Each adapter is a plain object:

| Field | Meaning |
| --- | --- |
| `id` | Stable adapter id, for example `pba` or `caba` |
| `provinceCode` | Two-digit INDEC jurisdiction code |
| `provinceName` | Official jurisdiction name |
| `sourceName` | Primary published source title |
| `sourceUrl` | Catalog or dataset URL |
| `license` | License of that source |
| `parse(rawInput)` | Returns `NormalizedSubnationalRecord[]` |
| `validate(record)` | Returns `{ ok, errors }` for one v3 record |

`apps/landing/scripts/civic-data/registry.mjs` registers adapters, runs one
province or several, and refuses to emit a record that fails validation.

Default adapters:

| id | provinceCode | Source |
| --- | --- | --- |
| `pba` | `06` | Published PBA municipio JSON, or the same CSV series as `pba-municipios.mjs` |
| `caba` | `02` | Buenos Aires Data recaudación CSV/JSON, optional transfer series, optional population |

## Normalized record

Every record is one jurisdiction and one year.

| Field | Rule |
| --- | --- |
| `schemaVersion` | Always `3` |
| `jurisdictionCode` | Ciutatis geo id, for example `ar:060791` or `ar:02` |
| `provinceCode` | Two-digit INDEC code (`02`, `06`, `14`, `82`, …) |
| `name` | Jurisdiction name |
| `year` | Calendar year |
| `population` | Positive number, or `null` when the source has no usable figure |
| `totalRevenue` | Nominal ARS, or `null` when the adapter cannot form a total |
| `ownSourceRevenue` | Nominal ARS of own-source collection, or `null` |
| `transfers` | Nominal ARS of transfers received, or `null` |
| `perCapita.totalRevenue` | `totalRevenue / population`, or `null` |
| `perCapita.ownSourceRevenue` | `ownSourceRevenue / population`, or `null` |
| `perCapita.transfers` | `transfers / population`, or `null` |
| `fiscalAutonomyRatio` | `ownSourceRevenue / totalRevenue`, or `null` |
| `currency` | Always `"ARS"` |
| `source` | `{ name, url, license }` of the series that produced the amounts |
| `capturedAt` | Retrieval date |
| `methodologyNotes` | How the adapter mapped the source onto v3 |

Derived fields are recomputed by `withDerivedFields`. Division by zero or a
missing population returns `null`, never `NaN` or `Infinity`.

When `ownSourceRevenue`, `transfers` and `totalRevenue` are all present,
`totalRevenue` must equal the sum of the other two, within 0.05 ARS.

## Validation rules

The validator rejects a record when:

- `schemaVersion` is not `3` or `currency` is not `"ARS"`
- `provinceCode` is not a known two-digit INDEC code
- `year` is not an integer between 1900 and 2100
- a money field is negative or not finite
- `population` is present and not a positive finite number
- `source.url` is not an `http(s)` URL
- `capturedAt` or `methodologyNotes` is missing
- stored `perCapita` or `fiscalAutonomyRatio` does not match the formula
- own-source revenue or transfers exceed total revenue

A missing official figure stays `null`. Adapters must not invent a published
amount to fill a hole.

## Backward compatibility with PBA

The site still reads:

- `public/data/municipios/ar-06xxxx.json` with `schema: "ciutatis.municipio-finance/1"`
- `public/data/municipios/index.json` with `schema: "ciutatis.municipio-finance-index/2"`

The PBA adapter reads those files and emits v3 records. It does not change
filenames, field names or the comparison-year rules used by the municipio
pages.

PBA mapping:

- `totalRevenue` is the yearly provincial transfer total
- `ownSourceRevenue` is `Descentralización Tributaria`, or the same-year
  decentralized-tax series when that concept is missing
- `transfers` is `totalRevenue - ownSourceRevenue`
- `fiscalAutonomyRatio` matches `fiscalAutonomyOfYear` in
  `app/geo/municipioFinance.ts`

`pnpm --filter @ciutatis/landing test:civic-data` still runs the original
PBA, compare, ranking, multi-compare and choropleth tests.

## CABA adapter

CABA is one jurisdiction (`ar:02`), not a set of partidos.

Official Buenos Aires Data sources used by the adapter:

- Recaudación impositiva, AGIP, CC-BY-2.5-AR:
  `https://data.buenosaires.gob.ar/dataset/recaudacion-impositiva`
  CSV columns: `periodo;total;…`. Amounts are millions of pesos. The adapter
  multiplies by `1_000_000` to store ARS.
- Presupuesto Ejecutado, quarterly spending CSV with columns `Car`, `Fte`,
  `Desc_Fte`, `Sanción`, `Vigente`, `Definitivo`, `Devengado`. The parser
  reads those columns for traceability. Executed credits are spending, so
  they are not written into `totalRevenue`.
- Presupuesto Sancionado is the approved spending distribution. Same rule:
  it is not a revenue series.

Buenos Aires Data does not publish a CABA coparticipation CSV next to the
recaudación file. Until a caller supplies an official transfer series:

- `ownSourceRevenue` is the yearly tax-collection total
- `transfers` is `null`
- `totalRevenue` is `null`
- `fiscalAutonomyRatio` is `null`

That keeps own-source collection from being mislabeled as total revenue.

The adapter accepts:

- semicolon CSV text
- a JSON array of monthly rows
- `{ records: [...] }`
- a CKAN `{ result: { records: [...] } }` payload

Missing `periodo` or `total` columns fail the parse. Rows with an impossible
month or a blank total are skipped. If no valid row remains, the parse fails.

## How to add a province

1. Create `apps/landing/scripts/civic-data/adapters/<id>.mjs`.
2. Export an adapter with the interface above. Use the INDEC code, for
   example Córdoba `14` or Santa Fe `82`.
3. Parse the official CSV or JSON of that province. Keep published units in
   `methodologyNotes` and convert to ARS in the normalized amounts.
4. Call `withDerivedFields` on every record, then rely on
   `validateNormalizedRecord`.
5. Register the adapter in `registerDefaultAdapters` in `registry.mjs`.
6. Add `node --test` coverage for parse, missing columns, per capita and
   fiscal autonomy.
7. Document the source URL, license, retrieval date and any unit conversion
   in this file.

Do not write invented production figures into `public/data/`. If a live
download is unavailable, keep the adapter, parser, validator and tests on
fixtures labeled as test fixtures.

## Source traceability

Every v3 record carries `source.name`, `source.url`, `source.license` and
`capturedAt`. `methodologyNotes` records unit conversion, missing series and
whether a year is partial.

PBA source metadata stays inside each legacy municipio file
(`series.transferencias.source`, `series.tributos.source`,
`population.source`). The adapter copies title, dataset URL and license from
those objects.

CABA source metadata points at the Buenos Aires Data dataset pages listed
above. Test fixtures under `scripts/civic-data/fixtures/` say whether a file
is an official excerpt or a synthetic test input.

## Commands

```sh
pnpm --filter @ciutatis/landing test:civic-data
node --test apps/landing/scripts/civic-data/*.test.mjs
node apps/landing/scripts/civic-data/registry.mjs --list
node apps/landing/scripts/civic-data/registry.mjs --adapter pba --from-dir apps/landing/public/data/municipios
node apps/landing/scripts/civic-data/registry.mjs --adapter caba --recaudacion <csv> --captured-at 2026-12-29
```

The PBA refresh command `node apps/landing/scripts/civic-data/pba-municipios.mjs`
is unchanged.
