// The Masbate network lab (build-network.mjs) for every province, with the same Whitebox network
// tools (geolibre-wasm), so each province gets its own GeoLibre project (build-geolibre.mjs).
//
// What changes from Masbate, so 83 provinces fit in a few tens of megabytes:
// - Roads: every class but residential streets, living streets and tracks, simplified harder (about
//   55 m) and cut into pieces of at most 2 km. Each piece keeps `cost` (minutes per metre) and the
//   closure fields `none`, `flood` and `landslide`, as in Masbate.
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
import { SPEED, km } from './road-graph.mjs'
import { initTools, runTool } from '../node_modules/geolibre-wasm/tools.mjs'

const args = process.argv.slice(2)
const force = args.includes('--force')
const [roadsPath, provDir, ...only] = args.filter((a) => a !== '--force')
if (!roadsPath || !provDir) throw new Error('usage: node scripts/build-network-provinces.mjs roads.geojsonl provinces-dir [slug ...] [--force]')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const LIMIT = 30
const NO_ROUTE = 9999
const SNAP_M = 5000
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

// ---- A 0.01-degree grid: the province each cell's centre is in (scanline fill), and per province
//      the cells within 10 km of it
const G = 0.01
const LON0 = 116
const LAT0 = 4.4
const W = 1120
const H = 1690
const R = 9 // cells, about 10 km
const core = new Int16Array(W * H).fill(-1)
units.forEach((u, ui) => {
  const rows = new Map()
  for (const poly of u.polys)
    for (const ring of poly)
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1]
        const [bx, by] = ring[i]
        if (ay === by) continue
        const y0 = Math.ceil((Math.min(ay, by) - LAT0) / G - 0.5)
        const y1 = Math.floor((Math.max(ay, by) - LAT0) / G - 0.5)
        for (let y = y0; y <= y1; y++) {
          const lat = LAT0 + (y + 0.5) * G
          if (lat < Math.min(ay, by) || lat >= Math.max(ay, by)) continue
          const x = ax + ((lat - ay) / (by - ay)) * (bx - ax)
          if (!rows.has(y)) rows.set(y, [])
          rows.get(y).push(x)
        }
      }
  for (const [y, xs] of rows) {
    if (y < 0 || y >= H) continue
    xs.sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.max(0, Math.ceil((xs[i] - LON0) / G - 0.5))
      const x1 = Math.min(W - 1, Math.floor((xs[i + 1] - LON0) / G - 0.5))
      for (let x = x0; x <= x1; x++) core[y * W + x] = ui
    }
  }
})
const disc = []
for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= R * R) disc.push([dx, dy])
const BIN = 10
const BW = Math.ceil(W / BIN)
const bins = new Map()
units.forEach((u, ui) => {
  let x0 = W
  let y0 = H
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (core[y * W + x] === ui) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) throw new Error(`${u.name}: no grid cells`)
  const m = { x0: x0 - R, y0: y0 - R, w: x1 - x0 + 1 + 2 * R, h: y1 - y0 + 1 + 2 * R }
  m.mask = new Uint8Array(m.w * m.h)
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (core[y * W + x] !== ui) continue
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => core[(y + dy) * W + x + dx] !== ui)
      for (const [dx, dy] of edge ? disc : [[0, 0]]) m.mask[(y + dy - m.y0) * m.w + x + dx - m.x0] = 1
    }
  u.m = m
  u.bbox = [r4(LON0 + x0 * G), r4(LAT0 + y0 * G), r4(LON0 + (x1 + 1) * G), r4(LAT0 + (y1 + 1) * G)]
  for (let by = Math.floor(m.y0 / BIN); by <= Math.floor((m.y0 + m.h) / BIN); by++)
    for (let bx = Math.floor(m.x0 / BIN); bx <= Math.floor((m.x0 + m.w) / BIN); bx++) {
      const k = by * BW + bx
      if (!bins.has(k)) bins.set(k, [])
      bins.get(k).push(ui)
    }
})
const cellOf = (lon, lat) => [Math.floor((lon - LON0) / G), Math.floor((lat - LAT0) / G)]
const near = (lon, lat) => {
  const [x, y] = cellOf(lon, lat)
  const out = []
  for (const ui of bins.get(Math.floor(y / BIN) * BW + Math.floor(x / BIN)) ?? []) {
    const m = units[ui].m
    const lx = x - m.x0
    const ly = y - m.y0
    if (lx >= 0 && ly >= 0 && lx < m.w && ly < m.h && m.mask[ly * m.w + lx]) out.push(ui)
  }
  return out
}
// The province a point is in, or the nearest within 10 km (the boundaries are simplified)
const home = (lon, lat) => {
  const [x, y] = cellOf(lon, lat)
  if (x < 0 || y < 0 || x >= W || y >= H) return -1
  if (core[y * W + x] >= 0) return core[y * W + x]
  let best = -1
  let bd = Infinity
  for (const [dx, dy] of disc) {
    const xx = x + dx
    const yy = y + dy
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue
    const ui = core[yy * W + xx]
    if (ui >= 0 && dx * dx + dy * dy < bd) {
      bd = dx * dx + dy * dy
      best = ui
    }
  }
  return best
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
const exposed = (id, lon, lat) => {
  const g = grids[id]
  const cx = Math.floor(((lon * Math.PI * MR) / 180 - x0) / res)
  const cy = Math.floor((y1 - MR * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / res)
  return cx >= 0 && cy >= 0 && cx < g.w && cy < g.h && g.cls[cy * g.w + cx] >= from[id]
}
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

// ---- Roads, read once and binned by province (coordinates as integers of 1e-5 degree)
const ways = []
for (const u of units) u.ways = []
for await (const line of createInterface({ input: createReadStream(roadsPath) })) {
  if (!line.startsWith('{')) continue
  const f = JSON.parse(line.replace(/,$/, ''))
  const kind = f.properties.h
  if (!KEEP.has(kind) || f.geometry?.type !== 'LineString' || f.geometry.coordinates.length < 2) continue
  const c = new Int32Array(f.geometry.coordinates.length * 2)
  const at = new Set()
  f.geometry.coordinates.forEach(([x, y], i) => {
    c[2 * i] = Math.round(x * 1e5)
    c[2 * i + 1] = Math.round(y * 1e5)
    for (const ui of near(x, y)) at.add(ui)
  })
  if (!at.size) continue
  const wi = ways.push({ kind, c }) - 1
  for (const ui of at) units[ui].ways.push(wi)
}
console.log(`${ways.length} roads`)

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
  ALL_CELLS.push({ h3, lon: r4(lon), lat: r4(lat), people: POP.pop[i], ui: home(lon, lat) })
})
const townHome = ALL_TOWNS.map((f) => home(...f.geometry.coordinates))
const hospNear = ALL_HOSP.map((f) => near(...f.geometry.coordinates))
const hospHome = ALL_HOSP.map((f) => home(...f.geometry.coordinates))
console.log(`${ALL_HOSP.length} hospitals, ${ALL_TOWNS.length} town halls, ${ALL_CELLS.length} cells; ${ALL_CELLS.filter((c) => c.ui < 0).length} cells in no province`)

