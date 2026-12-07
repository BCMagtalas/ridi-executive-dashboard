// Network analysis of one province, Masbate, with the Whitebox network tools that GeoLibre runs in
// the browser. The tools run here through the same WebAssembly build (geolibre-wasm), so the files
// this writes are what GeoLibre's Model Builder gives for the models saved in the project.
//
// Masbate, because the first of the new hospital sites (build-planning.mjs) is there: an island
// province with 11 mapped hospitals, two islands (Masbate and Ticao) and roads that floods and
// landslides cut.
//
// The network: every mapped road on the two islands, simplified (vertices shared by roads kept) and
// cut into pieces of at most 1 km, so a closure takes out a stretch of road and not a whole way. Each
// piece carries its minutes per metre at the typical speed of its class (road-graph.mjs) as `cost`,
// and three closure fields for `blocked_field`: `none` (all 0), `flood` (1 where it crosses a
// 100-year river or coastal flood zone) and `landslide` (1 on high landslide susceptibility).
// Whitebox measures network length in metres, so cost times length is minutes.
//
// Times are on the roads, with the walk at 5 km/h from a cell to the road node Whitebox joins it to
// (up to 10 km away) and from a hospital's node to the hospital, as in the national travel times, and
// walking straight to a hospital when that is quicker (within an hour); no ferries and no hospitals
// off the two islands. Whitebox reads max_snap_distance in the input's units, degrees here.
//
// Usage:
//   node scripts/build-network.mjs <roads.geojsonl>
//
// roads.geojsonl as for build-travel.mjs. Writes public/geolibre/net-*.geojson and
// src/data/network-summary.json.

import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { inflateSync } from 'node:zlib'
import { cellToBoundary, cellToLatLng } from 'h3-js'
import { Grid, SPEED, WALK, km } from './road-graph.mjs'
import { initTools, runTool } from '../node_modules/geolibre-wasm/tools.mjs'

const path = process.argv[2]
if (!path) throw new Error('usage: node scripts/build-network.mjs roads.geojsonl')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const LIMIT = 30 // minutes, as in the rest of the dashboard
const NO_ROUTE = 9999
const SNAP_M = 10000 // from a cell, town or hospital to the nearest road node
const SNAP_DEG = Number((SNAP_M / 111320).toFixed(4)) // Whitebox measures it in degrees here
const walkMin = (k) => (k / WALK) * 60
const MAX_NEW = 8 // new hospitals tried by location-allocation
const r5 = (v) => Math.round(v * 1e5) / 1e5
const r1 = (v) => Math.round(v * 10) / 10

// Masbate and Ticao, without Burias (no road link) and without the tip of Sorsogon across the strait
const inArea = ([lon, lat]) => lon >= 122.85 && lon <= 124.1 && lat >= 11.8 && lat <= 12.62 && !(lat > 12.3 && lon > 123.85)

