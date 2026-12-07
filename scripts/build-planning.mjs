// Planning analyses on the road and ferry network, for the GeoLibre project:
//
//   1. Hospital catchments: every populated cell assigned to the hospital it reaches first by road
//      and ferry, dissolved into one area per hospital, with the people each serves.
//   2. Sites for new hospitals (location-allocation, maximal coverage): municipal and city halls
//      more than 30 minutes from a hospital, picked one at a time so each brings the most people
//      not yet within 30 minutes of any hospital, existing or picked.
//   3. Facilities in hazard zones: hospitals, health centres, schools, evacuation centres, fire and
//      police stations and town halls on the hazard classes counted as exposed.
//   4. Double burden: populated cells more than 30 minutes from a hospital that are also exposed
//      to river or coastal flooding or high landslide susceptibility.
//
// Usage:
//   node --max-old-space-size=16000 scripts/build-planning.mjs <roads.geojsonl> [--engine=dijkstra] [--out=dir]
//
// roads.geojsonl as for build-travel.mjs. Reads public/infra/ (population, travel, facilities),
// public/hazards/*.png and faults.geojson (from build-hazards.mjs). Writes public/geolibre/:
// catchments.geojson, hospital-load.geojson, new-hospital-sites.geojson,
// facilities-exposed.geojson, double-burden.geojson and src/data/planning-summary.json.
//
// The routing (catchments and coverage) is Whitebox's network service area tool
// (whitebox-network.mjs), the engine GeoLibre runs, and so are the hazard flags
// (hazards-whitebox.mjs: the class under each point, and the distance to the faults). --engine=dijkstra uses this script's own
// search instead; with --out=<dir> both write there (planning-summary.json too) for
// scripts/compare-planning.mjs.

