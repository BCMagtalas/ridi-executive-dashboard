// The Masbate network lab (build-network.mjs) for every province, with the same Whitebox network
// tools (geolibre-wasm), so each province gets its own GeoLibre project (build-geolibre.mjs).
//
// What changes from Masbate, so 83 provinces fit in a few tens of megabytes:
// - Roads shown and saved in the project: every class but residential streets, living streets and
//   tracks, simplified harder (about 55 m) and cut into pieces of at most 2 km. Each piece keeps
//   `cost` (minutes per metre) and the closure fields `none`, `flood` and `landslide`, as in Masbate.
// - Travel times and new hospital sites route on every road class, simplified the same way, and
//   charge the walk at 5 km/h from a cell to the road node Whitebox joins it to and from a hospital's
//   node to the hospital, as the national travel times do; walking straight to a hospital counts
//   when it is quicker, within an hour. Whitebox reads max_snap_distance in the input's units,
//   degrees here, so it is given in degrees.
// - Roads and hospitals within 10 km of the province count, so a hospital just over the border is
//   reached; cells and town halls are those inside the province.
// - Town halls are municipal and city halls and provincial capitols, not barangay halls.
// - Centrality runs on motorway, trunk, primary and secondary roads (tertiary and unclassified too
//   where a province has few of those).
// - No service-area edges and no allocation lines (too large); the rest is as in Masbate.
//
// Provinces: the PSA 2023 boundaries (faeldon/philippines-json-maps, simplified), 88 units merged
// into 83: Metro Manila (the four NCR districts), Basilan with the City of Isabela, and Cotabato
// with the BARMM Special Geographic Area inside it.
//
// Usage:
//   node --max-old-space-size=8192 scripts/build-network-provinces.mjs <roads.geojsonl> <provinces dir> [slug ...] [--force]
//
// Writes public/network/<slug>/*.geojson and summary.json, public/network/areas.geojson and
// src/data/network-provinces.json. A province with a summary.json is skipped unless --force.

import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { inflateSync } from 'node:zlib'
import { cellToBoundary, cellToLatLng } from 'h3-js'
import { Grid, SPEED, WALK, km } from './road-graph.mjs'
import { initTools, runTool } from '../node_modules/geolibre-wasm/tools.mjs'
import { classAsc, sample } from './hazards-whitebox.mjs'

const args = process.argv.slice(2)
const force = args.includes('--force')
const [roadsPath, provDir, ...only] = args.filter((a) => a !== '--force')
if (!roadsPath || !provDir) throw new Error('usage: node scripts/build-network-provinces.mjs roads.geojsonl provinces-dir [slug ...] [--force]')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const LIMIT = 30
const NO_ROUTE = 9999
const SNAP_M = 10000
// Whitebox measures the snap in the input's units, degrees for these WGS 84 layers
const SNAP_DEG = Number((SNAP_M / 111320).toFixed(4))
const walkMin = (k) => (k / WALK) * 60
const MAX_NEW = 8
const PIECE_KM = 2
const EPS = 0.0005
const MIN_COMP_KM = 2
const r4 = (v) => Math.round(v * 1e4) / 1e4
const r1 = (v) => Math.round(v * 10) / 10
const OUT = 'public/network'
const KEEP = new Set(Object.keys(SPEED).filter((k) => !['residential', 'living_street', 'track'].includes(k)))
const MAIN = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link'])
const MAIN_WIDE = new Set([...MAIN, 'tertiary', 'tertiary_link', 'unclassified', 'road'])
const TOWN_KINDS = new Set(['Municipal hall', 'City hall', 'Provincial capitol'])

