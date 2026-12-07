// Compares two builds of bridges-critical.json bridge by bridge: by default the Dijkstra check build
// against the Whitebox one the dashboard uses (build-bridges.mjs).
//
// Usage: node scripts/compare-bridges.mjs [a.json] [b.json]
//   defaults public/infra/bridges-dijkstra.json public/infra/bridges-critical.json

import { readFileSync } from 'node:fs'

const [pa = 'public/infra/bridges-dijkstra.json', pb = 'public/infra/bridges-critical.json'] = process.argv.slice(2)
const A = JSON.parse(readFileSync(pa, 'utf8'))
const B = JSON.parse(readFileSync(pb, 'utf8'))
console.log(`${pa} (${A.engine ?? 'Dijkstra'}) against ${pb} (${B.engine ?? 'Dijkstra'})`)
const pct = (a, b) => `${((a / b) * 100).toFixed(1)}%`

for (const id of Object.keys(B.people)) {
  const a = A.people[id]
  const b = B.people[id]
  let same = 0
  let close = 0
  let both = 0
  let diff = 0
  let total = 0
  let worst = { d: 0 }
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) same++
    const d = Math.abs(a[i] - b[i])
    if (d <= Math.max(1, 0.01 * Math.max(a[i], b[i]))) close++
    if (a[i] > 0 && b[i] > 0) both++
    diff += d
    total += a[i]
    if (d > worst.d) worst = { d, i, a: a[i], b: b[i] }
  }
  const top = (x) => new Set(x.map((v, i) => [v, i]).sort((p, q) => q[0] - p[0]).slice(0, 100).map((p) => p[1]))
  const ta = top(a)
  const tb = top(b)
  const shared = [...ta].filter((i) => tb.has(i)).length
  console.log(`\n${id}: identical ${pct(same, a.length)}, within 1% ${pct(close, a.length)} of ${a.length} bridges; carrying someone ${a.filter((x) => x > 0).length} vs ${b.filter((x) => x > 0).length}`)
  console.log(`  people moved between bridges ${pct(diff, total)} of the people-crossings; largest ${worst.d} (bridge ${worst.i}: ${worst.a} vs ${worst.b}); top 100 shared ${shared}`)
}

const a = A.detour
const b = B.detour
let n = 0
let same = 0
let close = 0
let cutA = 0
let cutB = 0
let cutBoth = 0
let worst = { d: 0 }
for (let i = 0; i < a.length; i++) {
  if (a[i] === null || b[i] === null) continue
  if (a[i] < 0) cutA++
  if (b[i] < 0) cutB++
  if (a[i] < 0 && b[i] < 0) cutBoth++
  if (a[i] < 0 || b[i] < 0) continue
  n++
  const d = Math.abs(a[i] - b[i])
  if (d === 0) same++
  if (d <= 1) close++
  if (d > worst.d) worst = { d, i, a: a[i], b: b[i] }
}
console.log(`\ndetours: ${n} bridges with one in both; identical ${pct(same, n)}, within 1 min ${pct(close, n)}; largest ${worst.d} min (bridge ${worst.i}: ${worst.a} vs ${worst.b})`)
console.log(`  no route within the cap: ${cutA} vs ${cutB}, ${cutBoth} in both`)