import { readFileSync, writeFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { cellToBoundary, cellToLatLng, cellsToMultiPolygon } from 'h3-js'
import { CAP, Grid, WALK, loadGraph } from './road-graph.mjs'
import { ENGINE, keyOf } from './travel-whitebox.mjs'
import { facilityTree, fromOne, wbNetwork } from './whitebox-network.mjs'
import { classAsc, nearFaults, sample } from './hazards-whitebox.mjs'

const args = process.argv.slice(2)
const path = args.find((a) => !a.startsWith('--'))
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const engine = opt('engine', 'whitebox')
const outDir = opt('out', null)
if (!path || !['whitebox', 'dijkstra'].includes(engine)) throw new Error('usage: node scripts/build-planning.mjs roads.geojsonl [--engine=whitebox|dijkstra] [--out=dir]')
const LIMIT = 30 // minutes: the planning threshold used throughout the dashboard
const SITES = 40 // new hospital sites to pick
const r4 = (v) => Math.round(v * 1e4) / 1e4
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const points = (id) => json(`public/infra/${id}.geojson`).features.filter((f) => f.geometry?.type === 'Point')

// Cells: centre, people, region, and minutes to the nearest hospital from build-travel
const POP = json('public/infra/population.json')
const M = POP.h3.length
const cLon = new Float64Array(M)
const cLat = new Float64Array(M)
POP.h3.forEach((h, i) => {
  const [la, lo] = cellToLatLng(h)
  cLon[i] = lo
  cLat[i] = la
})
const region = (i) => POP.regions[POP.r[i]]
const TRAVEL = json('public/infra/travel.json')
const minutesOf = (id) => {
  const b = Buffer.from(TRAVEL.targets[id], 'base64')
  return new Uint16Array(b.buffer, b.byteOffset, b.length / 2)
}
const hospMin = minutesOf('hospitals')
const far = (i) => hospMin[i] > LIMIT // 65535 (no route) counts as far
const totalFar = POP.pop.reduce((s, p, i) => s + (far(i) ? p : 0), 0)
console.log(`${M} cells; ${totalFar.toLocaleString()} people more than ${LIMIT} min from a hospital`)

// ---- Hazards: the class grids from build-hazards.mjs, decoded from their palette PNGs
const DEFS = json('src/data/hazard-defs.json')
const { x0, y1, res } = DEFS.grid
function readPng(file) {
  const b = readFileSync(file)
  let o = 8
  let w = 0
  let h = 0
  const idat = []
  while (o < b.length) {
    const len = b.readUInt32BE(o)
    const type = b.toString('ascii', o + 4, o + 8)
    const data = b.subarray(o + 8, o + 8 + len)
    if (type === 'IHDR') {
      w = data.readUInt32BE(0)
      h = data.readUInt32BE(4)
    } else if (type === 'IDAT') idat.push(data)
    o += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const out = new Uint8Array(w * h)
  // Written with filter 0 on every row (build-hazards.mjs), so each row is the byte values as they are
  for (let y = 0; y < h; y++) out.set(raw.subarray(y * (w + 1) + 1, y * (w + 1) + 1 + w), y * w)
  return { w, h, cls: out }
}
const HZ = ['river', 'coast', 'landslide', 'wind']
const grids = Object.fromEntries(HZ.map((id) => [id, readPng(`public/hazards/${id}.png`)]))
const from = Object.fromEntries(DEFS.hazards.map((h) => [h.id, h.from]))
const MR = 6378137
const cellOf = (lon, lat, w, h) => {
  const mx = (lon * Math.PI * MR) / 180
  const my = MR * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
  const cx = Math.floor((mx - x0) / res)
  const cy = Math.floor((y1 - my) / res)
  return cx < 0 || cy < 0 || cx >= w || cy >= h ? -1 : cy * w + cx
}
// Active faults: vertices every ~200 m, for a distance lookup
const fx = []
const fy = []
for (const f of json('public/hazards/faults.geojson').features) {
  const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates
  for (const line of lines)
    for (let k = 1; k < line.length; k++) {
      const [ax, ay] = line[k - 1]
      const [bx, by] = line[k]
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.002))
      for (let s = 0; s <= n; s++) {
        fx.push(ax + ((bx - ax) * s) / n)
        fy.push(ay + ((by - ay) * s) / n)
      }
    }
}
const faultGrid = new Grid(Float64Array.from(fx), Float64Array.from(fy))
/** Exposure flags at a point, by the same rules as the dashboard's hazard figures */
const hazardsHere = (lon, lat) => {
  const out = {}
  for (const id of HZ) {
    const g = grids[id]
    const c = cellOf(lon, lat, g.w, g.h)
    out[id] = c >= 0 && g.cls[c] >= from[id] ? 1 : 0
  }
  out.fault = faultGrid.nearest(lon, lat, DEFS.faultKm).i >= 0 ? 1 : 0
  return out
}
// With Whitebox, the flags of every point the analyses ask about, worked out at once beforehand
const flagCache = new Map()
const hazardsAt = (lon, lat) => {
  if (engine !== 'whitebox') return hazardsHere(lon, lat)
  const h = flagCache.get(`${lon},${lat}`)
  if (!h) throw new Error(`no hazard flags for ${lon},${lat}`)
  return h
}
async function prepareHazards(pts) {
  const uniq = [...new Map(pts.map(([x, y]) => [`${x},${y}`, [x, y]])).values()]
  const lon = Float64Array.from(uniq, (p) => p[0])
  const lat = Float64Array.from(uniq, (p) => p[1])
  // The class grids as ASCII grids on the hazard grid, for Whitebox to read
  const rasters = {}
  for (const id of HZ) rasters[`${id}.asc`] = classAsc(grids[id].cls, grids[id].w, grids[id].h, x0, y1, res)
  const mx = Float64Array.from(lon, (v) => (v * Math.PI * MR) / 180)
  const my = Float64Array.from(lat, (v) => MR * Math.log(Math.tan(Math.PI / 4 + (v * Math.PI) / 360)))
  const vals = await sample(rasters, mx, my)
  const fault = await nearFaults(json('public/hazards/faults.geojson'), lon, lat, DEFS.faultKm)
  uniq.forEach(([x, y], i) => {
    const out = {}
    HZ.forEach((id, k) => (out[id] = vals[k][i] >= from[id] ? 1 : 0))
    out.fault = fault[i]
    flagCache.set(`${x},${y}`, out)
  })
  console.log(`hazard flags for ${uniq.length} points (Whitebox)`)
}

