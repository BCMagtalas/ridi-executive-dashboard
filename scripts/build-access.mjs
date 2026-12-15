// Straight-line access: the distance from every populated grid cell to the nearest facility of each
// kind, and to the nearest all-season road (the Rural Access Index), by Whitebox's near tool
// (geolibre-wasm, the engine GeoLibre runs). The dashboard's Access tab and the GeoLibre gap layers
// read these instead of measuring their own.
//
// Distances are planar in the cell's UTM zone (50N west of 120°E, 51N to 126°E, 52N east of that),
// within 0.1% of the great-circle distance; to lines (power lines, roads) they are to the line
// itself. Roads are simplified to about 55 m first (Douglas-Peucker), which moves a distance by at
// most that.
//
// Usage:
//   node --max-old-space-size=12000 scripts/build-access.mjs <roads.geojsonl> [target ...] [--out=path]
// With targets, only those are rebuilt and the rest of the file is kept.
//
// roads.geojsonl as for build-travel.mjs. Reads public/infra/population.json and the facility
// layers. Writes public/infra/access.json: per target, hundredths of a km per cell as Uint16 in
// base64 (65535 where nothing lies within 600 km).

import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { cellToLatLng } from 'h3-js'
import { ALL_SEASON } from './road-graph.mjs'
import { isScheduled } from './scheduled-airports.mjs'
import { initTools, runTool } from '../node_modules/geolibre-wasm/tools.mjs'
const INFRA = process.env.INFRA_DIR ?? 'public/infra'

const args = process.argv.slice(2)
const [roadsPath, ...only] = args.filter((a) => !a.startsWith('--'))
const outPath = args.find((a) => a.startsWith('--out='))?.slice(6) ?? `${INFRA}/access.json`
if (!roadsPath) throw new Error('usage: node scripts/build-access.mjs roads.geojsonl [--out=path]')
const MAX_KM = 600
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))

// The straight-line targets of src/lib/access.ts (ACCESS_TARGETS), and the all-season road
const TARGETS = [
  { id: 'hospitals', layers: ['hospitals'] },
  { id: 'health', layers: ['hospitals', 'health_centres'] },
  { id: 'schools', layers: ['schools'] },
  { id: 'universities', layers: ['universities'] },
  { id: 'ports', layers: ['ports'] },
  { id: 'airports', layers: ['airports'], keep: isScheduled },
  { id: 'town_centres', layers: ['town_halls'], kinds: ['Municipal hall', 'City hall', 'Provincial capitol'] },
  { id: 'fire_stations', layers: ['fire_stations'] },
  { id: 'substations', layers: ['substations'] },
  { id: 'grid', line: 'power_lines', minKv: 69 },
  { id: 'grid230', line: 'power_lines', minKv: 230 },
  { id: 'grid500', line: 'power_lines', minKv: 500 },
  { id: 'water_works', layers: ['water_works'] },
  { id: 'telecom', layers: ['telecom'] },
  { id: 'road', roads: true },
]

// Cells
const POP = json(`${INFRA}/population.json`)
const M = POP.h3.length
const cells = POP.h3.map((h) => {
  const [la, lo] = cellToLatLng(h)
  return [lo, la]
})
const ZONES = [
  { epsg: 32650, test: (x) => x < 120 },
  { epsg: 32651, test: (x) => x >= 120 && x < 126 },
  { epsg: 32652, test: (x) => x >= 126 },
]

// Features of each target, as GeoJSON geometries in WGS 84
function features(T) {
  if (T.layers) {
    const out = []
    for (const id of T.layers)
      for (const f of json(`${INFRA}/${id}.geojson`).features) {
        if (f.geometry?.type !== 'Point') continue
        if (T.kinds && !T.kinds.includes(f.properties.kind)) continue
        if (T.keep && !T.keep(f.properties)) continue
        out.push(f.geometry)
      }
    return out
  }
  if (T.line)
    return json(`${INFRA}/${T.line}.geojson`).features.filter((f) => {
      const kv = Number(f.properties?.kv)
      // As the app: untagged voltage counts as 69 kV and up only
      return f.geometry && !(T.minKv && (kv ? kv < T.minKv : T.minKv > 69))
    }).map((f) => f.geometry)
  return null
}

