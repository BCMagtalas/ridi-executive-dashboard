// Compares two hazard summaries (build-hazards.mjs --out=<dir>) figure by figure, and their class
// images byte by byte.
//
// Usage: node scripts/compare-hazards.mjs <dir a> <dir b>
//   (a dir holds hazard-summary.json and the <hazard>.png images; src/data and public/hazards for
//   the dashboard's own: pass "live")

import { existsSync, readFileSync } from 'node:fs'

const [a, b] = process.argv.slice(2)
if (!a || !b) throw new Error('usage: node scripts/compare-hazards.mjs dirA dirB')
const summary = (d) => JSON.parse(readFileSync(d === 'live' ? 'src/data/hazard-summary.json' : `${d}/hazard-summary.json`, 'utf8'))
const image = (d, id) => {
  const p = d === 'live' ? `public/hazards/${id}.png` : `${d}/${id}.png`
  return existsSync(p) ? readFileSync(p) : null
}
const A = summary(a)
const B = summary(b)
console.log(`${a} (${A.engine ?? 'build-hazards.mjs'}) against ${b} (${B.engine ?? 'build-hazards.mjs'})`)
for (const id of ['river', 'coast', 'landslide', 'wind']) {
  const x = image(a, id)
  const y = image(b, id)
  console.log(`  ${id}.png ${x && y ? (x.equals(y) ? 'identical' : 'DIFFERENT') : 'missing'}`)
}

let n = 0
let same = 0
const diffs = []
for (const code of Object.keys(A.regions)) {
  const ra = A.regions[code]
  const rb = B.regions[code]
  for (const part of Object.keys(ra)) {
    if (part === 'windMean') {
      n++
      if (ra.windMean === rb.windMean) same++
      else diffs.push({ code, part, key: '', a: ra.windMean, b: rb.windMean })
      continue
    }
    for (const key of Object.keys(ra[part])) {
      n++
      const va = ra[part][key]
      const vb = rb[part][key]
      if (va === vb) same++
      else diffs.push({ code, part, key, a: va, b: vb, rel: Math.abs(va - vb) / Math.max(1, Math.abs(va)) })
    }
  }
}
console.log(`\n${same} of ${n} figures identical`)
const byPart = {}
for (const d of diffs) (byPart[d.part] ??= []).push(d)
for (const [part, ds] of Object.entries(byPart)) {
  ds.sort((p, q) => (q.rel ?? 0) - (p.rel ?? 0))
  console.log(`  ${part}: ${ds.length} differ; largest ${ds
    .slice(0, 4)
    .map((d) => `${d.code} ${d.key} ${d.a} vs ${d.b}`)
    .join(', ')}`)
}
const pct = (s, part) => (s.total.pop ? ((s[part].pop / s.total.pop) * 100).toFixed(2) : '-')
console.log('\nnational, share of people exposed:')
for (const part of ['river', 'coast', 'landslide', 'wind', 'fault']) console.log(`  ${part}: ${pct(A.regions.PH, part)}% vs ${pct(B.regions.PH, part)}%`)
