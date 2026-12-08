# FedsPay

Static Astro site of official federal pay data: GS base and locality tables (2011–present), LEO and wildland firefighter (GW) rates, Federal Wage System schedules with a county lookup, SES / Executive Schedule, military basic pay, GSA per diem, federal holidays and the federal agency list. Charts use Apache ECharts.

## Develop

```sh
npm install
npm run dev          # http://localhost:4321
npm run build        # static output in dist/ (+ dist/_redirects for old URLs)
```

## Data

All data lives in `src/data/` and is committed. `scripts/update-data.mjs` refreshes it:

```sh
npm run update-data                         # current + next year, every source
node scripts/update-data.mjs --full         # re-fetch every year
node scripts/update-data.mjs --only=gs,fws  # gs, leo, gw, exec, fws, perdiem, agencies, military
```

| Data | Source | Refresh |
| --- | --- | --- |
| GS, LEO, GW tables 2014+ | OPM salary table pages | automatic |
| GS tables 2011–2013 | OPM PDFs, via `scripts/import-pdf-years.mjs` (needs `pdftotext`) | one-time; never changes |
| Executive Schedule, SES, SL/ST | OPM | automatic |
| FWS schedules and county finder | DoD Wage and Salary Division | automatic |
| Per diem and M&IE breakdown | GSA | automatic |
| Agencies | Federal Register API | automatic |
| Military basic pay | DFAS | DFAS blocks automated requests; update `src/data/military.json` by hand each January |
| Holidays | computed from 5 U.S.C. 6103 at build time | every build |

## Auto-update

`.github/workflows/update-data.yml` runs every Monday and daily from Dec 15 to Jan 15 (when OPM posts next year's tables). It runs the updater, builds to verify, and commits changed data to the branch it runs on, which triggers a Netlify deploy. A source that fails keeps its existing data and is reported in the run summary.
