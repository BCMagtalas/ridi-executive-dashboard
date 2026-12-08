// Long regional series of national roads and bridges from DPWH's historical archive (scripts/data/dpwh-archive,
// checked by scripts/check-dpwh-archive.mjs): length and paved share 1982 to 2005 and 2013 to 2022, condition
// 2016 to 2022, bridges 2006 to 2024. Regions as each year's table had them, mapped to the dashboard's codes
// (IV-B is MIMAROPA, ARMM and BARMM share BARMM). 2003 and 2004 are left out: they repeat 2002 exactly.
//
// Usage: node scripts/prep-dpwh-history.mjs, writes src/data/dpwh-history.json.

import { readFileSync, writeFileSync } from 'node:fs'

const ROMAN = { I: '01', II: '02', III: '03', 'IV-A': '04A', V: '05', VI: '06', VII: '07', VIII: '08', IX: '09', X: '10', XI: '11', XII: '12', XIII: '13' }
const code = (r) => (r === 'PH' ? 'PH' : r === 'IV-B' ? 'MIM' : r === 'ARMM' || r === 'BARMM' ? 'BARMM' : ['CAR', 'NCR', 'NIR'].includes(r) ? r : ROMAN[r] ? `R${ROMAN[r]}` : null)
const read = (f) => {
  const [head, ...rows] = readFileSync(`scripts/data/dpwh-archive/${f}`, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
  const cols = head.split('\t')
  return rows.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], i !== 1 && v !== '' && !isNaN(v) ? Number(v) : v])))
}
const put = (o, y, r, v) => {
  const c = code(r)
  if (!c) throw new Error(`region ${r}`)
  ;((o[y] ??= {})[c] = v)
}
const r1 = (x) => Math.round(x * 10) / 10
const r3 = (x) => Math.round(x * 1000) / 1000

const roads = {}
for (const r of read('national-roads-surface.tsv')) {
  if (r.year === 2003 || r.year === 2004) continue
  put(roads, r.year, r.region, { km: r1(r.total_km), paved: r3((r.concrete_km + r.asphalt_km) / r.total_km) })
}
const condition = {}
for (const r of read('national-roads-condition.tsv')) put(condition, r.year, r.region, { poor_bad: r3((r.poor_km + r.bad_km) / r.total_km), none: r3(r.not_assessed_km / r.total_km) })
for (const y of Object.keys(condition)) {
  const rs = read('national-roads-condition.tsv').filter((r) => r.year === Number(y))
  const s = (k) => rs.reduce((a, r) => a + r[k], 0)
  condition[y].PH = { poor_bad: r3((s('poor_km') + s('bad_km')) / s('total_km')), none: r3(s('not_assessed_km') / s('total_km')) }
}
const bridges = {}
for (const r of read('bridges.tsv')) put(bridges, r.year, r.region, { number: r.number, km: r1(r.length_m / 1000) })

writeFileSync(
  'src/data/dpwh-history.json',
  JSON.stringify(
    {
      source: 'DPWH historical archive of RBIA tables (national road length by surface type, condition, and bridges per region)',
      notes:
        'Regions as each year listed them: 1982 to 1985 count the Cordillera in Region I and II; Caraga starts in 1995; ARMM has a row in 1990 and from 1995 (BARMM from 2021); NIR in 2015, 2016 and 2024. The 1982 to 1999 tables are DPWH’s 2012 compilation. 2003 and 2004 are left out (they repeat 2002). The 2015 bridge table prints Regions V to IX one row off; relabelled.',
      roads,
      condition,
      bridges,
    },
    null,
    1,
  ),
)
console.log('roads', Object.keys(roads).join(' '))
console.log('condition', Object.keys(condition).join(' '))
console.log('bridges', Object.keys(bridges).join(' '))