// ---- Provinces
const REGION = { 1: 'R01', 2: 'R02', 3: 'R03', 4: 'R04A', 5: 'R05', 6: 'R06', 7: 'R07', 8: 'R08', 9: 'R09', 10: 'R10', 11: 'R11', 12: 'R12', 13: 'NCR', 14: 'CAR', 16: 'R13', 17: 'MIM', 18: 'NIR', 19: 'BARMM' }
const slugOf = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const byName = new Map()
for (const file of readdirSync(provDir).filter((f) => f.endsWith('.json')).sort()) {
  for (const f of json(`${provDir}/${file}`).features) {
    const raw = f.properties.adm2_en
    const name = raw.startsWith('NCR') ? 'Metro Manila' : raw.startsWith('City of Isabela') ? 'Basilan' : raw === 'Special Geographic Area' ? 'Cotabato' : raw
    if (!byName.has(name)) byName.set(name, { name, slug: slugOf(name), region: null, psgc: [], polys: [] })
    const u = byName.get(name)
    u.psgc.push(f.properties.adm2_psgc)
    if (f.properties.geo_level === 'Prov' || name === 'Metro Manila') u.region = REGION[Math.round(f.properties.adm1_psgc / 1e8)]
    u.polys.push(...(f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates))
  }
}
const units = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
console.log(`${units.length} provinces`)

for (const u of units) {
  const xs = u.polys.flatMap((p) => p[0].map((q) => q[0]))
  const ys = u.polys.flatMap((p) => p[0].map((q) => q[1]))
  u.bbox = [r4(Math.min(...xs)), r4(Math.min(...ys)), r4(Math.max(...xs)), r4(Math.max(...ys))]
}

// ---- Whitebox
await initTools(readFileSync('node_modules/geolibre-wasm/geolibre-cli.wasm'))
const enc = (s) => new TextEncoder().encode(s)
const dec = (b) => new TextDecoder().decode(b)
async function wbRaw(tool, a, input) {
  const r = await runTool(tool, { args: a, input })
  if (r.exitCode !== 0) throw new Error(`${tool}: ${r.stdout.slice(-3).join(' ').slice(0, 500)}`)
  return r.files
}
// Which province a point or road belongs to, by Whitebox in UTM zone 51N (EPSG:32651; layers go in
// as shapefiles, since Whitebox writes GeoJSON back in WGS 84). Within 10 km of a province counts,
// as the boundaries are simplified and a hospital just over the border is still reached.
const NEAR_M = 10000
const UTM = 32651
const fcText = (feats) => `{"type":"FeatureCollection","features":[${feats.join(',')}]}`
const shp = (feats, n) => wbRaw('reproject_vector', ['--input=/work/i.geojson', `--epsg=${UTM}`, `--output=/work/${n}.shp`], { 'i.geojson': enc(fcText(feats)) })
const ptText = (k, [x, y]) => `{"type":"Feature","properties":{"k":${k}},"geometry":{"type":"Point","coordinates":[${x},${y}]}}`
const provText = (u) => JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: u.polys } })
/** The province each point ([lon, lat]) is in, or the nearest within 10 km; -1 if none */
async function homes(pts) {
  const A = await shp(units.map(provText), 'a')
  const P = await shp(pts.map((p, k) => ptText(k, p)), 'p')
  const files = await wbRaw('near', ['--input=/work/p.shp', '--near=/work/a.shp', `--max_distance=${NEAR_M}`, '--output=/work/o.geojson'], { ...A, ...P })
  const out = new Int16Array(pts.length).fill(-1)
  const res = JSON.parse(dec(files['o.geojson'])).features
  if (res.length !== pts.length) throw new Error(`near returned ${res.length} of ${pts.length}`)
  for (const f of res) {
    const { k, NEAR_FID, NEAR_DIST } = f.properties
    if (NEAR_FID >= 1 && typeof NEAR_DIST === 'number' && NEAR_DIST <= NEAR_M) out[k] = NEAR_FID - 1
  }
  return out
}
/** Of the features (GeoJSON text, each with property k), the k of those within 10 km of province ui */
async function within10(ui, feats) {
  if (!feats.length) return []
  const A = await shp([provText(units[ui])], 'a')
  const T = await shp(feats, 't')
  const files = await wbRaw('select_by_location', ['--target=/work/t.shp', '--query=/work/a.shp', '--predicate=within_distance', `--distance=${NEAR_M}`, '--output=/work/o.geojson'], { ...A, ...T })
  return JSON.parse(dec(files['o.geojson'])).features.map((f) => f.properties.k).sort((a, b) => a - b)
}

