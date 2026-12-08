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
// The 2019 round (NRRIP III) is added beside it, from the 2021 write-up's Table O (page 32), transcribed
// into scripts/data/dpwh-atlas-iri-2019.tsv: length by class and average per 2019 region, 12,426 km, no
// BARMM or MIMAROPA, no district offices. It surveyed all primary roads and a cycle of secondary ones, so
// its roads differ from 2023's (89 km in the Cordillera against 1,110; 1,892 km in Western Visayas
// against 492): the two years sit side by side, not as a trend.
//
// The visual condition survey (RoCond, Visual Condition Index) rates the whole network every year, so its
// shares form a series: national 2019 to 2023 and regions in 2023, from scripts/data/dpwh-road-condition-vci.tsv.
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

// 2019, as published: per 2019 region, rows checked against their totals and the national row
const y2019 = { national: null, regions: {} }
const COLS = ['good_iri', 'good', 'fair_iri', 'fair', 'poor_iri', 'poor', 'bad_iri', 'bad', 'iri', 'total']
for (const l of readFileSync('scripts/data/dpwh-atlas-iri-2019.tsv', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).slice(1)) {
  const [name, ...v] = l.split('\t')
  const x = Object.fromEntries(COLS.map((k, i) => [k, Number(v[i])]))
  const len = x.good + x.fair + x.poor + x.bad
  if (Math.abs(len - x.total) > 0.05) throw new Error(`2019 ${name}: classes sum to ${len.toFixed(2)}, total ${x.total}`)
  const w = (x.good_iri * x.good + x.fair_iri * x.fair + x.poor_iri * x.poor + x.bad_iri * x.bad) / len
  if (Math.abs(w - x.iri) > 0.05) throw new Error(`2019 ${name}: classes average ${w.toFixed(3)}, table says ${x.iri}`)
  const r = { iri: x.iri, good: x.good, fair: x.fair, poor: x.poor, bad: x.bad, total: x.total }
  if (name === 'PHILIPPINES') y2019.national = r
  else y2019.regions[name === 'CAR' || name === 'NCR' ? name : regionCode(name)] = r
}
for (const k of KEYS) {
  const sum = Object.values(y2019.regions).reduce((a, r) => a + r[k], 0)
  if (Math.abs(sum - y2019.national[k]) > 0.1) throw new Error(`2019 ${k}: regions sum to ${sum.toFixed(2)}, national ${y2019.national[k]}`)
}

// Visual condition: % of network length by VCI class, each row summing to 100
const condition = { years: {}, regions: {} }
const VCI = ['good', 'fair', 'poor', 'bad', 'none']
for (const l of readFileSync('scripts/data/dpwh-road-condition-vci.tsv', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).slice(1)) {
  const [name, ...v] = l.split('\t')
  const x = Object.fromEntries(VCI.map((k, i) => [k, Number(v[i])]))
  const sum = VCI.reduce((a, k) => a + x[k], 0)
  if (Math.abs(sum - 100) > 0.05) throw new Error(`condition ${name}: sums to ${sum.toFixed(2)}`)
  if (/^\d{4}$/.test(name)) condition.years[name] = x
  else condition.regions[name === 'IV-B' ? 'MIM' : ['CAR', 'NCR', 'BARMM'].includes(name) ? name : `R${ROMAN[name]}`] = x
}
if (Object.keys(condition.regions).length !== 17 || Object.keys(condition.regions).some((c) => c.includes('undefined'))) throw new Error('condition regions')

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
      y2019: {
        year: 2019,
        source: 'DPWH Atlas 2021 road write-up, Table O (National Road Roughness Index Program III)',
        notes: 'Per 2019 region (VI and VII include Negros); 12,426 km of all primary and some secondary national roads; no BARMM or MIMAROPA. A different set of roads from 2023, so not a trend.',
        ...y2019,
      },
      condition: {
        source: 'DPWH Atlas road write-ups 2020 to 2023: visual road condition (RoCond) of national roads',
        classes: 'Visual Condition Index: good over 70, fair over 40 to 70, poor over 20 to 40, bad 1 to 20; none is length not assessed',
        notes: 'Percent of the whole national network each year (33,120 km in 2020 to 34,352 km in 2022), 5.6 to 7.4% of it not assessed. Regions are per 2023 region, so VI and VII include Negros and NIR has none.',
        ...condition,
      },
    },
    null,
    1,
  ),
)
console.log(Object.entries(regions).map(([c, r]) => `${c} ${r.iri ?? '—'} ${r.total} km, ${Math.round(((r.poor + r.bad) / r.total) * 100)}% poor or bad`).join('\n'))
