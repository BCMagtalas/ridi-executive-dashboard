// Natural hazards over the infrastructure and the people of each region.
//
//   node scripts/build-hazards.mjs <river.tif> <coast.tif> <landslide.tif> <wind.tif> <faults.geojson> [--engine=js] [--out=dir]
//
// Sources (all open):
//   river.tif      Aqueduct Floods v2, riverine, historical (WATCH 1980), 100-year return period
//                  inunriver_historical_000000000WATCH_1980_rp00100.tif (WRI, CC BY 4.0)
//                  https://aqueduct.wridata.org/AqueductFloods20/index.html
//   coast.tif      Aqueduct Floods v2, coastal, historical, no subsidence, 100-year
//                  inuncoast_historical_nosub_hist_rp0100_0.tif (WRI, CC BY 4.0)
//   landslide.tif  NASA Global Landslide Susceptibility Map, classes 1 to 5 (public domain)
//                  https://gpm.nasa.gov/sites/default/files/downloads/global-landslide-susceptibility-map-2-27-23.tif
//   wind.tif       STORM tropical cyclone wind speed return periods, West Pacific, 100-year (m/s, CC0)
//                  STORM_FIXED_RETURN_PERIODS_WP_100_YR_RP.tif in STORM_FIXED_RETURN_PERIODS_PRESENT_TIF.zip,
//                  https://doi.org/10.4121/12705164
//   faults.geojson GEM Global Active Faults Database, harmonized (CC BY-SA 4.0)
//                  https://github.com/GEMScienceTools/gem-global-active-faults
//
// Each raster is resampled with GDAL to one Web Mercator grid of 1 km cells and sorted into the
// classes in src/data/hazard-defs.json. The classes, the class under each person and piece of
// infrastructure, and the distance to the faults are worked out by Whitebox tools
// (hazards-whitebox.mjs), the engine GeoLibre runs; --engine=js does the same in this script, for a
// check (write it with --out=<dir> and compare the summaries with scripts/compare-hazards.mjs).
// Writes:
//   public/hazards/<id>.png          the classes as a palette image, drawn on the map and read by the app
//   public/hazards/faults.geojson    active faults in and near the Philippines
//   src/data/hazard-summary.json     people and infrastructure exposed, per region and nationally
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { cellToChildren, cellToLatLng } from 'h3-js'
import { regions } from './regions.mjs'
import { classesOf, nearFaults, sample } from './hazards-whitebox.mjs'

const args = process.argv.slice(2)
const paths = args.filter((a) => !a.startsWith('--'))
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const engine = opt('engine', 'whitebox')
const outDir = opt('out', null)
if (paths.length < 5 || !['whitebox', 'js'].includes(engine)) throw new Error('usage: node scripts/build-hazards.mjs river.tif coast.tif landslide.tif wind.tif faults.geojson [--engine=whitebox|js] [--out=dir]')
const [riverPath, coastPath, slidePath, windPath, faultPath] = paths
const DEFS = JSON.parse(readFileSync('src/data/hazard-defs.json', 'utf8'))
const { x0, y0, x1, y1, res } = DEFS.grid
const W = Math.round((x1 - x0) / res)
const H = Math.round((y1 - y0) / res)
const tmp = mkdtempSync(join(tmpdir(), 'ridi-haz-'))
const CODES = regions.map((r) => r.code)

/** A raster on the common grid as Float32 values, row by row from the north */
function warp(path, name, method, nodata) {
  const out = join(tmp, `${name}.bin`)
  const tif = join(tmp, `${name}.tif`)
  const args = ['-q', '-overwrite', '-t_srs', 'EPSG:3857', '-te', x0, y0, x1, y1, '-tr', res, res, '-r', method, '-ot', 'Float32']
  if (nodata !== undefined) args.push('-srcnodata', String(nodata), '-dstnodata', '-9999')
  execFileSync('gdalwarp', [...args.map(String), path, tif])
  execFileSync('gdal_translate', ['-q', '-of', 'ENVI', tif, out])
  const b = readFileSync(out)
  const a = new Float32Array(b.buffer, b.byteOffset, b.length / 4)
  if (a.length !== W * H) throw new Error(`${name}: ${a.length} cells, expected ${W * H}`)
  return a
}