// ---- Hazards: the class grids from build-hazards.mjs, as in build-planning.mjs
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
  for (let y = 0; y < h; y++) out.set(raw.subarray(y * (w + 1) + 1, y * (w + 1) + 1 + w), y * w)
  return { w, h, cls: out }
}
const HZ = ['river', 'coast', 'landslide']
const grids = Object.fromEntries(HZ.map((id) => [id, readPng(`public/hazards/${id}.png`)]))
const from = Object.fromEntries(DEFS.hazards.map((h) => [h.id, h.from]))
const MR = 6378137
const exposed = (id, lon, lat) => {
  const g = grids[id]
  const cx = Math.floor(((lon * Math.PI * MR) / 180 - x0) / res)
  const cy = Math.floor((y1 - MR * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / res)
  return cx >= 0 && cy >= 0 && cx < g.w && cy < g.h && g.cls[cy * g.w + cx] >= from[id]
}

// ---- The road network
const ways = []
const uses = new Map()
const key = (c) => `${r5(c[0])},${r5(c[1])}`
for await (const line of createInterface({ input: createReadStream(path) })) {
  if (!line.startsWith('{')) continue
  const f = JSON.parse(line.replace(/,$/, ''))
  const kind = f.properties.h
  if (!SPEED[kind] || f.geometry?.type !== 'LineString') continue
  const c = f.geometry.coordinates.map(([x, y]) => [r5(x), r5(y)])
  if (c.length < 2 || !c.every(inArea)) continue
  ways.push({ kind, c })
  for (const p of c) uses.set(key(p), (uses.get(key(p)) ?? 0) + 1)
}
// Douglas-Peucker in degrees, between vertices that other roads share
function dp(pts, eps) {
  if (pts.length < 3) return pts
  const [ax, ay] = pts[0]
  const [bx, by] = pts[pts.length - 1]
  const L = Math.hypot(bx - ax, by - ay) || 1e-12
  let dmax = 0
  let at = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L
    if (d > dmax) {
      dmax = d
      at = i
    }
  }
  return dmax > eps ? [...dp(pts.slice(0, at + 1), eps).slice(0, -1), ...dp(pts.slice(at), eps)] : [pts[0], pts[pts.length - 1]]
}
const MAIN = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'unclassified', 'road'])
const pieces = []
for (const { kind, c } of ways) {
  // Split at shared vertices, simplify each run, then cut into pieces of at most 1 km
  let run = [c[0]]
  const simple = [c[0]]
  for (let i = 1; i < c.length; i++) {
    run.push(c[i])
    if (i === c.length - 1 || uses.get(key(c[i])) > 1) {
      simple.push(...dp(run, 0.0002).slice(1))
      run = [c[i]]
    }
  }
  let cur = [simple[0]]
  let len = 0
  for (let i = 1; i < simple.length; i++) {
    const d = km(simple[i - 1][0], simple[i - 1][1], simple[i][0], simple[i][1])
    if (len > 0 && len + d > 1) {
      pieces.push({ kind, c: cur, km: len })
      cur = [simple[i - 1]]
      len = 0
    }
    cur.push(simple[i])
    len += d
  }
  if (cur.length > 1 && len > 0) pieces.push({ kind, c: cur, km: len })
}
// Hazard flags: points every ~100 m along the piece
const flags = (c) => {
  const hit = { river: 0, coast: 0, landslide: 0 }
  for (let i = 1; i < c.length; i++) {
    const [ax, ay] = c[i - 1]
    const [bx, by] = c[i]
    const n = Math.max(1, Math.ceil(km(ax, ay, bx, by) / 0.1))
    for (let s = 0; s <= n; s++) for (const id of HZ) if (!hit[id] && exposed(id, ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n)) hit[id] = 1
  }
  return hit
}
const roads = {
  type: 'FeatureCollection',
  features: pieces.map((p) => {
    const h = flags(p.c)
    const minutes = (p.km / SPEED[p.kind]) * 60
    return {
      type: 'Feature',
      properties: { kind: p.kind, km: Math.round(p.km * 1000) / 1000, minutes: Math.round(minutes * 100) / 100, cost: Number((60 / (SPEED[p.kind] * 1000)).toPrecision(4)), none: 0, flood: h.river || h.coast ? 1 : 0, landslide: h.landslide, main: MAIN.has(p.kind) ? 1 : 0 },
      geometry: { type: 'LineString', coordinates: p.c },
    }
  }),
}
// Main roads for centrality, which is slow: only junctions between main roads kept, simplified harder
// and not cut, so the graph has a few thousand nodes and the model runs in seconds in a browser
const mainUses = new Map()
for (const { kind, c } of ways) if (MAIN.has(kind)) for (const p of c) mainUses.set(key(p), (mainUses.get(key(p)) ?? 0) + 1)
const mainRoads = {
  type: 'FeatureCollection',
  features: ways
    .filter((w) => MAIN.has(w.kind))
    .map(({ kind, c }) => {
      let run = [c[0]]
      const simple = [c[0]]
      for (let i = 1; i < c.length; i++) {
        run.push(c[i])
        if (i === c.length - 1 || mainUses.get(key(c[i])) > 1) {
          simple.push(...dp(run, 0.0005).slice(1))
          run = [c[i]]
        }
      }
      let len = 0
      for (let i = 1; i < c.length; i++) len += km(c[i - 1][0], c[i - 1][1], c[i][0], c[i][1])
      return { type: 'Feature', properties: { kind, km: Math.round(len * 1000) / 1000, minutes: Math.round((len / SPEED[kind]) * 6000) / 100, cost: Number((60 / (SPEED[kind] * 1000)).toPrecision(4)) }, geometry: { type: 'LineString', coordinates: simple } }
    }),
}
const roadKm = (fs) => r1(fs.reduce((s, f) => s + f.properties.km, 0))
console.log(`${ways.length} roads -> ${roads.features.length} pieces, ${roadKm(roads.features)} km; main ${mainRoads.features.length}; flood ${roadKm(roads.features.filter((f) => f.properties.flood))} km, landslide ${roadKm(roads.features.filter((f) => f.properties.landslide))} km`)

