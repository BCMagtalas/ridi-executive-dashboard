// Travel time by road and ferry from every populated grid cell to the nearest facility of
// each kind, and the distance from each cell to an all-season road (Rural Access Index).
//
// Usage:
//   node --max-old-space-size=16000 scripts/build-travel.mjs <roads.geojsonl> [--engine=dijkstra] [--out=path] [--only=id,...]
//
// roads.geojsonl is the drivable network and ferry routes from the same OpenStreetMap extract
// as build-infra.mjs, one feature per line with the road class in h ('ferry' for ferry routes):
//
//   ogr2ogr -f GeoJSONSeq -lco COORDINATE_PRECISION=7 roads.geojsonl osm.gpkg -dialect SQLite -sql \
//     "SELECT highway AS h, geom FROM lines WHERE highway IN ('motorway','trunk','primary','secondary',
//      'tertiary','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link',
//      'unclassified','residential','living_street','track','road','busway')
//      UNION ALL SELECT 'ferry' AS h, geom FROM lines WHERE route = 'ferry'"
//
// Reads public/infra/population.json and the facility layers in public/infra/.
// Writes public/infra/travel.json: minutes per grid cell for each target (65535 where nothing is
// reached within the cap), and tenths of a km per cell to the nearest all-season road.
//
// The network model is in road-graph.mjs. Cells and facilities walk to it in a straight line, and
// walking straight to a facility counts when it is quicker.
//
// The routing is Whitebox's network service area tool (travel-whitebox.mjs), the engine GeoLibre
// runs, so the times are the ones a GeoLibre model gives; about 50 minutes. --engine=dijkstra uses
// road-graph.mjs's own multi-source Dijkstra instead, the same times to the minute in about three
// minutes: write it with --out=public/infra/travel-dijkstra.json and run scripts/compare-travel.mjs
// to check the two still agree.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { cellToLatLng } from 'h3-js'
import { CAP, FERRY, FERRY_WAIT, Grid, SPEED, WALK, loadGraph, makeDijkstra } from './road-graph.mjs'
import { isScheduled } from './scheduled-airports.mjs'
import { ENGINE, routeWhitebox } from './travel-whitebox.mjs'
const INFRA = process.env.INFRA_DIR ?? 'public/infra'

const TARGETS = [
  { id: 'hospitals', layers: ['hospitals'] },
  { id: 'health', layers: ['hospitals', 'health_centres'] },
  { id: 'schools', layers: ['schools'] },
  { id: 'universities', layers: ['universities'] },
  { id: 'ports', layers: ['ports'] },
  { id: 'airports', layers: ['airports'] },
  // Only airports with scheduled passenger flights (scheduled-airports.mjs), for airport reach
  { id: 'airports_scheduled', layers: ['airports'], keep: isScheduled },
  { id: 'fire_stations', layers: ['fire_stations'] },
  { id: 'town_centres', layers: ['town_halls'], kinds: ['Municipal hall', 'City hall', 'Provincial capitol'] },
]

const args = process.argv.slice(2)
const path = args.find((a) => !a.startsWith('--'))
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const engine = opt('engine', 'whitebox')
const outPath = opt('out', `${INFRA}/travel.json`)
// --only=a,b computes just those targets and merges them into the existing output, leaving the others as they are
const only = opt('only', '').split(',').filter(Boolean)
if (!path || !['whitebox', 'dijkstra'].includes(engine)) throw new Error('usage: node scripts/build-travel.mjs roads.geojsonl [--engine=whitebox|dijkstra] [--out=path]')

// 1. The road graph (road-graph.mjs)
const g = await loadGraph(path, { allSeason: true })
const { snaps } = g

// 2. Grid cells and their nearest road node
const POP = JSON.parse(readFileSync(`${INFRA}/population.json`, 'utf8'))
const M = POP.h3.length
const cLon = new Float64Array(M)
const cLat = new Float64Array(M)
POP.h3.forEach((h, i) => {
  const [la, lo] = cellToLatLng(h)
  cLon[i] = lo
  cLat[i] = la
})
const cSnap = []
const road = new Uint16Array(M)
const allSeason = new Grid(g.allSeason.lon, g.allSeason.lat)
for (let i = 0; i < M; i++) {
  cSnap.push(snaps(cLon[i], cLat[i]))
  const r = allSeason.nearest(cLon[i], cLat[i], 60)
  road[i] = r.i < 0 ? 65535 : Math.min(65534, Math.round(r.d * 10))
}

// 3. Minutes over the network from every cell to the nearest facility of each kind
const targets = TARGETS.filter((T) => !only.length || only.includes(T.id)).map((T) => {
  const pts = []
  for (const id of T.layers)
    for (const f of JSON.parse(readFileSync(`${INFRA}/${id}.geojson`, 'utf8')).features) {
      if (T.kinds && !T.kinds.includes(f.properties.kind)) continue
      if (T.keep && !T.keep(f.properties)) continue
      pts.push(f.geometry.coordinates)
    }
  return { id: T.id, pts }
})
const out = { cap: CAP, walk: WALK, ferry: FERRY, ferryWait: FERRY_WAIT, speeds: SPEED, engine: engine === 'whitebox' ? ENGINE : 'Dijkstra (road-graph.mjs)', targets: {}, counts: {} }

// 4. Walking straight there counts when it is quicker, within an hour's walk
const finish = (id, t, origins) => {
  const T = targets.find((x) => x.id === id)
  const fac = new Grid(Float64Array.from(T.pts, (p) => p[0]), Float64Array.from(T.pts, (p) => p[1]))
  const minutes = new Uint16Array(M)
  let reached = 0
  for (let i = 0; i < M; i++) {
    let v = t[i]
    const w = fac.nearest(cLon[i], cLat[i], WALK)
    if (w.i >= 0) v = Math.min(v, (w.d / WALK) * 60)
    minutes[i] = v <= CAP ? Math.round(v) : 65535
    if (v <= CAP) reached++
  }
  out.targets[id] = Buffer.from(minutes.buffer).toString('base64')
  out.counts[id] = T.pts.length
  console.log(`${id}: ${((Date.now() - t0) / 60000).toFixed(1)} min`)
  t0 = Date.now()
  console.log(`  ${T.pts.length} facilities, ${origins} on the network; ${reached} of ${M} cells within ${CAP} min`)
}

let t0 = Date.now()
if (engine === 'whitebox') {
  const cells = Array.from(cLon, (x, i) => [x, cLat[i]])
  await routeWhitebox(g, cells, cSnap, targets, finish)
} else {
  const { dist, run: dijkstra } = makeDijkstra(g)
  for (const T of targets) {
    const sources = []
    let onNet = 0
    for (const [x, y] of T.pts) {
      const s = snaps(x, y)
      if (s.length) onNet++
      sources.push(...s)
    }
    dijkstra(sources)
    const t = new Float64Array(M)
    for (let i = 0; i < M; i++) {
      let v = Infinity
      for (const [n, w] of cSnap[i]) v = Math.min(v, w + dist[n])
      t[i] = v
    }
    finish(T.id, t, onNet)
  }
}
out.road = Buffer.from(road.buffer).toString('base64')
if (only.length && existsSync(outPath)) {
  const prev = JSON.parse(readFileSync(outPath, 'utf8'))
  Object.assign(prev.targets, out.targets)
  Object.assign(prev.counts, out.counts)
  Object.assign(out, prev)
}
writeFileSync(outPath, JSON.stringify(out))
console.log(`Wrote ${outPath} (${(JSON.stringify(out).length / 1e6).toFixed(1)} MB)`)