// ---- Hazards, as in build-network.mjs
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
const HZ_ASC = Object.fromEntries(HZ.map((id) => [`${id}.asc`, classAsc(grids[id].cls, grids[id].w, grids[id].h, x0, y1, res)]))
// Whether each road piece crosses a hazard zone: the classes under points every 100 m along it, by
// Whitebox (extract_raster_values_at_points on the class grids)
async function flagPieces(pieces) {
  const mx = []
  const my = []
  const owner = []
  pieces.forEach(({ c }, j) => {
    for (let i = 1; i < c.length; i++) {
      const [ax, ay] = c[i - 1]
      const [bx, by] = c[i]
      const n = Math.max(1, Math.ceil(km(ax, ay, bx, by) / 0.1))
      for (let s = 0; s <= n; s++) {
        const lon = ax + ((bx - ax) * s) / n
        const lat = ay + ((by - ay) * s) / n
        mx.push((lon * Math.PI * MR) / 180)
        my.push(MR * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)))
        owner.push(j)
      }
    }
  })
  const vals = await sample(HZ_ASC, Float64Array.from(mx), Float64Array.from(my))
  const hit = pieces.map(() => ({ river: 0, coast: 0, landslide: 0 }))
  for (let i = 0; i < owner.length; i++) HZ.forEach((id, k) => vals[k][i] >= from[id] && (hit[owner[i]][id] = 1))
  return hit
}

// ---- Roads, read once (coordinates as integers of 1e-5 degree); each province picks its own
const ways = []
for await (const line of createInterface({ input: createReadStream(roadsPath) })) {
  if (!line.startsWith('{')) continue
  const f = JSON.parse(line.replace(/,$/, ''))
  const kind = f.properties.h
  if (!(kind in SPEED) || f.geometry?.type !== 'LineString' || f.geometry.coordinates.length < 2) continue
  const c = new Int32Array(f.geometry.coordinates.length * 2)
  const bb = [Infinity, Infinity, -Infinity, -Infinity]
  f.geometry.coordinates.forEach(([x, y], i) => {
    c[2 * i] = Math.round(x * 1e5)
    c[2 * i + 1] = Math.round(y * 1e5)
    bb[0] = Math.min(bb[0], x)
    bb[1] = Math.min(bb[1], y)
    bb[2] = Math.max(bb[2], x)
    bb[3] = Math.max(bb[3], y)
  })
  ways.push({ kind, c, bb })
}
console.log(`${ways.length} roads`)
const wayText = (k, c) => {
  const pts = []
  for (let i = 0; i < c.length; i += 2) pts.push(`[${c[i] / 1e5},${c[i + 1] / 1e5}]`)
  return `{"type":"Feature","properties":{"k":${k}},"geometry":{"type":"LineString","coordinates":[${pts.join(',')}]}}`
}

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
// Simplify each way between the vertices it shares with the others (kept, so the network stays
// joined), then cut into pieces of at most maxKm (Infinity: not cut)
function network(list, eps, maxKm) {
  const uses = new Map()
  for (const { c } of list) for (let i = 0; i < c.length; i += 2) uses.set(c[i] * 2e7 + c[i + 1], (uses.get(c[i] * 2e7 + c[i + 1]) ?? 0) + 1)
  const pieces = []
  for (const { kind, c } of list) {
    const n = c.length / 2
    const pt = (i) => [c[2 * i] / 1e5, c[2 * i + 1] / 1e5]
    let run = [pt(0)]
    const simple = [pt(0)]
    for (let i = 1; i < n; i++) {
      run.push(pt(i))
      if (i === n - 1 || uses.get(c[2 * i] * 2e7 + c[2 * i + 1]) > 1) {
        simple.push(...dp(run, eps).slice(1))
        run = [pt(i)]
      }
    }
    let cur = [simple[0]]
    let len = 0
    for (let i = 1; i < simple.length; i++) {
      const d = km(simple[i - 1][0], simple[i - 1][1], simple[i][0], simple[i][1])
      if (len > 0 && len + d > maxKm) {
        pieces.push({ kind, c: cur, km: len })
        cur = [simple[i - 1]]
        len = 0
      }
      cur.push(simple[i])
      len += d
    }
    if (cur.length > 1 && len > 0) pieces.push({ kind, c: cur, km: len })
  }
  return pieces
}
const cost = (kind) => Number((60 / (SPEED[kind] * 1000)).toPrecision(4))
const line = (c) => ({ type: 'LineString', coordinates: c.map(([x, y]) => [r4(x), r4(y)]) })
const fc = (features) => ({ type: 'FeatureCollection', features })
const roadKm = (fs) => r1(fs.reduce((s, f) => s + f.properties.km, 0))