// ---- Points: hospitals, town halls, populated cells
const pts = (id) => json(`public/infra/${id}.geojson`).features.filter((f) => f.geometry?.type === 'Point' && inArea(f.geometry.coordinates))
const hospitals = { type: 'FeatureCollection', features: pts('hospitals').map((f, i) => ({ type: 'Feature', properties: { fid: i, name: f.properties.name || 'Hospital', existing: true }, geometry: f.geometry })) }
const towns = { type: 'FeatureCollection', features: pts('town_halls').map((f, i) => ({ type: 'Feature', properties: { fid: i, name: f.properties.name || 'Town hall', kind: f.properties.kind ?? '' }, geometry: f.geometry })) }
const POP = json('public/infra/population.json')
const cells = []
POP.h3.forEach((h3, i) => {
  const [lat, lon] = cellToLatLng(h3)
  if (inArea([lon, lat]) && POP.pop[i] > 0) cells.push({ h3, lon: r5(lon), lat: r5(lat), people: POP.pop[i] })
})
const demand = { type: 'FeatureCollection', features: cells.map((c, i) => ({ type: 'Feature', properties: { fid: i, h3: c.h3, people: c.people }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })) }
const people = cells.reduce((s, c) => s + c.people, 0)
console.log(`${hospitals.features.length} hospitals, ${towns.features.length} town halls, ${cells.length} cells, ${people.toLocaleString()} people`)

// ---- Whitebox
await initTools(readFileSync('node_modules/geolibre-wasm/geolibre-cli.wasm'))
const bytes = (fc) => new TextEncoder().encode(JSON.stringify(fc))
const INPUT = { roads, main: mainRoads, hospitals, towns, demand, candidates: null }
async function wb(tool, params, outputs = ['output']) {
  const input = {}
  const args = []
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'object') {
      input[`${k}.geojson`] = bytes(v)
      args.push(`--${k}=/work/${k}.geojson`)
    } else args.push(`--${k}=${v}`)
  }
  for (const o of outputs) args.push(`--${o}=/work/${o}.${o === 'report' ? 'json' : 'geojson'}`)
  const t = Date.now()
  const r = await runTool(tool, { args, input })
  if (r.exitCode !== 0) throw new Error(`${tool}: ${r.stdout.join(' ')}`)
  console.log(`  ${tool} ${Date.now() - t} ms`)
  return Object.fromEntries(outputs.map((o) => [o, JSON.parse(new TextDecoder().decode(r.files[`${o}.${o === 'report' ? 'json' : 'geojson'}`]))]))
}
const route = { edge_cost_field: 'cost', max_snap_distance: SNAP_DEG }
const nodes = new Grid(Float64Array.from(roads.features.flatMap((f) => f.geometry.coordinates.map((p) => p[0]))), Float64Array.from(roads.features.flatMap((f) => f.geometry.coordinates.map((p) => p[1]))))
/** km from a point to the nearest road node, as Whitebox joins it with every road open */
const toNode = ([x, y]) => {
  const n = nodes.nearest(x, y, SNAP_M / 1000)
  return n.i < 0 ? Infinity : n.d
}