/** Values to classes 0..n: 0 below the first break */
function classify(values, breaks) {
  const out = new Uint8Array(values.length)
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!(v > -9998)) continue
    let c = 0
    for (let k = 0; k < breaks.length; k++) if (v >= breaks[k] - 1e-6) c = k + 1
    out[i] = c
  }
  return out
}

// A minimal palette PNG: class 0 transparent, each class its colour
function png(classes, colors) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf) => {
    let c = 0xffffffff
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(W, 0)
  ihdr.writeUInt32BE(H, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 3 // palette
  const rgb = [[0, 0, 0], ...colors.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))]
  const plte = Buffer.from(rgb.flat())
  const trns = Buffer.from([0, ...colors.map(() => 255)])
  const raw = Buffer.alloc((W + 1) * H)
  for (let y = 0; y < H; y++) {
    raw[y * (W + 1)] = 0
    for (let x = 0; x < W; x++) raw[y * (W + 1) + 1 + x] = classes[y * W + x]
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('PLTE', plte),
    chunk('tRNS', trns),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const def = (id) => DEFS.hazards.find((h) => h.id === id)
const raw = {
  river: warp(riverPath, 'river', 'average', -9999),
  coast: warp(coastPath, 'coast', 'average', -9999),
  landslide: warp(slidePath, 'landslide', 'mode', 127),
  wind: warp(windPath, 'wind', 'bilinear'),
}
const windRaw = raw.wind
const grids = {}
const ascs = {}
for (const id of Object.keys(raw)) {
  if (engine === 'js') grids[id] = classify(raw[id], def(id).breaks)
  else ({ classes: grids[id], asc: ascs[id] } = await classesOf(readFileSync(join(tmp, `${id}.tif`)), def(id).breaks, W, H))
}
const HZ_DIR = outDir ?? 'public/hazards'
mkdirSync(HZ_DIR, { recursive: true })
for (const [id, g] of Object.entries(grids)) writeFileSync(`${HZ_DIR}/${id}.png`, png(g, def(id).colors))

// Web Mercator metres to a grid cell
const MR = 6378137
const cellOf = (lon, lat) => {
  const mx = (lon * Math.PI * MR) / 180
  const my = MR * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
  const cx = Math.floor((mx - x0) / res)
  const cy = Math.floor((y1 - my) / res)
  return cx < 0 || cy < 0 || cx >= W || cy >= H ? -1 : cy * W + cx
}

// Active faults near the islands, densified to vertices every 200 m for distance lookups
const BOX = [116, 4, 127.5, 21.5]
const near = ([x, y]) => x >= BOX[0] && x <= BOX[2] && y >= BOX[1] && y <= BOX[3]
const gem = JSON.parse(readFileSync(faultPath, 'utf8'))
const faults = []
for (const f of gem.features) {
  const g = f.geometry
  if (!g) continue
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
  const keep = lines.filter((l) => l.some(near))
  if (!keep.length) continue
  const r5 = (v) => Math.round(v * 1e5) / 1e5
  faults.push({
    type: 'Feature',
    properties: { name: f.properties.name && f.properties.name !== 'None' ? f.properties.name : '', slip: f.properties.slip_type && f.properties.slip_type !== 'None' ? f.properties.slip_type : '' },
    geometry: { type: 'MultiLineString', coordinates: keep.map((l) => l.map(([x, y]) => [r5(x), r5(y)])) },
  })
}
const faultFc = { type: 'FeatureCollection', features: faults }
writeFileSync(`${HZ_DIR}/faults.geojson`, JSON.stringify(faultFc))

const KM = 111.32
const B = 0.02 // bucket size in degrees, about 2.2 km
const buckets = new Map()
const bkey = (bx, by) => bx * 10000 + by
for (const f of faults)
  for (const l of f.geometry.coordinates)
    for (let i = 1; i < l.length; i++) {
      const [ax, ay] = l[i - 1]
      const [bx, by] = l[i]
      const len = Math.hypot((bx - ax) * KM * Math.cos((ay * Math.PI) / 180), (by - ay) * KM)
      const n = Math.max(1, Math.ceil(len / 0.2))
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n
        const y = ay + ((by - ay) * k) / n
        const key = bkey(Math.floor(x / B), Math.floor(y / B))
        let b = buckets.get(key)
        if (!b) buckets.set(key, (b = []))
        b.push(x, y)
      }
    }