// ---- The network
const g = await loadGraph(path)
const { snaps, N, deg, adj, adjW } = g
const cSnap = Array.from({ length: M }, (_, i) => snaps(cLon[i], cLat[i]))
const hospitals = points('hospitals')
const halls = points('town_halls').filter((f) => ['Municipal hall', 'City hall'].includes(f.properties.kind))
const asFac = (f) => ({ x: f.geometry.coordinates[0], y: f.geometry.coordinates[1], s: snaps(...f.geometry.coordinates) })
const hospFac = hospitals.map(asFac)
const hallFac = halls.map(asFac)
const net = engine === 'whitebox' ? wbNetwork(g, null, [cSnap, hospFac.map((f) => f.s), hallFac.map((f) => f.s)]) : null
const KINDS = [
  ['hospitals', 'Hospital'],
  ['health_centres', 'Health centre'],
  ['schools', 'School'],
  ['evacuation', 'Evacuation centre'],
  ['fire_stations', 'Fire station'],
  ['police', 'Police station'],
  ['town_halls', 'Town or city hall'],
]
if (engine === 'whitebox') {
  const pts = [...hospitals, ...halls].map((f) => f.geometry.coordinates)
  for (const [id] of KINDS) for (const f of points(id)) pts.push(f.geometry.coordinates)
  for (let i = 0; i < M; i++) if (far(i) && POP.pop[i] > 0) pts.push([cLon[i], cLat[i]])
  await prepareHazards(pts)
}

/** Multi-source Dijkstra up to cap minutes; each node also gets the label of the source it came from */
const dist = new Float32Array(N)
const lab = new Int32Array(N)
const heapN = new Int32Array(adj.length + N)
const heapD = new Float32Array(adj.length + N)
const touched = []
function dijkstra(sources, cap = CAP, labels = false) {
  for (const n of touched) dist[n] = Infinity
  touched.length = 0
  let size = 0
  const push = (n, d) => {
    let i = size++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heapD[p] <= d) break
      heapN[i] = heapN[p]
      heapD[i] = heapD[p]
      i = p
    }
    heapN[i] = n
    heapD[i] = d
  }
  const pop = () => {
    const top = heapN[0]
    const n = heapN[--size]
    const d = heapD[size]
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= size) break
      if (c + 1 < size && heapD[c + 1] < heapD[c]) c++
      if (heapD[c] >= d) break
      heapN[i] = heapN[c]
      heapD[i] = heapD[c]
      i = c
    }
    heapN[i] = n
    heapD[i] = d
    return top
  }
  for (const [n, d, l] of sources)
    if (d < dist[n]) {
      if (dist[n] === Infinity) touched.push(n)
      dist[n] = d
      if (labels) lab[n] = l
      push(n, d)
    }
  while (size) {
    const d0 = heapD[0]
    const u = pop()
    if (d0 > dist[u]) continue
    if (d0 > cap) break
    for (let k = deg[u]; k < deg[u + 1]; k++) {
      const v = adj[k]
      const d = d0 + adjW[k]
      if (d < dist[v]) {
        if (dist[v] === Infinity) touched.push(v)
        dist[v] = d
        if (labels) lab[v] = lab[u]
        push(v, d)
      }
    }
  }
}
dist.fill(Infinity)

