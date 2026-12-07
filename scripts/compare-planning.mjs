// Compares two builds of the planning analyses (build-planning.mjs --out=<dir>): hospital
// catchments, the new hospital sites and the summary figures.
//
// Usage: node scripts/compare-planning.mjs <dir a> <dir b>

import { readFileSync } from 'node:fs'

const [a, b] = process.argv.slice(2)
if (!a || !b) throw new Error('usage: node scripts/compare-planning.mjs dirA dirB')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const A = (f) => json(`${a}/${f}`)
const B = (f) => json(`${b}/${f}`)

const sa = A('planning-summary.json')
const sb = B('planning-summary.json')
console.log(`${a} (${sa.engine ?? 'Dijkstra'}) against ${b} (${sb.engine ?? 'Dijkstra'})`)
for (const k of ['peopleFar', 'noRoute', 'hospitals']) console.log(`  ${k}: ${sa[k]} vs ${sb[k]}`)
console.log(`  sites: ${JSON.stringify(sa.sites)} vs ${JSON.stringify(sb.sites)}`)

// Catchments: people per hospital, by the hospital-load layer (one feature per hospital, same order)
const la = A('hospital-load.geojson').features
const lb = B('hospital-load.geojson').features
let same = 0
let moved = 0
let total = 0
let worst = { d: 0 }
for (let i = 0; i < la.length; i++) {
  const pa = la[i].properties.people
  const pb = lb[i].properties.people
  if (pa === pb) same++
  moved += Math.abs(pa - pb)
  total += pa
  const d = Math.abs(pa - pb)
  if (d > worst.d) worst = { d, name: la[i].properties.hospital, pa, pb }
}
console.log(`\ncatchments: ${same} of ${la.length} hospitals serve the same people; ${((moved / 2 / total) * 100).toFixed(2)}% of people assigned elsewhere; largest change ${worst.d} (${worst.name}: ${worst.pa} vs ${worst.pb})`)
console.log(`  catchment areas ${A('catchments.geojson').features.length} vs ${B('catchments.geojson').features.length}`)

// Sites: rank by rank
const xa = A('new-hospital-sites.geojson').features.map((f) => f.properties)
const xb = B('new-hospital-sites.geojson').features.map((f) => f.properties)
let sameSite = 0
for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
  const p = xa[i]
  const q = xb[i]
  const match = p && q && p.site === q.site && p.region === q.region
  if (match) sameSite++
  if (!match || p.new_people !== q.new_people)
    console.log(`  rank ${i + 1}: ${p ? `${p.site} (${p.region}) +${p.new_people}` : '-'}  |  ${q ? `${q.site} (${q.region}) +${q.new_people}` : '-'}`)
}
console.log(`sites: ${sameSite} of ${xa.length} the same at the same rank`)

// Double burden and exposed facilities do not route, but use the hospital times
console.log(`double burden: ${sa.doubleBurden.cells} cells / ${sa.doubleBurden.people} people vs ${sb.doubleBurden.cells} / ${sb.doubleBurden.people}`)