// 1. Minutes from every populated cell to the nearest hospital, with no closures and with roads in
//    flood zones or on high landslide susceptibility closed (closest facility, one run each)
const SCEN = { open: 'none', flood: 'flood', slide: 'landslide' }
const minutes = {}
// Whitebox's COST runs between the road nodes it joins the cell and the hospital to, the ends of the
// route, so the walks to and from them are added; walking straight to a hospital counts when quicker.
const hospGrid = new Grid(Float64Array.from(hospitals.features, (f) => f.geometry.coordinates[0]), Float64Array.from(hospitals.features, (f) => f.geometry.coordinates[1]))
const direct = cells.map((c) => {
  const h = hospGrid.nearest(c.lon, c.lat, WALK)
  return h.i < 0 ? NO_ROUTE : walkMin(h.d)
})
for (const [s, field] of Object.entries(SCEN)) {
  const { output } = await wb('closest_facility_network', { input: roads, incidents: demand, facilities: hospitals, ...route, blocked_field: field })
  const m = Float64Array.from(direct)
  for (const f of output.features) {
    const { INCIDENT_FID: i, FACILITY_FID: h, COST } = f.properties
    const cell = demand.features[i].geometry.coordinates
    const hosp = hospitals.features[h].geometry.coordinates
    const g = f.geometry?.coordinates
    let walk
    if (g?.length) {
      const [a, b] = km(...cell, ...g[0]) <= km(...cell, ...g.at(-1)) ? [g[0], g.at(-1)] : [g.at(-1), g[0]]
      walk = km(...cell, ...a) + km(...b, ...hosp)
    } else walk = toNode(cell) + toNode(hosp)
    m[i] = Math.min(m[i], COST + walkMin(walk))
  }
  minutes[s] = m
}
// Whitebox joins each cell to the single nearest open road. With roads closed it can join a farther
// one that leads to a hospital sooner, a route that was there all along with every road open. So the
// open time is the best of the three runs, and closing roads never makes a trip shorter.
for (let i = 0; i < cells.length; i++) minutes.open[i] = Math.min(minutes.open[i], minutes.flood[i], minutes.slide[i])
const cellFc = {
  type: 'FeatureCollection',
  features: cells.map((c, i) => {
    const v = (s) => (minutes[s][i] >= NO_ROUTE ? NO_ROUTE : Math.round(minutes[s][i]))
    const open = v('open')
    const flood = v('flood')
    const slide = v('slide')
    const lost = (s) => (minutes.open[i] <= LIMIT && minutes[s][i] > LIMIT ? 1 : 0)
    return {
      type: 'Feature',
      properties: { h3: c.h3, people: c.people, min_open: open, min_flood: flood, min_slide: slide, flood_extra: flood >= NO_ROUTE || open >= NO_ROUTE ? NO_ROUTE : flood - open, slide_extra: slide >= NO_ROUTE || open >= NO_ROUTE ? NO_ROUTE : slide - open, lost_flood: lost('flood'), lost_slide: lost('slide') },
      geometry: { type: 'Polygon', coordinates: [[...cellToBoundary(c.h3, true), cellToBoundary(c.h3, true)[0]].map(([x, y]) => [r5(x), r5(y)])] },
    }
  }),
}
const within = (s) => cells.reduce((t, c, i) => t + (minutes[s][i] <= LIMIT ? c.people : 0), 0)
const noRoute = (s) => cells.reduce((t, c, i) => t + (minutes[s][i] >= NO_ROUTE ? c.people : 0), 0)

// 2. Routes from each town hall to its nearest hospital
const { output: routesOut } = await wb('closest_facility_network', { input: roads, incidents: towns, facilities: hospitals, ...route, blocked_field: 'none' })
const routes = {
  type: 'FeatureCollection',
  features: routesOut.features.map((f) => ({
    type: 'Feature',
    properties: { town: towns.features[f.properties.INCIDENT_FID].properties.name, hospital: hospitals.features[f.properties.FACILITY_FID].properties.name, minutes: Math.round(f.properties.COST) },
    geometry: { ...f.geometry, coordinates: f.geometry.coordinates.map(([x, y]) => [r5(x), r5(y)]) },
  })),
}

// 3. The roads within 30 minutes of a hospital, open and with flood closures (service area)
const reach = {}
for (const s of ['open', 'flood']) {
  const { output } = await wb('network_service_area', { input: roads, origins: hospitals, max_cost: LIMIT, output_mode: 'edges', ...route, blocked_field: SCEN[s] })
  reach[s] = {
    type: 'FeatureCollection',
    features: output.features
      .filter((f) => f.geometry.coordinates.length > 1)
      .map((f) => ({ type: 'Feature', properties: { minutes: Math.round(f.properties.END_COST * 10) / 10 }, geometry: { ...f.geometry, coordinates: f.geometry.coordinates.map(([x, y]) => [r5(x), r5(y)]) } })),
  }
}

