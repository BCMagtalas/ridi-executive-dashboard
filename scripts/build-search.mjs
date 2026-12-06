// Builds public/infra/search.json, the name index behind the map search, from the
// layer files that scripts/build-infra.mjs writes. Run it after build-infra.
//
// Usage: node scripts/build-search.mjs

import { readFileSync, writeFileSync } from 'node:fs'
import { regionOf } from './regions.mjs'

const layers = JSON.parse(readFileSync('src/data/infra-layers.json', 'utf8')).layers.map((l) => l.id)
const items = []
for (const [li, id] of layers.entries()) {
  const fc = JSON.parse(readFileSync(`public/infra/${id}.geojson`, 'utf8'))
  const seen = new Set()
  for (const f of fc.features) {
    const name = f.properties.name
    if (!name) continue
    const g = f.geometry
    let pt
    if (g.type === 'Point') pt = g.coordinates
    else {
      const line = g.type === 'LineString' ? g.coordinates : g.coordinates[0]
      pt = line[Math.floor(line.length / 2)]
    }
    const r = f.properties.r ?? regionOf(pt)
    // A road or line is split into many pieces; keep one entry per name and region
    const key = `${name}|${r}`
    if (g.type !== 'Point' && seen.has(key)) continue
    seen.add(key)
    items.push([name, li, Math.round(pt[0] * 1e4) / 1e4, Math.round(pt[1] * 1e4) / 1e4, r ?? ''])
  }
}
items.sort((a, b) => a[0].localeCompare(b[0]))
writeFileSync('public/infra/search.json', JSON.stringify({ layers, items }))
console.log(`${items.length} named features`)
