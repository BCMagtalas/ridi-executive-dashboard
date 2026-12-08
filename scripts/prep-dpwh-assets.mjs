// National roads and bridges per region over the years, from the DPWH Atlas write-ups (local PDFs, 2020 to 2023
// editions): road length by surface type per region for 2020 to 2023 (scripts/data/dpwh-road-surface-regions.tsv)
// and bridges by type per region for 2007, 2022 and 2023 (scripts/data/dpwh-bridges-regions.tsv). Each year is as
// that year's write-up published it, per region as it then was: BARMM appears from 2022, Negros stays in VI and VII.
// The 2020 to 2022 road figures are chart labels of about four significant figures, so the regions add up to the
// national table within 10 km, not exactly.
//
// Usage: node scripts/prep-dpwh-assets.mjs, writes src/data/dpwh-assets.json.

import { readFileSync, writeFileSync } from 'node:fs'

const ROMAN = { I: '01', II: '02', III: '03', 'IV-A': '04A', V: '05', VI: '06', VII: '07', VIII: '08', IX: '09', X: '10', XI: '11', XII: '12', XIII: '13' }
const code = (r) => (r === 'IV-B' ? 'MIM' : ['CAR', 'NCR', 'BARMM', 'total'].includes(r) ? r : ROMAN[r] ? `R${ROMAN[r]}` : null)
const rows = (f) =>
  readFileSync(f, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .slice(1)
    .map((l) => l.split('\t'))
const num = (v) => (v === '-' ? 0 : Number(v))
const r2 = (x) => Math.round(x * 100) / 100

// Roads: km by surface; paved is concrete and asphalt
const SURF = ['concrete', 'asphalt', 'gravel', 'earth']
const roads = {}
for (const [year, region, ...v] of rows('scripts/data/dpwh-road-surface-regions.tsv')) {
  const c = code(region)
  if (!c) throw new Error(`roads: region ${region}`)
  const x = Object.fromEntries(SURF.map((k, i) => [k, num(v[i])]))
  ;(roads[year] ??= {})[c] = { ...x, total: r2(SURF.reduce((a, k) => a + x[k], 0)) }
}
for (const [year, rs] of Object.entries(roads)) {
  const tol = year === '2023' ? 0.1 : 10
  for (const k of SURF) {
    const sum = Object.entries(rs).filter(([c]) => c !== 'total').reduce((a, [, r]) => a + r[k], 0)
    if (Math.abs(sum - rs.total[k]) > tol) throw new Error(`roads ${year} ${k}: regions sum to ${sum.toFixed(2)}, table says ${rs.total[k]}`)
  }
}

// Bridges: number and linear metres by type
const TYPES = ['concrete', 'steel', 'bailey', 'timber']
const bridges = {}
for (const [year, region, ...v] of rows('scripts/data/dpwh-bridges-regions.tsv')) {
  const c = code(region)
  if (!c) throw new Error(`bridges: region ${region}`)
  const x = Object.fromEntries([...TYPES, 'total'].flatMap((k, i) => [[`${k}_n`, num(v[2 * i])], [`${k}_m`, num(v[2 * i + 1])]]))
  const n = TYPES.reduce((a, k) => a + x[`${k}_n`], 0)
  const m = TYPES.reduce((a, k) => a + x[`${k}_m`], 0)
  if (n !== x.total_n) throw new Error(`bridges ${year} ${region}: types count ${n}, total ${x.total_n}`)
  if (Math.abs(m - x.total_m) > 2) throw new Error(`bridges ${year} ${region}: types measure ${m} m, total ${x.total_m}`)
  ;(bridges[year] ??= {})[c] = { number: x.total_n, metres: x.total_m, temporary: x.bailey_n + x.timber_n, ...Object.fromEntries(TYPES.map((k) => [k, x[`${k}_n`]])) }
}
for (const [year, rs] of Object.entries(bridges)) {
  const regs = Object.entries(rs).filter(([c]) => c !== 'total')
  for (const k of ['number', 'temporary', ...TYPES]) {
    const sum = regs.reduce((a, [, r]) => a + r[k], 0)
    if (sum !== rs.total[k]) throw new Error(`bridges ${year} ${k}: regions sum to ${sum}, table says ${rs.total[k]}`)
  }
  const m = regs.reduce((a, [, r]) => a + r.metres, 0)
  if (Math.abs(m - rs.total.metres) > 3) throw new Error(`bridges ${year} metres: regions sum to ${m}, table says ${rs.total.metres}`)
}

const split = (by) => Object.fromEntries(Object.entries(by).map(([y, rs]) => [y, { national: rs.total, regions: Object.fromEntries(Object.entries(rs).filter(([c]) => c !== 'total')) }]))
writeFileSync(
  'src/data/dpwh-assets.json',
  JSON.stringify(
    {
      source: 'DPWH Atlas road and bridge write-ups, 2020 to 2023 editions',
      roads: {
        what: 'National road length (km) by surface type; paved is concrete and asphalt',
        notes: 'Each year as that year’s write-up published it. 2020 to 2022 are chart labels of about four significant figures. BARMM appears from 2022; Negros is inside VI and VII. The national total was revised later (2021: 33,213 km here, 34,251 km in the 2023 edition), so small year-to-year changes in a region can be reclassification as much as construction.',
        years: split(roads),
      },
      bridges: {
        what: 'National bridges: number, total length (linear metres), and number by type; temporary is Bailey and timber',
        notes: '2007 is DPWH’s base year; 2020 and 2021 regional figures are not in the write-ups. BARMM appears from 2022.',
        years: split(bridges),
      },
    },
    null,
    1,
  ),
)
for (const y of Object.keys(roads)) console.log(`roads ${y}: ${Object.keys(roads[y]).length - 1} regions, ${r2(roads[y].total.concrete + roads[y].total.asphalt + roads[y].total.gravel + roads[y].total.earth)} km`)
for (const y of Object.keys(bridges)) console.log(`bridges ${y}: ${Object.keys(bridges[y]).length - 1} regions, ${bridges[y].total.number} bridges`)
