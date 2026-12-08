// Checks the regional tables extracted from DPWH's historical archive (scripts/data/dpwh-archive/*.tsv): each row's
// parts add up to its total, and the regions of a year add up to the published national row (PH).
//
// Usage: node scripts/check-dpwh-archive.mjs

import { readFileSync } from 'node:fs'

const read = (f) => {
  const [head, ...rows] = readFileSync(`scripts/data/dpwh-archive/${f}`, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
  const cols = head.split('\t')
  return rows.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], i > 1 && v !== '' && !isNaN(v) ? Number(v) : v])))
}
let problems = 0
const fail = (m) => (problems++, console.log(m))
const byYear = (rows, key = (r) => r.year) => rows.reduce((a, r) => ((a[key(r)] ??= []).push(r), a), {})

function check(file, parts, total, tol, group) {
  const rows = read(file)
  for (const r of rows) {
    const s = parts.reduce((a, k) => a + r[k], 0)
    if (Math.abs(s - r[total]) > tol) fail(`${file} ${r.class ?? ''} ${r.year} ${r.region}: parts ${s.toFixed(3)}, total ${r[total]}`)
  }
  for (const [g, rs] of Object.entries(byYear(rows, group))) {
    const ph = rs.find((r) => r.region === 'PH')
    if (!ph) continue
    for (const k of [...parts, total]) {
      const s = rs.filter((r) => r.region !== 'PH').reduce((a, r) => a + r[k], 0)
      if (Math.abs(s - ph[k]) > tol * 3) fail(`${file} ${g} ${k}: regions ${s.toFixed(2)}, national ${ph[k]}`)
    }
  }
  console.log(`${file}: ${rows.length} rows`)
}
const SURF = ['concrete_km', 'asphalt_km', 'gravel_km', 'earth_km']
check('national-roads-surface.tsv', SURF, 'total_km', 0.06, (r) => r.year)
check('all-roads-by-class.tsv', SURF, 'total_km', 0.06, (r) => `${r.class} ${r.year}`)
check('national-roads-condition.tsv', ['good_km', 'fair_km', 'poor_km', 'bad_km', 'not_assessed_km'], 'total_km', 0.1, (r) => r.year)
const b = byYear(read('bridges.tsv'))
for (const [y, rs] of Object.entries(b)) {
  const ph = rs.find((r) => r.region === 'PH')
  const n = rs.filter((r) => r.region !== 'PH').reduce((a, r) => a + r.number, 0)
  const m = rs.filter((r) => r.region !== 'PH').reduce((a, r) => a + r.length_m, 0)
  if (n !== ph.number || Math.abs(m - ph.length_m) > 3) fail(`bridges ${y}: regions ${n} and ${Math.round(m)} m, national ${ph.number} and ${ph.length_m} m`)
}

// Bridges by type: types to totals, regions to the national row
for (const [y, rs] of Object.entries(byYear(read('bridges-by-type.tsv')))) {
  for (const r of rs) {
    const n = r.concrete_number + r.steel_number + r.bailey_number + r.timber_number
    const m = r.concrete_m + r.steel_m + r.bailey_m + r.timber_m
    if ((n !== r.total_number && !r.note) || Math.abs(m - r.total_m) > 3) fail(`bridges-by-type ${y} ${r.region}: types ${n}, ${Math.round(m)} m; total ${r.total_number}, ${r.total_m} m`)
  }
  const ph = rs.find((r) => r.region === 'PH')
  const n = rs.filter((r) => r.region !== 'PH').reduce((a, r) => a + r.total_number, 0)
  if (n !== ph.total_number && !ph.note) fail(`bridges-by-type ${y}: regions ${n}, national ${ph.total_number}`)
}
console.log('bridges-by-type.tsv: checked')

// Offices: surfaces to totals, classes to the office, offices to their region's row in national-roads-surface.tsv
const regionKm = Object.fromEntries(read('national-roads-surface.tsv').map((r) => [`${r.year} ${r.region}`, r.total_km]))
const offices = read('national-roads-offices.tsv')
const officeKm = {}
const perRegion = {}
for (const r of offices) {
  const s = SURF.reduce((a, k) => a + r[k], 0) + (r.no_inventory_km || 0)
  if (Math.abs(s - r.total_km) > (Number(r.year) === 2006 ? 2.5 : 0.06)) fail(`offices ${r.year} ${r.office} ${r.class}: parts ${s.toFixed(2)}, total ${r.total_km}`)
  if (r.class === 'all') {
    officeKm[`${r.year} ${r.office}`] = r.total_km
    perRegion[`${r.year} ${r.region}`] = (perRegion[`${r.year} ${r.region}`] ?? 0) + r.total_km
  }
}
const classSum = {}
for (const r of offices) if (r.class !== 'all') classSum[`${r.year} ${r.office}`] = (classSum[`${r.year} ${r.office}`] ?? 0) + r.total_km
for (const [k, s] of Object.entries(classSum)) if (Math.abs(s - officeKm[k]) > 0.1) fail(`offices ${k}: classes ${s.toFixed(2)}, office ${officeKm[k]}`)
for (const [k, s] of Object.entries(perRegion)) if (k in regionKm && Math.abs(s - regionKm[k]) > 0.6) fail(`offices ${k}: offices ${s.toFixed(2)}, region ${regionKm[k]}`)
console.log(`national-roads-offices.tsv: ${offices.length} rows`)