// ---- Whitebox
await initTools(readFileSync('node_modules/geolibre-wasm/geolibre-cli.wasm'))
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
const route = { edge_cost_field: 'cost', max_snap_distance: SNAP_M }

async function analyse(ui) {
  const u = units[ui]
  const t0 = Date.now()
  const list = u.ways.map((i) => ways[i])
  const roads = fc(
    network(list, EPS, PIECE_KM).map((p) => {
      const h = flags(p.c)
      return { type: 'Feature', properties: { kind: p.kind, km: Math.round(p.km * 1000) / 1000, cost: cost(p.kind), none: 0, flood: h.river || h.coast ? 1 : 0, landslide: h.landslide }, geometry: line(p.c) }
    }),
  )
  // Drop fragments joined to nothing under MIN_COMP_KM: stubs whose links are residential streets,
  // which would otherwise catch the nearest-node snap of a whole town and leave it with no route
  const parent = new Map()
  const find = (k) => {
    while (parent.get(k) !== k) {
      parent.set(k, parent.get(parent.get(k)))
      k = parent.get(k)
    }
    return k
  }
  for (const f of roads.features) {
    const ks = f.geometry.coordinates.map(([x, y]) => `${x},${y}`)
    for (const k of ks) if (!parent.has(k)) parent.set(k, k)
    for (const k of ks.slice(1)) parent.set(find(k), find(ks[0]))
  }
  const compLen = new Map()
  const rootOf = (f) => find(`${f.geometry.coordinates[0][0]},${f.geometry.coordinates[0][1]}`)
  for (const f of roads.features) compLen.set(rootOf(f), (compLen.get(rootOf(f)) ?? 0) + f.properties.km)
  const dropped = roads.features.filter((f) => compLen.get(rootOf(f)) < MIN_COMP_KM)
  roads.features = roads.features.filter((f) => compLen.get(rootOf(f)) >= MIN_COMP_KM)
  let mainList = list.filter((w) => MAIN.has(w.kind))
  if (mainList.length < 40) mainList = list.filter((w) => MAIN_WIDE.has(w.kind))
  const mainRoads = fc(network(mainList, EPS * 2, Infinity).map((p) => ({ type: 'Feature', properties: { kind: p.kind, km: Math.round(p.km * 1000) / 1000, cost: cost(p.kind) }, geometry: line(p.c) })))

  const hospitals = fc(
    ALL_HOSP.flatMap((f, i) => (hospNear[i].includes(ui) ? [{ type: 'Feature', properties: { name: f.properties.name || 'Hospital', existing: true, inside: hospHome[i] === ui ? 1 : 0 }, geometry: { type: 'Point', coordinates: f.geometry.coordinates.map(r4) } }] : [])),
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
    roads: { pieces: roads.features.length, km: roadKm(roads.features), droppedKm: roadKm(dropped), droppedPieces: dropped.length, floodKm: roadKm(roads.features.filter((f) => f.properties.flood)), landslideKm: roadKm(roads.features.filter((f) => f.properties.landslide)), mainKm: roadKm(mainRoads.features) },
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

  // 1. Closest hospital from every cell, three scenarios
  const SCEN = { open: 'none', flood: 'flood', slide: 'landslide' }
  const minutes = {}
  for (const [s, field] of Object.entries(SCEN)) {
    const { output } = await wb('closest_facility_network', { input: roads, incidents: demand, facilities: hospitals, ...route, blocked_field: field })
    const m = new Float64Array(cells.length).fill(NO_ROUTE)
    for (const f of output.features) m[f.properties.INCIDENT_FID] = Math.min(m[f.properties.INCIDENT_FID], f.properties.COST)
    minutes[s] = m
  }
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
  const sites = []
  const curve = []
  const maxNew = Math.min(MAX_NEW, towns.features.length)
  for (let k = 1; k <= maxNew; k++) {
    const { output } = await wb('location_allocation_network', { input: roads, demand_points: demand, facilities: candidates, facility_count: H + k, demand_weight_field: 'people', required_facility_field: 'existing', ...route })
    const best = new Float64Array(cells.length).fill(NO_ROUTE)
    const servedBy = new Map()
    for (const f of output.features) {
      const { DEMAND_FID: d, FACILITY_FID: fac, COST } = f.properties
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
writeFileSync('src/data/network-provinces.json', JSON.stringify({ limit: LIMIT, noRoute: NO_ROUTE, snapMetres: SNAP_M, maxNew: MAX_NEW, pieceKm: PIECE_KM, wasm: JSON.parse(readFileSync('node_modules/geolibre-wasm/package.json', 'utf8')).version, provinces: all }, null, 1) + '\n')
console.log(`${all.length} of ${units.length} provinces summarised`)