/** Whether a point lies within FAULT_KM of a mapped fault */
const FAULT_KM = DEFS.faultKm
function nearFault(lon, lat) {
  const bx = Math.floor(lon / B)
  const by = Math.floor(lat / B)
  const cos = Math.cos((lat * Math.PI) / 180)
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      const b = buckets.get(bkey(bx + dx, by + dy))
      if (!b) continue
      for (let i = 0; i < b.length; i += 2) if (Math.hypot((b[i] - lon) * KM * cos, (b[i + 1] - lat) * KM) <= FAULT_KM) return true
    }
  return false
}

// Which hazards reach a point: river, coast, landslide and wind by class, fault by distance
const IDS = DEFS.hazards.map((h) => h.id)
function hits(lon, lat) {
  const c = cellOf(lon, lat)
  return IDS.map((id) => (id === 'fault' ? nearFault(lon, lat) : c >= 0 && grids[id][c] >= def(id).from))
}

// Tallies per region: totals and the exposed share of each, people and each infrastructure layer
const blank = () => Object.fromEntries(['pop', ...DEFS.layers].map((k) => [k, 0]))
const tally = Object.fromEntries([...CODES, 'PH'].map((c) => [c, { total: blank(), ...Object.fromEntries(IDS.map((id) => [id, blank()])), windSum: 0 }]))
// Every sample point first (region, what, how much, where), then the hazards at all of them at once
const smp = { code: [], key: [], amount: [], lon: [], lat: [] }
function add(code, key, amount, lon, lat) {
  if (!tally[code]) return
  smp.code.push(code)
  smp.key.push(key)
  smp.amount.push(amount)
  smp.lon.push(lon)
  smp.lat.push(lat)
}

// People: each resolution-7 cell split evenly over its seven resolution-8 children (about 0.7 km²)
const P = JSON.parse(readFileSync('public/infra/population.json', 'utf8'))
P.h3.forEach((h, i) => {
  const kids = cellToChildren(h, 8)
  for (const k of kids) {
    const [lat, lon] = cellToLatLng(k)
    add(P.regions[P.r[i]], 'pop', P.pop[i] / kids.length, lon, lat)
  }
})

// Facilities by their point; lines in pieces of at most 250 m, each counted at its middle
for (const id of DEFS.layers) {
  const fc = JSON.parse(readFileSync(`public/infra/${id}.geojson`, 'utf8'))
  for (const f of fc.features) {
    const g = f.geometry
    const r = f.properties.r
    if (g.type === 'Point') add(r, id, 1, g.coordinates[0], g.coordinates[1])
    else {
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
      for (const l of lines)
        for (let i = 1; i < l.length; i++) {
          const [ax, ay] = l[i - 1]
          const [bx, by] = l[i]
          const len = Math.hypot((bx - ax) * KM * Math.cos((ay * Math.PI) / 180), (by - ay) * KM)
          const n = Math.max(1, Math.ceil(len / 0.25))
          for (let k = 0; k < n; k++) add(r, id, len / n, ax + ((bx - ax) * (k + 0.5)) / n, ay + ((by - ay) * (k + 0.5)) / n)
        }
    }
  }
}

