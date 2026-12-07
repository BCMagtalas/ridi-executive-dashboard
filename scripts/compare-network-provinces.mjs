// Compares two sets of province network summaries (public/network/<slug>/summary.json, or a folder
// of <slug>.json copies of them): what each province holds (cells, people, town halls, hospitals,
// road km and the km closed by flood and landslide) and the figures the GeoLibre rankings sort by.
//
// Usage: node scripts/compare-network-provinces.mjs <dir a> [dir b]
//   (b defaults to public/network)

import { existsSync, readdirSync, readFileSync } from 'node:fs'

const [a, b = 'public/network'] = process.argv.slice(2)
if (!a) throw new Error('usage: node scripts/compare-network-provinces.mjs dirA [dirB]')
const read = (dir, slug) => {
  for (const p of [`${dir}/${slug}.json`, `${dir}/${slug}/summary.json`]) if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'))
  return null
}
const slugs = [...new Set(readdirSync(a).map((f) => f.replace(/\.json$/, '')))].filter((s) => read(a, s) && read(b, s)).sort()

const FIELDS = {
  cells: (s) => s.cells,
  people: (s) => s.people,
  towns: (s) => s.towns,
  hospitals: (s) => s.hospitals,
  hospitalsInside: (s) => s.hospitalsInside,
  roadKm: (s) => s.roads?.km,
  floodKm: (s) => s.roads?.floodKm,
  landslideKm: (s) => s.roads?.landslideKm,
  withinOpen: (s) => s.within?.open,
  withinFlood: (s) => s.within?.flood,
  withinSlide: (s) => s.within?.slide,
  lostFlood: (s) => s.lost?.flood,
  lostSlide: (s) => s.lost?.slide,
}
const pct = (s, k) => (s.people ? (s.within?.[k] / s.people) * 100 : 0)
console.log(`${slugs.length} provinces in both`)
for (const [name, f] of Object.entries(FIELDS)) {
  let same = 0
  const diffs = []
  for (const slug of slugs) {
    const x = f(read(a, slug))
    const y = f(read(b, slug))
    if (x === y) same++
    else diffs.push({ slug, x, y, rel: Math.abs((y ?? 0) - (x ?? 0)) / Math.max(1, Math.abs(x ?? 0)) })
  }
  diffs.sort((p, q) => q.rel - p.rel)
  const tot = (d) => slugs.reduce((t, s) => t + (f(read(d, s)) ?? 0), 0)
  console.log(`${name.padEnd(16)} ${same}/${slugs.length} same; total ${Math.round(tot(a) * 10) / 10} vs ${Math.round(tot(b) * 10) / 10}${diffs.length ? `; largest ${diffs.slice(0, 3).map((d) => `${d.slug} ${d.x} vs ${d.y}`).join(', ')}` : ''}`)
}

// The GeoLibre rankings (build-geolibre.mjs, w-prov-flood and w-prov-beyond, top 15): people who
// lose 30-minute access when flood roads close, and the share beyond 30 minutes
const rank = (dir, key) => [...slugs].sort((p, q) => key(read(dir, q)) - key(read(dir, p)))
for (const [label, key] of [
  ['flood loss', (s) => (s.within?.open ?? 0) - (s.within?.flood ?? 0)],
  ['beyond 30 min', (s) => 100 - pct(s, 'open')],
]) {
  const ra = rank(a, key)
  const rb = rank(b, key)
  const top = (r) => new Set(r.slice(0, 15))
  const ta = top(ra)
  const overlap = [...top(rb)].filter((s) => ta.has(s)).length
  const moved = slugs.filter((s) => ra.indexOf(s) !== rb.indexOf(s)).length
  console.log(`ranking by ${label}: top 15 overlap ${overlap}/15, ${moved} of ${slugs.length} provinces change rank; top 5 ${ra.slice(0, 5).join(', ')} | ${rb.slice(0, 5).join(', ')}`)
}