// ---- 1. Hospital catchments
console.time('catchments')
let nodeDist = dist
let nodeLab = lab
if (net) {
  const tree = await facilityTree(net, hospFac, CAP)
  nodeDist = tree.dist
  nodeLab = tree.label
} else {
  const hSources = []
  hospFac.forEach((f, j) => {
    for (const [n, d] of f.s) hSources.push([n, d, j])
  })
  dijkstra(hSources, CAP, true)
}
const hGrid = new Grid(Float64Array.from(hospitals, (f) => f.geometry.coordinates[0]), Float64Array.from(hospitals, (f) => f.geometry.coordinates[1]))
const cellHosp = new Int32Array(M).fill(-1)
const cellMin = new Float32Array(M).fill(Infinity)
for (let i = 0; i < M; i++) {
  for (const [n, w] of cSnap[i])
    if (w + nodeDist[n] < cellMin[i]) {
      cellMin[i] = w + nodeDist[n]
      cellHosp[i] = nodeLab[n]
    }
  const walk = hGrid.nearest(cLon[i], cLat[i], WALK)
  if (walk.i >= 0 && (walk.d / WALK) * 60 < cellMin[i]) {
    cellMin[i] = (walk.d / WALK) * 60
    cellHosp[i] = walk.i
  }
  if (cellMin[i] > CAP) cellHosp[i] = -1
}
console.timeEnd('catchments')
const load = hospitals.map(() => ({ cells: [], people: 0, far: 0, minSum: 0 }))
for (let i = 0; i < M; i++) {
  const j = cellHosp[i]
  if (j < 0) continue
  const L = load[j]
  L.cells.push(POP.h3[i])
  L.people += POP.pop[i]
  L.minSum += cellMin[i] * POP.pop[i]
  if (cellMin[i] > LIMIT) L.far += POP.pop[i]
}
const catchments = []
const hospitalLoad = []
hospitals.forEach((f, j) => {
  const L = load[j]
  const [lon, lat] = f.geometry.coordinates
  const props = {
    hospital: f.properties.name || 'Unnamed hospital',
    region: f.properties.r,
    people: Math.round(L.people),
    people_over_30: Math.round(L.far),
    mean_min: L.people ? Math.round(L.minSum / L.people) : 0,
    cells: L.cells.length,
  }
  hospitalLoad.push({ type: 'Feature', properties: { ...props, ...hazardsAt(lon, lat) }, geometry: { type: 'Point', coordinates: [r4(lon), r4(lat)] } })
  if (!L.cells.length) return
  const mp = cellsToMultiPolygon(L.cells, true).map((poly) => poly.map((ring) => ring.map(([x, y]) => [r4(x), r4(y)])))
  catchments.push({ type: 'Feature', properties: props, geometry: { type: 'MultiPolygon', coordinates: mp } })
})
const noRoute = POP.pop.reduce((s, p, i) => s + (cellHosp[i] < 0 ? p : 0), 0)
console.log(`${catchments.length} catchments; ${Math.round(noRoute).toLocaleString()} people with no road or ferry route to a hospital`)

// ---- 2. Sites for new hospitals: greedy maximal coverage from municipal and city halls
const farCells = []
for (let i = 0; i < M; i++) if (far(i) && POP.pop[i] > 0) farCells.push(i)
// Each far cell's road entry points, inverted: node -> [cell, walk minutes]
const entry = new Map()
for (const i of farCells)
  for (const [n, w] of cSnap[i]) {
    let a = entry.get(n)
    if (!a) entry.set(n, (a = []))
    a.push(i, w)
  }
// The same by point, for Whitebox's minutes (which come by point)
const entryAt = new Map()
if (net)
  for (const [n, a] of entry) {
    const k = keyOf(...net.pt(n))
    entryAt.set(k, (entryAt.get(k) ?? []).concat(a))
  }
const candidates = []
console.time('coverage')
for (let h = 0; h < halls.length; h++) {
  const f = halls[h]
  const [lon, lat] = f.geometry.coordinates
  const s = hallFac[h].s
  if (!s.length) continue
  const covered = new Set()
  const cover = (a, d) => {
    if (!a || d > LIMIT) return
    for (let k = 0; k < a.length; k += 2) if (d + a[k + 1] <= LIMIT) covered.add(a[k])
  }
  if (net) for (const [k, d] of await fromOne(net, hallFac[h], LIMIT)) cover(entryAt.get(k), d)
  else {
    dijkstra(s.map(([n, d]) => [n, d, 0]), LIMIT)
    for (const n of touched) cover(entry.get(n), dist[n])
  }
  if (covered.size) candidates.push({ f, lon, lat, covered: [...covered] })
}
console.timeEnd('coverage')
const done = new Uint8Array(M)
const picked = []
let cumulative = 0
for (let k = 0; k < SITES; k++) {
  let best = null
  let bestGain = 0
  for (const c of candidates) {
    let gain = 0
    for (const i of c.covered) if (!done[i]) gain += POP.pop[i]
    if (gain > bestGain) {
      bestGain = gain
      best = c
    }
  }
  if (!best || bestGain < 500) break
  for (const i of best.covered) done[i] = 1
  cumulative += bestGain
  picked.push({ best, gain: bestGain, cumulative })
}
const sites = picked.map(({ best, gain, cumulative: cum }, k) => ({
  type: 'Feature',
  properties: {
    rank: k + 1,
    site: best.f.properties.name || 'Municipal hall',
    kind: best.f.properties.kind,
    region: best.f.properties.r,
    new_people: Math.round(gain),
    cumulative_people: Math.round(cum),
    cumulative_pct: Math.round((cum / totalFar) * 1000) / 10,
    ...hazardsAt(best.lon, best.lat),
  },
  geometry: { type: 'Point', coordinates: [r4(best.lon), r4(best.lat)] },
}))
console.log(`${candidates.length} candidate halls; ${sites.length} sites bring ${Math.round(cumulative).toLocaleString()} people (${((cumulative / totalFar) * 100).toFixed(1)}%) within ${LIMIT} min`)

