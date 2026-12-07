// Compares two builds of travel.json cell by cell and in the shares of people the dashboard reports:
// by default the Dijkstra check build against the Whitebox one the dashboard uses (build-travel.mjs).
//
// Usage: node scripts/compare-travel.mjs [a.json] [b.json]
//   defaults public/infra/travel-dijkstra.json public/infra/travel.json

import { readFileSync } from 'node:fs'

const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const POP = json('public/infra/population.json')
const [pa = 'public/infra/travel-dijkstra.json', pb = 'public/infra/travel.json'] = process.argv.slice(2)
const A = json(pa)
const B = json(pb)
console.log(`${pa} (${A.engine ?? 'Dijkstra'}) against ${pb} (${B.engine ?? 'Dijkstra'})`)
const dec = (s) => new Uint16Array(Buffer.from(s, 'base64').buffer.slice(0))
const NONE = 65535
const pct = (a, b) => `${((a / b) * 100).toFixed(1)}%`

for (const id of Object.keys(B.targets)) {
  const a = dec(A.targets[id])
  const b = dec(B.targets[id])
  let same = 0
  let close = 0
  let n = 0
  let absSum = 0
  let onlyA = 0
  let onlyB = 0
  let worst = { d: 0 }
  const people = { all: 0, a30: 0, b30: 0, a60: 0, b60: 0, aNone: 0, bNone: 0 }
  const byRegion = POP.regions.map(() => ({ p: 0, a: 0, b: 0 }))
  for (let i = 0; i < a.length; i++) {
    const p = POP.pop[i]
    if (!(p > 0)) continue
    people.all += p
    if (a[i] > 30) people.a30 += p
    if (b[i] > 30) people.b30 += p
    if (a[i] > 60) people.a60 += p
    if (b[i] > 60) people.b60 += p
    if (a[i] === NONE) people.aNone += p
    if (b[i] === NONE) people.bNone += p
    const r = byRegion[POP.r[i]]
    r.p += p
    if (a[i] > 30) r.a += p
    if (b[i] > 30) r.b += p
    if (a[i] === NONE || b[i] === NONE) {
      if (a[i] !== b[i]) a[i] === NONE ? onlyB++ : onlyA++
      continue
    }
    n++
    const d = Math.abs(a[i] - b[i])
    absSum += d
    if (d === 0) same++
    if (d <= 1) close++
    if (d > worst.d) worst = { d, i, a: a[i], b: b[i] }
  }
  console.log(`\n${id}: ${n} cells reached by both; identical ${pct(same, n)}, within 1 min ${pct(close, n)}, mean difference ${(absSum / n).toFixed(2)} min; largest ${worst.d} min (cell ${worst.i}: ${worst.a} vs ${worst.b})`)
  console.log(`  reached only by A ${onlyA}, only by B ${onlyB}`)
  console.log(`  people more than 30 min: A ${pct(people.a30, people.all)}, B ${pct(people.b30, people.all)}; more than 60 min: ${pct(people.a60, people.all)} vs ${pct(people.b60, people.all)}; no route: ${people.aNone} vs ${people.bNone}`)
  console.log(`  by region, more than 30 min: ${POP.regions.map((c, k) => `${c} ${pct(byRegion[k].a, byRegion[k].p)}/${pct(byRegion[k].b, byRegion[k].p)}`).join('  ')}`)
}