// ---- Points
const pick = (id) => json(`public/infra/${id}.geojson`).features.filter((f) => f.geometry?.type === 'Point')
const ALL_HOSP = pick('hospitals')
const ALL_TOWNS = pick('town_halls').filter((f) => TOWN_KINDS.has(f.properties.kind))
const POP = json('public/infra/population.json')
const ALL_CELLS = []
POP.h3.forEach((h3, i) => {
  if (!(POP.pop[i] > 0)) return
  const [lat, lon] = cellToLatLng(h3)
  ALL_CELLS.push({ h3, lon: r4(lon), lat: r4(lat), people: POP.pop[i], ui: -1 })
})
{
  const t0 = Date.now()
  const pts = [...ALL_CELLS.map((c) => [c.lon, c.lat]), ...ALL_TOWNS.map((f) => f.geometry.coordinates), ...ALL_HOSP.map((f) => f.geometry.coordinates)]
  const h = await homes(pts)
  ALL_CELLS.forEach((c, i) => (c.ui = h[i]))
  var townHome = Array.from(h.subarray(ALL_CELLS.length, ALL_CELLS.length + ALL_TOWNS.length))
  var hospHome = Array.from(h.subarray(ALL_CELLS.length + ALL_TOWNS.length))
  console.log(`provinces of ${pts.length} points (Whitebox near), ${((Date.now() - t0) / 1000).toFixed(1)} s`)
}
const HOSP_TEXT = ALL_HOSP.map((f, i) => ptText(i, f.geometry.coordinates))
console.log(`${ALL_HOSP.length} hospitals, ${ALL_TOWNS.length} town halls, ${ALL_CELLS.length} cells; ${ALL_CELLS.filter((c) => c.ui < 0).length} cells in no province`)

// ---- Whitebox tools on GeoJSON
const bytes = (v) => new TextEncoder().encode(JSON.stringify(v))
async function wb(tool, params, outputs = ['output']) {
  const input = {}
  const a = []
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'object') {
      input[`${k}.geojson`] = bytes(v)
      a.push(`--${k}=/work/${k}.geojson`)
    } else a.push(`--${k}=${v}`)
  }
  for (const o of outputs) a.push(`--${o}=/work/${o}.${o === 'report' ? 'json' : 'geojson'}`)
  const r = await runTool(tool, { args: a, input })
  if (r.exitCode !== 0) throw new Error(`${tool}: ${r.stdout.join(' ')}`)
  return Object.fromEntries(outputs.map((o) => [o, JSON.parse(new TextDecoder().decode(r.files[`${o}.${o === 'report' ? 'json' : 'geojson'}`]))]))
}
const route = { edge_cost_field: 'cost', max_snap_distance: SNAP_DEG }

