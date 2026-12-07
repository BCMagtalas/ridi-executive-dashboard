// Hazard exposure for build-hazards.mjs by Whitebox tools (geolibre-wasm, the engine GeoLibre runs),
// on the grids GDAL has put the sources on (Web Mercator, 1 km):
//   reclass                          the hazard classes of each grid, from hazard-defs.json's breaks
//   extract_raster_values_at_points  the class (and the raw typhoon wind) under every sample point
//   reproject_vector, near           points within FAULT_KM of a mapped active fault, measured to the
//                                    fault line in UTM zone 51N (EPSG:32651; written as shapefiles,
//                                    since Whitebox writes GeoJSON back in WGS 84)
// The classes and lookups give the same answer as build-hazards.mjs's own; the fault distance is
// to the line itself rather than to vertices every 200 m, so a few points 1.99 km away count.

import { readFileSync } from 'node:fs'
import { initTools, runTool } from '../node_modules/geolibre-wasm/tools.mjs'

let ready = null
async function wb(tool, args, input) {
  ready ??= initTools(readFileSync('node_modules/geolibre-wasm/geolibre-cli.wasm'))
  await ready
  const r = await runTool(tool, { args, input })
  if (r.exitCode !== 0) throw new Error(`${tool}: ${r.stdout.slice(-3).join(' ').slice(0, 500)}`)
  return r.files
}
const enc = (o) => new TextEncoder().encode(typeof o === 'string' ? o : JSON.stringify(o))
const dec = (b) => new TextDecoder().decode(b)
const BATCH = 200000

/** Classes 0..n of a GeoTIFF on the grid (0 below the first break and where there is no data) */
export async function classesOf(tifBytes, breaks, W, H) {
  const lo = (k) => breaks[k] - 1e-6
  const rows = [[0, -9998, lo(0)], ...breaks.map((_, k) => [k + 1, lo(k), k + 1 < breaks.length ? lo(k + 1) : 1e30])]
  const files = await wb('reclass', ['--input=/work/r.tif', `--reclass_values=${JSON.stringify(rows)}`, '--output=/work/c.asc'], { 'r.tif': tifBytes })
  const text = dec(files['c.asc'])
  const lines = text.split('\n')
  const head = Object.fromEntries(lines.slice(0, 6).map((l) => l.trim().split(/\s+/)).map(([k, v]) => [k.toLowerCase(), Number(v)]))
  if (head.ncols !== W || head.nrows !== H) throw new Error(`reclass: ${head.ncols} x ${head.nrows}, expected ${W} x ${H}`)
  const out = new Uint8Array(W * H)
  let i = 0
  for (const l of lines.slice(6))
    for (const v of l.trim().split(/\s+/)) {
      if (v === '') continue
      const n = Number(v)
      out[i++] = n === head.nodata_value || !(n > 0) ? 0 : n
    }
  if (i !== W * H) throw new Error(`reclass: ${i} values`)
  return { classes: out, asc: files['c.asc'] }
}

/** A class image (row by row from the top, on the hazard grid from x0, y1 at res metres) as an ASCII grid Whitebox reads */
export function classAsc(cls, w, h, x0, y1, res) {
  const rows = [`ncols ${w}`, `nrows ${h}`, `xllcorner ${x0}`, `yllcorner ${y1 - h * res}`, `cellsize ${res}`, 'NODATA_value -9999']
  for (let y = 0; y < h; y++) rows.push(Array.from(cls.subarray(y * w, (y + 1) * w)).join(' '))
  return enc(rows.join('\n') + '\n')
}

/** Values of each raster ({ name: bytes }, GeoTIFF or ASCII grid) at points given in Web Mercator metres */
export async function sample(rasters, mx, my) {
  const names = Object.keys(rasters)
  const out = names.map(() => new Float32Array(mx.length))
  for (let s = 0; s < mx.length; s += BATCH) {
    const n = Math.min(BATCH, mx.length - s)
    const parts = []
    for (let i = 0; i < n; i++) parts.push(`{"type":"Feature","properties":{},"geometry":{"type":"Point","coordinates":[${mx[s + i]},${my[s + i]}]}}`)
    const pts = `{"type":"FeatureCollection","crs":{"type":"name","properties":{"name":"EPSG:3857"}},"features":[${parts.join(',')}]}`
    const files = await wb('extract_raster_values_at_points', [`--rasters=${names.map((k) => `/work/${k}`).join(',')}`, '--points=/work/p.geojson', '--output=/work/o.geojson'], { ...rasters, 'p.geojson': enc(pts) })
    const f = JSON.parse(dec(files['o.geojson'])).features
    if (f.length !== n) throw new Error(`extract: ${f.length} of ${n} points`)
    for (let i = 0; i < n; i++) names.forEach((_, k) => (out[k][s + i] = f[i].properties[`VALUE${k + 1}`]))
  }
  return out
}

/** Whether each point (lon, lat) is within maxKm of a fault line (faults: GeoJSON in WGS 84) */
export async function nearFaults(faults, lon, lat, maxKm) {
  const F = await wb('reproject_vector', ['--input=/work/i.geojson', '--epsg=32651', '--output=/work/f.shp'], { 'i.geojson': enc(faults) })
  const out = new Uint8Array(lon.length)
  for (let s = 0; s < lon.length; s += BATCH) {
    const n = Math.min(BATCH, lon.length - s)
    const parts = []
    for (let i = 0; i < n; i++) parts.push(`{"type":"Feature","properties":{"i":${i}},"geometry":{"type":"Point","coordinates":[${lon[s + i]},${lat[s + i]}]}}`)
    const P = await wb('reproject_vector', ['--input=/work/i.geojson', '--epsg=32651', '--output=/work/p.shp'], { 'i.geojson': enc(`{"type":"FeatureCollection","features":[${parts.join(',')}]}`) })
    const files = await wb('near', ['--input=/work/p.shp', '--near=/work/f.shp', `--max_distance=${maxKm * 1000}`, '--output=/work/o.geojson'], { ...P, ...F })
    const f = JSON.parse(dec(files['o.geojson'])).features
    if (f.length !== n) throw new Error(`near: ${f.length} of ${n} points`)
    for (const g of f) {
      const { i, NEAR_FID, NEAR_DIST } = g.properties
      if (NEAR_FID != null && NEAR_FID >= 0 && typeof NEAR_DIST === 'number' && NEAR_DIST <= maxKm * 1000) out[s + i] = 1
    }
  }
  return out
}