// Condition per office: classes to totals, surfaces to "all", offices to their region
const COND = ['good_km', 'fair_km', 'poor_km', 'bad_km', 'not_assessed_km']
const cond = read('national-roads-condition-offices.tsv')
const all = {}
const surfSum = {}
const offSum = {}
for (const r of cond) {
  const s = COND.reduce((a, k) => a + r[k], 0)
  if (Math.abs(s - r.total_km) > 0.1) fail(`condition offices ${r.year} ${r.region} ${r.office} ${r.surface}: ${s.toFixed(2)} vs ${r.total_km}`)
  const who = `${r.year} ${r.region} ${r.office}`
  if (r.surface === 'all') all[who] = r.total_km
  else surfSum[who] = (surfSum[who] ?? 0) + r.total_km
  if (r.office && r.surface === 'all') offSum[`${r.year} ${r.region}`] = (offSum[`${r.year} ${r.region}`] ?? 0) + r.total_km
}
for (const [k, s] of Object.entries(surfSum)) if (k in all && Math.abs(s - all[k]) > 0.1) fail(`condition offices ${k}: surfaces ${s.toFixed(2)}, all ${all[k]}`)
for (const [k, s] of Object.entries(offSum)) if (Math.abs(s - all[`${k} `]) > 0.6) fail(`condition offices ${k}: offices ${s.toFixed(2)}, region ${all[`${k} `]}`)
console.log(`national-roads-condition-offices.tsv: ${cond.length} rows`)

check('national-roads-regions-class.tsv', ['paved_primary_km', 'paved_secondary_km', 'paved_tertiary_km', 'unpaved_primary_km', 'unpaved_secondary_km', 'unpaved_tertiary_km'], 'total_km', 0.06, (r) => r.year)

// Nationwide condition by class: conditions to totals (unless flagged), classes to "total"
const nat = read('national-roads-condition-national.tsv')
for (const r of nat) {
  const s = COND.reduce((a, k) => a + r[k], 0)
  if (!r.note && Math.abs(s - r.total_km) > 0.06) fail(`condition national ${r.year} ${r.class} ${r.surface}: ${s.toFixed(2)} vs ${r.total_km}`)
}
for (const [k, rs] of Object.entries(byYear(nat, (r) => `${r.year} ${r.surface}`))) {
  const tot = rs.find((r) => r.class === 'total')
  const parts = rs.filter((r) => !['total', 'arterial'].includes(r.class)).reduce((a, r) => a + r.total_km, 0)
  if (Math.abs(parts - tot.total_km) > 0.1) fail(`condition national ${k}: classes ${parts.toFixed(2)}, total ${tot.total_km}`)
}
console.log(`national-roads-condition-national.tsv: ${nat.length} rows`)

// Provinces and districts: rows to totals (unless flagged), regions to PH; units short of their region are reported, not failed (some units print blank)
const units = read('roads-by-unit.tsv')
for (const r of units) {
  const s = SURF.reduce((a, k) => a + r[k], 0)
  if (!r.note && Math.abs(s - r.total_km) > 0.025) fail(`roads-by-unit ${r.class} ${r.year} ${r.region} ${r.unit}: ${s.toFixed(3)} vs ${r.total_km}`)
}
let short = 0
for (const [k, rs] of Object.entries(byYear(units, (r) => `${r.class} ${r.year}`))) {
  const regs = rs.filter((r) => !r.unit && r.region !== 'PH')
  const ph = rs.find((r) => !r.unit && r.region === 'PH')
  const s = regs.reduce((a, r) => a + r.total_km, 0)
  if (ph && regs.length > 1 && Math.abs(s - ph.total_km) > 0.1) fail(`roads-by-unit ${k}: regions ${s.toFixed(2)}, PH ${ph.total_km}`)
  for (const g of regs) {
    const u = rs.filter((r) => r.unit && r.region === g.region).reduce((a, r) => a + r.total_km, 0)
    if (u && Math.abs(u - g.total_km) > 0.6) short++
  }
}
console.log(`roads-by-unit.tsv: ${units.length} rows; ${short} region-years where the units as printed do not add up to the region`)
if (problems) throw new Error(`${problems} problems`)
console.log('all sums check')