async function analyse(ui) {
  const u = units[ui]
  const t0 = Date.now()
  const [bx0, by0, bx1, by1] = u.bbox
  const MARGIN = 0.11 // degrees, a little over 10 km
  const cand = []
  ways.forEach((w, i) => w.bb[2] >= bx0 - MARGIN && w.bb[0] <= bx1 + MARGIN && w.bb[3] >= by0 - MARGIN && w.bb[1] <= by1 + MARGIN && cand.push(i))
  const listAll = (await within10(ui, cand.map((i, k) => wayText(k, ways[i].c)))).map((k) => ways[cand[k]])
  const list = listAll.filter((w) => KEEP.has(w.kind))
  const hospHere = new Set(await within10(ui, HOSP_TEXT))
  // Road pieces with closure flags; fragments joined to nothing under MIN_COMP_KM are dropped, as
  // they would otherwise catch the nearest-node snap of a whole town and leave it with no route.
  // The pieces are joined as Whitebox joins them for routing (network_connected_components).
  async function build(ws) {
    const pieces = network(ws, EPS, PIECE_KM)
    const hz = await flagPieces(pieces)
    const roads = fc(
      pieces.map((p, j) => {
        const h = hz[j]
        return { type: 'Feature', properties: { kind: p.kind, km: Math.round(p.km * 1000) / 1000, cost: cost(p.kind), none: 0, flood: h.river || h.coast ? 1 : 0, landslide: h.landslide }, geometry: line(p.c) }
      }),
    )
    const { output } = await wb('network_connected_components', { input: roads })
    if (output.features.length !== roads.features.length) throw new Error(`${u.name}: components returned ${output.features.length} of ${roads.features.length} pieces`)
    const compLen = new Map()
    for (const f of output.features) compLen.set(f.properties.COMP_ID, (compLen.get(f.properties.COMP_ID) ?? 0) + f.properties.km)
    const keep = output.features.map((f) => compLen.get(f.properties.COMP_ID) >= MIN_COMP_KM)
    const dropped = roads.features.filter((_, i) => !keep[i])
    roads.features = roads.features.filter((_, i) => keep[i])
    return { roads, dropped }
  }
  const { roads, dropped } = await build(list)
  // Every road class, for the travel times and new sites only (not saved: too large)
  const { roads: net } = await build(listAll)
  const nodeLon = []
  const nodeLat = []
  for (const f of net.features)
    for (const [x, y] of f.geometry.coordinates) {
      nodeLon.push(x)
      nodeLat.push(y)
    }
  const nodes = new Grid(Float64Array.from(nodeLon), Float64Array.from(nodeLat))
  /** km from a point to the nearest node of the routing network, as Whitebox joins it with every road open */
  const toNode = ([x, y]) => {
    const n = nodes.nearest(x, y, SNAP_M / 1000)
    return n.i < 0 ? Infinity : n.d
  }
  let mainList = list.filter((w) => MAIN.has(w.kind))
  if (mainList.length < 40) mainList = list.filter((w) => MAIN_WIDE.has(w.kind))
  const mainRoads = fc(network(mainList, EPS * 2, Infinity).map((p) => ({ type: 'Feature', properties: { kind: p.kind, km: Math.round(p.km * 1000) / 1000, cost: cost(p.kind) }, geometry: line(p.c) })))

  const hospitals = fc(
    ALL_HOSP.flatMap((f, i) => (hospHere.has(i) ? [{ type: 'Feature', properties: { name: f.properties.name || 'Hospital', existing: true, inside: hospHome[i] === ui ? 1 : 0 }, geometry: { type: 'Point', coordinates: f.geometry.coordinates.map(r4) } }] : [])),
  )
  hospitals.features.forEach((f, i) => (f.properties = { fid: i, ...f.properties }))
  const towns = fc(ALL_TOWNS.flatMap((f, i) => (townHome[i] === ui ? [{ type: 'Feature', properties: { name: f.properties.name || 'Town hall', kind: f.properties.kind }, geometry: { type: 'Point', coordinates: f.geometry.coordinates.map(r4) } }] : [])))
  towns.features.forEach((f, i) => (f.properties = { fid: i, ...f.properties }))
  const cells = ALL_CELLS.filter((c) => c.ui === ui)
  const demand = fc(cells.map((c, i) => ({ type: 'Feature', properties: { fid: i, people: c.people }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })))
  const people = cells.reduce((s, c) => s + c.people, 0)
  const H = hospitals.features.length
  const summary = {
    name: u.name,
    slug: u.slug,
    region: u.region,
    psgc: u.psgc,
    bbox: u.bbox,
    roads: { pieces: roads.features.length, km: roadKm(roads.features), droppedKm: roadKm(dropped), droppedPieces: dropped.length, floodKm: roadKm(roads.features.filter((f) => f.properties.flood)), landslideKm: roadKm(roads.features.filter((f) => f.properties.landslide)), mainKm: roadKm(mainRoads.features), routingKm: roadKm(net.features) },
    hospitals: H,
    hospitalsInside: hospitals.features.filter((f) => f.properties.inside).length,
    towns: towns.features.length,
    cells: cells.length,
    people,
  }
  const dir = `${OUT}/${u.slug}`
  mkdirSync(dir, { recursive: true })
  const out = (name, v) => writeFileSync(`${dir}/${name}.geojson`, JSON.stringify(v))
  if (!H || !cells.length || roads.features.length < 2) {
    summary.skipped = !H ? 'no hospital within 10 km' : !cells.length ? 'no populated cells' : 'no roads'
    writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 1) + '\n')
    console.log(`${u.name}: skipped, ${summary.skipped}`)
    return summary
  }

  // 1. Closest hospital from every cell, three scenarios, on every road class. Whitebox's COST runs
  // between the road nodes it joins the cell and the hospital to; the route's ends are those nodes,
  // so the walks to and from them are added. Walking straight to a hospital counts when quicker.
  const hospGrid = new Grid(Float64Array.from(hospitals.features, (f) => f.geometry.coordinates[0]), Float64Array.from(hospitals.features, (f) => f.geometry.coordinates[1]))
  const direct = cells.map((c) => {
    const h = hospGrid.nearest(c.lon, c.lat, WALK)
    return h.i < 0 ? NO_ROUTE : walkMin(h.d)
  })
  const SCEN = { open: 'none', flood: 'flood', slide: 'landslide' }
  const minutes = {}
  for (const [s, field] of Object.entries(SCEN)) {
    const { output } = await wb('closest_facility_network', { input: net, incidents: demand, facilities: hospitals, ...route, blocked_field: field })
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
  // one that leads to a hospital sooner, a route that was there all along with every road open. So
  // the open time is the best of the three runs, and closing roads never makes a trip shorter.
  for (let i = 0; i < cells.length; i++) minutes.open[i] = Math.min(minutes.open[i], minutes.flood[i], minutes.slide[i])
  const cellFc = fc(
    cells.map((c, i) => {
      const v = (s) => (minutes[s][i] >= NO_ROUTE ? NO_ROUTE : Math.round(minutes[s][i]))
      const open = v('open')
      const flood = v('flood')
      const slide = v('slide')
      const lost = (s) => (minutes.open[i] <= LIMIT && minutes[s][i] > LIMIT ? 1 : 0)
      const b = cellToBoundary(c.h3, true).map(([x, y]) => [r4(x), r4(y)])
      return {
        type: 'Feature',
        properties: { people: c.people, min_open: open, min_flood: flood, min_slide: slide, flood_extra: flood >= NO_ROUTE || open >= NO_ROUTE ? NO_ROUTE : flood - open, slide_extra: slide >= NO_ROUTE || open >= NO_ROUTE ? NO_ROUTE : slide - open, lost_flood: lost('flood'), lost_slide: lost('slide') },
        geometry: { type: 'Polygon', coordinates: [[...b, b[0]]] },
      }
    }),
  )
  const within = (s) => cells.reduce((t, c, i) => t + (minutes[s][i] <= LIMIT ? c.people : 0), 0)
  const noRoute = (s) => cells.reduce((t, c, i) => t + (minutes[s][i] >= NO_ROUTE ? c.people : 0), 0)

  // 2. Routes from each town hall to its nearest hospital
  let routes = fc([])
  if (towns.features.length) {
    const { output } = await wb('closest_facility_network', { input: roads, incidents: towns, facilities: hospitals, ...route, blocked_field: 'none' })
    routes = fc(output.features.map((f) => ({ type: 'Feature', properties: { town: towns.features[f.properties.INCIDENT_FID].properties.name, hospital: hospitals.features[f.properties.FACILITY_FID].properties.name, minutes: Math.round(f.properties.COST) }, geometry: line(f.geometry.coordinates) })))
  }

  // 3. Location-allocation, the existing hospitals required and town halls as candidates
  const candidates = fc([
    ...hospitals.features.map((f) => ({ type: 'Feature', properties: { name: f.properties.name, existing: true }, geometry: f.geometry })),
    ...towns.features.map((f) => ({ type: 'Feature', properties: { name: f.properties.name, existing: false }, geometry: f.geometry })),
  ])
  // The walks to and from the road nodes, with every road open
  const cellWalk = demand.features.map((f) => toNode(f.geometry.coordinates))
  const candWalk = candidates.features.map((f) => toNode(f.geometry.coordinates))
  const sites = []
  const curve = []
  const maxNew = Math.min(MAX_NEW, towns.features.length)
  for (let k = 1; k <= maxNew; k++) {
    const { output } = await wb('location_allocation_network', { input: net, demand_points: demand, facilities: candidates, facility_count: H + k, demand_weight_field: 'people', required_facility_field: 'existing', ...route })
    // The existing hospitals stay, so a cell's best open time (above) is there in every solution
    const best = Float64Array.from(minutes.open)
    const servedBy = new Map()
    for (const f of output.features) {
      const { DEMAND_FID: d, FACILITY_FID: fac } = f.properties
      const COST = f.properties.COST + walkMin(cellWalk[d] + candWalk[fac])
      if (COST >= best[d]) continue
      best[d] = COST
      if (fac >= H) servedBy.set(fac, (servedBy.get(fac) ?? 0) + cells[d].people)
    }
    const reached = cells.reduce((t, c, i) => t + (best[i] <= LIMIT ? c.people : 0), 0)
    const served = cells.reduce((t, c, i) => t + (best[i] < NO_ROUTE ? c.people : 0), 0)
    const weighted = served ? cells.reduce((t, c, i) => t + (best[i] < NO_ROUTE ? c.people * best[i] : 0), 0) / served : 0
    curve.push({ k, within: reached, mean: r1(weighted) })
    for (const [fac, n] of servedBy) {
      const f = candidates.features[fac]
      sites.push({ type: 'Feature', properties: { k, name: f.properties.name, served: n, within_30: reached, within_30_pct: r1((reached / people) * 100), mean_min: r1(weighted) }, geometry: f.geometry })
    }
  }
  const firstK = new Map()
  for (const f of sites) if (!firstK.has(f.properties.name)) firstK.set(f.properties.name, f.properties.k)
  for (const f of sites) f.properties.first_k = firstK.get(f.properties.name)

  // 4. Betweenness centrality on the main roads
  let central = fc([])
  if (mainRoads.features.length > 1) {
    const { output: cen } = await wb('network_centrality_metrics', { input: mainRoads, edge_cost_field: 'cost' })
    const maxB = Math.max(...cen.features.map((f) => f.properties.BETWEENNESS)) || 1
    central = fc(
      cen.features
        .filter((f) => f.properties.BETWEENNESS >= 0.05 * maxB)
        .map((f) => ({ type: 'Feature', properties: { betweenness: Math.round((f.properties.BETWEENNESS / maxB) * 1000) / 1000, degree: f.properties.DEGREE, closeness: Number(f.properties.CLOSENESS.toPrecision(3)) }, geometry: { type: 'Point', coordinates: f.geometry.coordinates.map(r4) } }))
        .sort((a, b) => a.properties.betweenness - b.properties.betweenness),
    )
  }

  // 5. Connected components and the topology audit
  const { output: comp } = await wb('network_connected_components', { input: roads })
  const compKm = new Map()
  for (const f of comp.features) compKm.set(f.properties.COMP_ID, (compKm.get(f.properties.COMP_ID) ?? 0) + f.properties.km)
  const mainComp = [...compKm].sort((a, b) => b[1] - a[1])[0][0]
  const islands = fc(comp.features.filter((f) => f.properties.COMP_ID !== mainComp).map((f) => ({ type: 'Feature', properties: { kind: f.properties.kind, component: f.properties.COMP_ID, component_km: r1(compKm.get(f.properties.COMP_ID)), km: f.properties.km }, geometry: line(f.geometry.coordinates) })))
  const { report: audit } = await wb('network_topology_audit', { input: roads }, ['output', 'report'])

  // 6. Hospitals each town hall reaches within an hour
  let access = fc([])
  if (towns.features.length) {
    const { output: acc } = await wb('network_accessibility_metrics', { input: roads, origins: towns, destinations: hospitals, impedance_cutoff: 60, ...route })
    access = fc(acc.features.map((f) => ({ type: 'Feature', properties: { name: f.properties.name, hospitals_60: f.properties.ACCESSIBILITY }, geometry: { type: 'Point', coordinates: f.geometry.coordinates.map(r4) } })))
  }

  out('roads', roads)
  out('main-roads', mainRoads)
  out('hospitals', hospitals)
  out('towns', towns)
  out('demand', demand)
  out('candidates', candidates)
  out('cells', cellFc)
  out('routes', routes)
  out('sites', fc(sites))
  out('central', central)
  out('islands', islands)
  out('access', access)
  Object.assign(summary, {
    within: { open: within('open'), flood: within('flood'), slide: within('slide') },
    noRouteBy: { open: noRoute('open'), flood: noRoute('flood'), slide: noRoute('slide') },
    lost: { flood: cellFc.features.reduce((t, f) => t + f.properties.lost_flood * f.properties.people, 0), slide: cellFc.features.reduce((t, f) => t + f.properties.lost_slide * f.properties.people, 0) },
    curve,
    maxNew,
    topology: { components: audit.component_count, deadEnds: audit.dead_end_node_count, largestShare: r1(audit.largest_component_node_share * 100), nodes: audit.node_count, cutOffKm: roadKm(islands.features) },
    towns60: { none: access.features.filter((f) => f.properties.hospitals_60 === 0).length },
    routeMinutes: routes.features.length ? Math.max(...routes.features.map((f) => f.properties.minutes)) : null,
    seconds: Math.round((Date.now() - t0) / 1000),
  })
  writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 1) + '\n')
  const mb = readdirSync(dir).reduce((s, f) => s + readFileSync(`${dir}/${f}`).length, 0) / 1e6
  console.log(`${u.name}: ${summary.roads.km} km, ${H} hospitals, ${cells.length} cells, ${people.toLocaleString()} people; within 30 min ${r1((summary.within.open / people) * 100)}% -> flood ${r1((summary.within.flood / people) * 100)}%; ${summary.seconds} s, ${mb.toFixed(1)} MB`)
  return summary
}