// ---- 3. Facilities in hazard zones (KINDS above)
const exposed = []
const facilityTally = {}
for (const [id, label] of KINDS) {
  const t = (facilityTally[label] = { total: 0, river: 0, coast: 0, landslide: 0, wind: 0, fault: 0, any: 0 })
  for (const f of points(id)) {
    if (id === 'town_halls' && f.properties.kind === 'Barangay hall') continue
    const [lon, lat] = f.geometry.coordinates
    const h = hazardsAt(lon, lat)
    t.total++
    for (const k of Object.keys(h)) t[k] += h[k]
    // Wind is near-universal on the eastern seaboard; a facility counts as exposed on the other four
    const any = h.river || h.coast || h.landslide || h.fault
    if (!any) continue
    t.any++
    const which = [h.river && 'river flood', h.coast && 'coastal flood', h.landslide && 'landslide', h.fault && 'active fault'].filter(Boolean)
    exposed.push({
      type: 'Feature',
      properties: { name: f.properties.name || label, kind: label, region: f.properties.r, hazards: which.join(', '), count: which.length, ...h },
      geometry: { type: 'Point', coordinates: [r4(lon), r4(lat)] },
    })
  }
}
console.log(`${exposed.length} facilities in a flood, landslide or fault zone`)

// ---- 4. Double burden: far from a hospital and exposed
const burden = []
for (const i of farCells) {
  const h = hazardsAt(cLon[i], cLat[i])
  if (!(h.river || h.coast || h.landslide)) continue
  const ring = cellToBoundary(POP.h3[i], true).map(([x, y]) => [r4(x), r4(y)])
  burden.push({
    type: 'Feature',
    properties: {
      region: region(i),
      people: Math.round(POP.pop[i]),
      hosp_min: hospMin[i] === 65535 ? 9999 : hospMin[i],
      hazards: [h.river && 'river flood', h.coast && 'coastal flood', h.landslide && 'landslide'].filter(Boolean).join(', '),
      ...h,
    },
    geometry: { type: 'Polygon', coordinates: [ring] },
  })
}
const burdenPeople = burden.reduce((s, f) => s + f.properties.people, 0)
console.log(`${burden.length} cells, ${burdenPeople.toLocaleString()} people both far from a hospital and exposed`)

const fc = (features) => JSON.stringify({ type: 'FeatureCollection', features })
const dir = outDir ?? 'public/geolibre'
writeFileSync(`${dir}/catchments.geojson`, fc(catchments))
writeFileSync(`${dir}/hospital-load.geojson`, fc(hospitalLoad))
writeFileSync(`${dir}/new-hospital-sites.geojson`, fc(sites))
writeFileSync(`${dir}/facilities-exposed.geojson`, fc(exposed))
writeFileSync(`${dir}/double-burden.geojson`, fc(burden))
writeFileSync(
  outDir ? `${outDir}/planning-summary.json` : 'src/data/planning-summary.json',
  JSON.stringify(
    {
      limit: LIMIT,
      engine: net ? ENGINE : 'Dijkstra (build-planning.mjs)',
      peopleFar: Math.round(totalFar),
      noRoute: Math.round(noRoute),
      hospitals: hospitals.length,
      sites: { candidates: candidates.length, picked: sites.length, people: Math.round(cumulative), pct: Math.round((cumulative / totalFar) * 1000) / 10 },
      facilities: facilityTally,
      doubleBurden: { cells: burden.length, people: burdenPeople },
    },
    null,
    1,
  ),
)
console.log(`Wrote ${dir}/{catchments,hospital-load,new-hospital-sites,facilities-exposed,double-burden}.geojson`)
