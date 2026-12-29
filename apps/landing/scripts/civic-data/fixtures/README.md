# Civic-data test fixtures

These files are **test fixtures**. They are not production publications.

- `caba-recaudacion-excerpt.csv` is a truncated excerpt of the official AGIP CSV
  `recaudacion-impositiva.csv` from Buenos Aires Data
  (`https://data.buenosaires.gob.ar/dataset/recaudacion-impositiva`).
  Amounts stay in millions of pesos, as published. The excerpt exists so unit
  tests can parse the official column layout without downloading the live file.
- `caba-recaudacion-fixture.json` repeats a few of those official monthly rows
  as JSON, including a CKAN-style `{ result: { records } }` wrapper.
- `caba-ejecucion-excerpt.csv` is a truncated excerpt of the official
  `presupuesto-ejecutado-2025-4.csv` spending file. It is used only to test the
  execution parser. Those rows are gastos, not revenue.
- `caba-transfers-TEST-FIXTURE.csv` and `caba-population-TEST-FIXTURE.json` use
  labeled synthetic numbers. They are not published CABA transfer or population
  figures.

Do not copy the synthetic transfer or population numbers into
`apps/landing/public/data/`.
