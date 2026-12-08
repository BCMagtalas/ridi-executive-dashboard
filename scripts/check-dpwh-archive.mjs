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
if (problems) throw new Error(`${problems} problems`)
console.log('all sums check')