// 4. Where to add hospitals: location-allocation (minimise total travel, weighted by people), the
//    existing hospitals required and the town halls as candidates, for 1 to MAX_NEW new hospitals
const H = hospitals.features.length
const candidates = {
  type: 'FeatureCollection',
  features: [
    ...hospitals.features.map((f) => ({ type: 'Feature', properties: { name: f.properties.name, existing: true }, geometry: f.geometry })),
    ...towns.features.map((f) => ({ type: 'Feature', properties: { name: f.properties.name, existing: false }, geometry: f.geometry })),
  ],
}
INPUT.candidates = candidates
// The walks to and from the road nodes, with every road open
const cellWalk = demand.features.map((f) => toNode(f.geometry.coordinates))
const candWalk = candidates.features.map((f) => toNode(f.geometry.coordinates))
const sites = []
const alloc = []
const curve = []
for (let k = 1; k <= MAX_NEW; k++) {
  const { output } = await wb('location_allocation_network', { input: roads, demand_points: demand, facilities: candidates, facility_count: H + k, demand_weight_field: 'people', required_facility_field: 'existing', ...route })
  // The existing hospitals stay, so a cell's best open time (above) is there in every solution
  const best = Float64Array.from(minutes.open)
  const servedBy = new Map()
  for (const f of output.features) {
    const { DEMAND_FID: d, FACILITY_FID: fac } = f.properties
    const COST = f.properties.COST + walkMin(cellWalk[d] + candWalk[fac])
    if (COST >= best[d]) continue
    best[d] = COST
    if (fac >= H) servedBy.set(fac, (servedBy.get(fac) ?? 0) + cells[d].people)
    if (fac >= H && k === MAX_NEW) alloc.push({ ...f, properties: { ...f.properties, COST } })
  }
  const reached = cells.reduce((t, c, i) => t + (best[i] <= LIMIT ? c.people : 0), 0)
  const weighted = cells.reduce((t, c, i) => t + (best[i] < NO_ROUTE ? c.people * best[i] : 0), 0) / cells.reduce((t, c, i) => t + (best[i] < NO_ROUTE ? c.people : 0), 0)
  curve.push({ k, within: reached, mean: r1(weighted) })
  for (const [fac, served] of servedBy) {
    const f = candidates.features[fac]
    sites.push({ type: 'Feature', properties: { k, name: f.properties.name, served, within_30: reached, within_30_pct: r1((reached / people) * 100), mean_min: r1(weighted) }, geometry: f.geometry })
  }
}
// The order each site enters: the smallest k at which it is picked
const firstK = new Map()
for (const f of sites) if (!firstK.has(f.properties.name)) firstK.set(f.properties.name, f.properties.k)
for (const f of sites) f.properties.first_k = firstK.get(f.properties.name)

// 5. Junctions that carry the most shortest paths (betweenness centrality), main roads only: the
//    full network has about 15,000 nodes, minutes in a browser
const { output: cen } = await wb('network_centrality_metrics', { input: mainRoads, edge_cost_field: 'cost' })
const maxB = Math.max(...cen.features.map((f) => f.properties.BETWEENNESS))
const central = {
  type: 'FeatureCollection',
  features: cen.features
    .filter((f) => f.properties.BETWEENNESS >= 0.05 * maxB)
    .map((f) => ({ type: 'Feature', properties: { betweenness: Math.round((f.properties.BETWEENNESS / maxB) * 1000) / 1000, degree: f.properties.DEGREE, closeness: Number(f.properties.CLOSENESS.toPrecision(3)) }, geometry: { ...f.geometry, coordinates: f.geometry.coordinates.map(r5) } }))
    .sort((a, b) => a.properties.betweenness - b.properties.betweenness),
}

