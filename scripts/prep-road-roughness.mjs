// Road roughness on national roads, 2023, from the DPWH Atlas. Length by IRI condition per region and
// district engineering office is Table 9 of the Atlas 2025 website
// (https://www.dpwh.gov.ph/dpwh/dpwhatlas2025/road.html, behind a CAPTCHA, read by hand on 2026-12-09),
// kept as published in scripts/data/dpwh-atlas-2025-iri.tsv. The average IRI per region is from the
// 2023 Atlas write-up (Table K, page 20). The website's Table 8 gives the same averages but shifts
// Regions V to IX one row (V gets IX's figure, VI gets V's, and so on): the write-up's values agree with
// Table 9's lengths to within 0.1 m/km, as every other region does, and its text agrees (Region VIII
// best at 3.75, Region V poor at 5.13).
//
// The survey (NRRIP V) covers 13,084 km, about 38% of the national network, and leaves out MIMAROPA
// and many offices. Table 9's offices are regrouped into today's regions: the Negros offices (Bacolod,
// Negros Occidental, Negros Oriental) form the Negros Island Region, created in 2024. The averages
// cannot be regrouped (no lengths behind them), so Regions VI and VII keep their 2023 averages, Negros
// included, and NIR has none.
//
// Usage: node scripts/prep-road-roughness.mjs, writes src/data/road-roughness.json.

import { readFileSync, writeFileSync } from 'node:fs'

const AVERAGE = { CAR: 6.77, NCR: 5.15, R01: 3.92, R02: 5.05, R03: 3.87, R04A: 4.11, R05: 5.13, R06: 4.56, R07: 4.22, R08: 3.75, R09: 4.93, R10: 4.1, R11: 4.42, R12: 4.42, R13: 3.96, BARMM: 6.22 }
const NATIONAL_IRI = 4.69
const ROMAN = { I: '01', II: '02', III: '03', 'IV-A': '04A', V: '05', VI: '06', VII: '07', VIII: '08', IX: '09', X: '10', XI: '11', XII: '12', XIII: '13' }
const regionCode = (name) =>
  name === 'Cordillera Administrative Region' ? 'CAR' : name === 'National Capital Region' ? 'NCR' : /^Bangsamoro/.test(name) ? 'BARMM' : name.startsWith('Region ') ? `R${ROMAN[name.slice(7)]}` : null

const rows = readFileSync('scripts/data/dpwh-atlas-2025-iri.tsv', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).slice(1)
const KEYS = ['good', 'fair', 'poor', 'bad', 'total']
const offices = []
const published = {}
let region = null
let grand = null
for (const l of rows) {
  const [name, ...v] = l.split('\t')
  const km = Object.fromEntries(KEYS.map((k, i) => [k, v[i] === '-' ? 0 : Number(v[i])]))
  if (name === 'Grand Total') grand = km
  else if (regionCode(name)) published[(region = regionCode(name))] = km
  else offices.push({ name: name.replace(/ District Engineering Office$/, ' DEO').replace(/ Sub-District Engineering Office$/, ' Sub-DEO'), region: /^(Bacolod|Negros)/.test(name) ? 'NIR' : region, ...km })
}

// The offices against the published region and grand totals (to rounding)
const in2023 = (o, code) => o.region === code || (o.region === 'NIR' && (code === 'R06' ? /^(Bacolod|Negros Occ)/.test(o.name) : code === 'R07' && /^Negros Or/.test(o.name)))
for (const [code, km] of Object.entries(published)) {
  const sum = offices.filter((o) => in2023(o, code)).reduce((a, o) => a + o.total, 0)
  if (Math.abs(sum - km.total) > 0.1) throw new Error(`${code}: offices sum to ${sum.toFixed(2)}, table says ${km.total}`)
}
if (Math.abs(offices.reduce((a, o) => a + o.total, 0) - grand.total) > 0.2) throw new Error('grand total')

// The averages against the lengths: each class at a typical IRI (good 2.3, fair 4, poor 6, bad 8.5)
for (const [code, km] of Object.entries(published)) {
  const est = (km.good * 2.3 + km.fair * 4 + km.poor * 6 + km.bad * 8.5) / km.total
  if (Math.abs(est - AVERAGE[code]) > 0.25) throw new Error(`${code}: average ${AVERAGE[code]}, lengths suggest ${est.toFixed(2)}`)
}

const r2 = (x) => Math.round(x * 100) / 100
const regions = {}
for (const o of offices) {
  const r = (regions[o.region] ??= { iri: AVERAGE[o.region] ?? null, good: 0, fair: 0, poor: 0, bad: 0, total: 0, offices: 0 })
  for (const k of KEYS) r[k] += o[k]
  r.offices++
}
for (const r of Object.values(regions)) for (const k of KEYS) r[k] = r2(r[k])

writeFileSync(
  'src/data/road-roughness.json',
  JSON.stringify(
    {
      source: 'DPWH Atlas: 2025 website, Table 9 (length by IRI condition), and 2023 write-up, Table K (average IRI); CY 2023',
      url: 'https://www.dpwh.gov.ph/dpwh/dpwhatlas2025/road.html',
      year: 2023,
      classes: 'IRI (m/km): good 1 to 3, fair over 3 to 5, poor over 5 to 7, bad over 7',
      notes: 'National roads only; 13,084 km surveyed, about 38% of the network; no MIMAROPA. Offices regrouped into 2025 regions (Negros to NIR); the average IRI is per 2023 region, so VI and VII include Negros and NIR has none.',
      national: { iri: NATIONAL_IRI, ...grand },
      regions,
      offices,
    },
    null,
    1,
  ),
)
console.log(Object.entries(regions).map(([c, r]) => `${c} ${r.iri ?? '—'} ${r.total} km, ${Math.round(((r.poor + r.bad) / r.total) * 100)}% poor or bad`).join('\n'))