// All-season roads from the network export, simplified
function dp(pts, eps) {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ax, ay] = pts[a]
    const [bx, by] = pts[b]
    const dx = bx - ax
    const dy = by - ay
    const L = dx * dx + dy * dy
    let best = -1
    let bi = -1
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i]
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0
      const d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
      if (d > best) {
        best = d
        bi = i
      }
    }
    if (best > eps * eps) {
      keep[bi] = 1
      stack.push([a, bi], [bi, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}
async function roadLines() {
  const out = []
  const rl = createInterface({ input: createReadStream(roadsPath), crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line) continue
    const f = JSON.parse(line)
    if (!ALL_SEASON.has(f.properties.h) || !f.geometry) continue
    const parts = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates]
    for (const p of parts) {
      const s = dp(p, 0.0005).map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5])
      if (s.length >= 2) out.push({ type: 'LineString', coordinates: s })
    }
  }
  return out
}

// Whitebox
await initTools(readFileSync('node_modules/geolibre-wasm/geolibre-cli.wasm'))
const enc = (s) => new TextEncoder().encode(s)
async function wb(tool, a, input) {
  const r = await runTool(tool, { args: a, input })
  if (r.exitCode !== 0) throw new Error(`${tool}: ${r.stdout.slice(-3).join(' ').slice(0, 500)}`)
  return r.files
}
/** A layer in a UTM zone, as shapefile files named n.* (Whitebox writes GeoJSON back in WGS 84) */
async function project(geoms, epsg, n, props = () => ({})) {
  const fc = `{"type":"FeatureCollection","features":[${geoms.map((g, i) => JSON.stringify({ type: 'Feature', properties: props(i), geometry: g })).join(',')}]}`
  return wb('reproject_vector', ['--input=/work/i.geojson', `--epsg=${epsg}`, `--output=/work/${n}.shp`], { 'i.geojson': enc(fc) })
}

const prev = only.length ? (() => { try { return json(outPath) } catch { return null } })() : null
const out = prev ?? { unit: 'hundredths of a km', maxKm: MAX_KM, engine: 'Whitebox near (geolibre-wasm), UTM zones 50N to 52N', targets: {}, counts: {} }
for (const T of TARGETS) {
  if (only.length && !only.includes(T.id)) continue
  const t0 = Date.now()
  const geoms = T.roads ? await roadLines() : features(T)
  const dist = new Uint16Array(M).fill(65535)
  for (const Z of ZONES) {
    const idx = []
    for (let i = 0; i < M; i++) if (Z.test(cells[i][0])) idx.push(i)
    if (!idx.length || !geoms.length) continue
    const F = await project(geoms, Z.epsg, 'f')
    const P = await project(
      idx.map((i) => ({ type: 'Point', coordinates: cells[i] })),
      Z.epsg,
      'p',
      (k) => ({ k }),
    )
    const files = await wb('near', ['--input=/work/p.shp', '--near=/work/f.shp', `--max_distance=${MAX_KM * 1000}`, '--output=/work/o.geojson'], { ...P, ...F })
    const res = JSON.parse(new TextDecoder().decode(files['o.geojson'])).features
    if (res.length !== idx.length) throw new Error(`${T.id}: near returned ${res.length} of ${idx.length}`)
    for (const f of res) {
      const { k, NEAR_FID, NEAR_DIST } = f.properties
      if (NEAR_FID != null && NEAR_FID >= 0 && typeof NEAR_DIST === 'number' && NEAR_DIST <= MAX_KM * 1000) dist[idx[k]] = Math.min(65534, Math.round(NEAR_DIST / 10))
    }
  }
  out.targets[T.id] = Buffer.from(dist.buffer).toString('base64')
  out.counts[T.id] = geoms.length
  console.log(`${T.id}: ${geoms.length} features, ${((Date.now() - t0) / 1000).toFixed(1)} s`)
}
writeFileSync(outPath, JSON.stringify(out))
console.log(`Wrote ${outPath} (${(JSON.stringify(out).length / 1e6).toFixed(1)} MB)`)