// 6. Pieces of road not joined to the main network (connected components), and the audit
const { output: comp } = await wb('network_connected_components', { input: roads })
const compKm = new Map()
for (const f of comp.features) compKm.set(f.properties.COMP_ID, (compKm.get(f.properties.COMP_ID) ?? 0) + f.properties.km)
const ranked = [...compKm].sort((a, b) => b[1] - a[1])
const mainComp = ranked[0][0]
const islands = {
  type: 'FeatureCollection',
  features: comp.features
    .filter((f) => f.properties.COMP_ID !== mainComp)
    .map((f) => ({ type: 'Feature', properties: { kind: f.properties.kind, component: f.properties.COMP_ID, component_km: r1(compKm.get(f.properties.COMP_ID)), km: f.properties.km }, geometry: f.geometry })),
}
const { report: audit } = await wb('network_topology_audit', { input: roads }, ['output', 'report'])

// 7. Hospitals each town hall reaches within an hour (accessibility)
const { output: acc } = await wb('network_accessibility_metrics', { input: roads, origins: towns, destinations: hospitals, impedance_cutoff: 60, ...route })
const access = { type: 'FeatureCollection', features: acc.features.map((f) => ({ type: 'Feature', properties: { name: f.properties.name, hospitals_60: f.properties.ACCESSIBILITY }, geometry: f.geometry })) }

// ---- Write
const out = (name, fc) => writeFileSync(`public/geolibre/net-${name}.geojson`, JSON.stringify(fc))
out('roads', roads)
out('main-roads', mainRoads)
out('hospitals', hospitals)
out('towns', towns)
out('demand', demand)
out('candidates', candidates)
out('cells', cellFc)
out('routes', routes)
out('reach', reach.open)
out('reach-flood', reach.flood)
out('sites', { type: 'FeatureCollection', features: sites })
out('alloc', { type: 'FeatureCollection', features: alloc.map((f) => ({ type: 'Feature', properties: { minutes: Math.round(f.properties.COST), site: candidates.features[f.properties.FACILITY_FID].properties.name, people: cells[f.properties.DEMAND_FID].people }, geometry: { ...f.geometry, coordinates: f.geometry.coordinates.map(([x, y]) => [r5(x), r5(y)]) } })) })
out('central', central)
out('islands', islands)
out('access', access)

const summary = {
  area: 'Masbate and Ticao (Masbate province)',
  snapMetres: SNAP_M,
  snapDegrees: SNAP_DEG,
  walk: WALK,
  limit: LIMIT,
  noRoute: NO_ROUTE,
  roads: { pieces: roads.features.length, km: roadKm(roads.features), floodKm: roadKm(roads.features.filter((f) => f.properties.flood)), landslideKm: roadKm(roads.features.filter((f) => f.properties.landslide)), mainKm: roadKm(mainRoads.features) },
  hospitals: H,
  towns: towns.features.length,
  cells: cells.length,
  people,
  within: { open: within('open'), flood: within('flood'), slide: within('slide') },
  noRouteBy: { open: noRoute('open'), flood: noRoute('flood'), slide: noRoute('slide') },
  lost: { flood: cellFc.features.reduce((t, f) => t + f.properties.lost_flood * f.properties.people, 0), slide: cellFc.features.reduce((t, f) => t + f.properties.lost_slide * f.properties.people, 0) },
  curve,
  maxNew: MAX_NEW,
  topology: { components: audit.component_count, deadEnds: audit.dead_end_node_count, largestShare: r1(audit.largest_component_node_share * 100), nodes: audit.node_count, cutOffKm: roadKm(islands.features) },
  towns60: { none: access.features.filter((f) => f.properties.hospitals_60 === 0).length },
  routeMinutes: routes.features.map((f) => f.properties.minutes).sort((a, b) => b - a)[0],
  wasm: JSON.parse(readFileSync('node_modules/geolibre-wasm/package.json', 'utf8')).version,
}
writeFileSync('src/data/network-summary.json', JSON.stringify(summary, null, 1) + '\n')
console.log(JSON.stringify(summary, null, 1))
const size = (n) => `${(readFileSync(`public/geolibre/net-${n}.geojson`).length / 1e6).toFixed(2)} MB`
console.log(['roads', 'cells', 'reach', 'reach-flood', 'sites', 'alloc', 'central', 'islands', 'routes'].map((n) => `${n} ${size(n)}`).join('; '))