mkdirSync(OUT, { recursive: true })
for (const [ui, u] of units.entries()) {
  if (only.length && !only.includes(u.slug)) continue
  if (!force && existsSync(`${OUT}/${u.slug}/summary.json`)) continue
  await analyse(ui)
}

// The province outlines, and every summary in one file
const all = units.filter((u) => existsSync(`${OUT}/${u.slug}/summary.json`)).map((u) => json(`${OUT}/${u.slug}/summary.json`))
writeFileSync(
  `${OUT}/areas.geojson`,
  JSON.stringify(fc(units.map((u) => ({ type: 'Feature', properties: { name: u.name, slug: u.slug, region: u.region }, geometry: { type: 'MultiPolygon', coordinates: u.polys.map((p) => p.map((ring) => ring.map(([x, y]) => [r4(x), r4(y)]))) } })))),
)
writeFileSync('src/data/network-provinces.json', JSON.stringify({ limit: LIMIT, noRoute: NO_ROUTE, snapMetres: SNAP_M, snapDegrees: SNAP_DEG, walk: WALK, maxNew: MAX_NEW, pieceKm: PIECE_KM, wasm: JSON.parse(readFileSync('node_modules/geolibre-wasm/package.json', 'utf8')).version, provinces: all }, null, 1) + '\n')
console.log(`${all.length} of ${units.length} provinces summarised`)