// The hazards at every point: flags per hazard, and the raw typhoon wind for the mean
const S = smp.lon.length
const flags = IDS.map(() => new Uint8Array(S))
const windAt = new Float32Array(S)
console.log(`${S} sample points (${engine})`)
if (engine === 'js') {
  for (let i = 0; i < S; i++) {
    const h = hits(smp.lon[i], smp.lat[i])
    IDS.forEach((_, k) => (flags[k][i] = h[k] ? 1 : 0))
    const c = cellOf(smp.lon[i], smp.lat[i])
    windAt[i] = c >= 0 ? windRaw[c] : 0
  }
} else {
  const mx = Float64Array.from(smp.lon, (lon) => (lon * Math.PI * MR) / 180)
  const my = Float64Array.from(smp.lat, (lat) => MR * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)))
  const rasterIds = IDS.filter((id) => id !== 'fault')
  const rasters = Object.fromEntries(rasterIds.map((id) => [`${id}.asc`, ascs[id]]))
  rasters['wind_raw.tif'] = readFileSync(join(tmp, 'wind.tif'))
  const vals = await sample(rasters, mx, my)
  rasterIds.forEach((id, k) => {
    const f = flags[IDS.indexOf(id)]
    const from = def(id).from
    for (let i = 0; i < S; i++) f[i] = vals[k][i] >= from ? 1 : 0
  })
  windAt.set(vals[rasterIds.length])
  if (IDS.includes('fault')) flags[IDS.indexOf('fault')] = await nearFaults(faultFc, Float64Array.from(smp.lon), Float64Array.from(smp.lat), FAULT_KM)
}
for (let i = 0; i < S; i++) {
  const key = smp.key[i]
  const amount = smp.amount[i]
  for (const t of [tally[smp.code[i]], tally.PH]) {
    t.total[key] += amount
    IDS.forEach((id, k) => {
      if (flags[k][i]) t[id][key] += amount
    })
    if (key === 'pop') t.windSum += amount * (windAt[i] > 0 ? windAt[i] : 0)
  }
}

const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'pop' || !['roads', 'rail', 'power_lines'].includes(k) ? Math.round(v) : Math.round(v * 10) / 10]))
const toLonLat = (mx, my) => [(mx / MR) * (180 / Math.PI), (Math.atan(Math.sinh(my / MR)) * 180) / Math.PI].map((v) => Math.round(v * 1e6) / 1e6)
const summary = {
  engine: engine === 'js' ? 'build-hazards.mjs' : 'Whitebox reclass, extract_raster_values_at_points, near (geolibre-wasm)',
  sources: {
    river: 'Aqueduct Floods v2 (WRI), riverine, historical climate, 100-year return period, CC BY 4.0',
    coast: 'Aqueduct Floods v2 (WRI), coastal, historical, no subsidence, 100-year return period, CC BY 4.0',
    landslide: 'NASA Global Landslide Susceptibility Map (Stanley and Kirschbaum 2017), public domain',
    wind: 'STORM tropical cyclone wind speed return periods (Bloemendaal et al. 2020), West Pacific, CC0',
    fault: 'GEM Global Active Faults Database (Styron and Pagani 2020), CC BY-SA 4.0',
  },
  // Corners of the hazard images, north-west first, as MapLibre wants them
  corners: [toLonLat(x0, y1), toLonLat(x1, y1), toLonLat(x1, y0), toLonLat(x0, y0)],
  size: [W, H],
  regions: Object.fromEntries(
    Object.entries(tally).map(([code, t]) => [
      code,
      {
        total: round(t.total),
        ...Object.fromEntries(IDS.map((id) => [id, round(t[id])])),
        windMean: t.total.pop ? Math.round((t.windSum / t.total.pop) * 10) / 10 : 0,
      },
    ]),
  ),
}
writeFileSync(outDir ? `${outDir}/hazard-summary.json` : 'src/data/hazard-summary.json', JSON.stringify(summary, null, 1))
console.log(`grid ${W} x ${H}; ${faults.length} faults`)
const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '-')
for (const code of [...CODES, 'PH']) {
  const s = summary.regions[code]
  console.log(code.padEnd(6), IDS.map((id) => `${id} ${pct(s[id].pop, s.total.pop)}`).join('  '), ` wind ${(s.windMean * 3.6).toFixed(0)} km/h`)
}
