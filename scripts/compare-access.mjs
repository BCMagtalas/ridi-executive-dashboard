// Compares access.json (Whitebox near, build-access.mjs) with the straight-line distances the app
// measured itself before it (src/lib/access.ts: great-circle km to the nearest point, power lines as
// points every 500 m) and with the all-season road distance in travel.json, cell by cell and in the
// people beyond each target's default threshold.
//
// Usage: node scripts/compare-access.mjs [access.json]

import { readFileSync } from 'node:fs'
import { cellToLatLng } from 'h3-js'
import { isScheduled } from './scheduled-airports.mjs'

const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const A = json(process.argv[2] ?? 'public/infra/access.json')
const POP = json('public/infra/population.json')
const TRAVEL = json('public/infra/travel.json')
const M = POP.h3.length
const cells = POP.h3.map((h) => {
  const [la, lo] = cellToLatLng(h)
  return [lo, la]
})
const R = 6371.0088
const RAD = Math.PI / 180
const km = (lon1, lat1, lon2, lat2) => {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}
// The app's PointIndex.nearest
function index(lon, lat) {
  const C = 0.1
  const b = new Map()
  for (let i = 0; i < lon.length; i++) {
    const k = `${Math.floor(lon[i] / C)},${Math.floor(lat[i] / C)}`
    if (!b.has(k)) b.set(k, [])
    b.get(k).push(i)
  }
  return (x0, y0, maxKm = 600) => {
    const cx = Math.floor(x0 / C)
    const cy = Math.floor(y0 / C)
    let best = Infinity
    const maxRing = Math.ceil(maxKm / (C * 111 * Math.max(0.2, Math.cos(y0 * RAD)))) + 1
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let x = cx - ring; x <= cx + ring; x++)
        for (let y = cy - ring; y <= cy + ring; y++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== ring) continue
          for (const i of b.get(`${x},${y}`) ?? []) best = Math.min(best, km(x0, y0, lon[i], lat[i]))
        }
      if (best <= ring * C * 111 * Math.cos(y0 * RAD)) break
    }
    return best <= maxKm ? best : Infinity
  }
}
const pts = (layers, kinds, keep) => {
  const lon = []
  const lat = []
  for (const id of layers)
    for (const f of json(`public/infra/${id}.geojson`).features) {
      if (f.geometry?.type !== 'Point' || (kinds && !kinds.includes(f.properties.kind)) || (keep && !keep(f.properties))) continue
      lon.push(f.geometry.coordinates[0])
      lat.push(f.geometry.coordinates[1])
    }
  return [lon, lat]
}
const linePts = (minKv) => {
  const lon = []
  const lat = []
  const add = (line) => {
    for (let i = 0; i < line.length; i++) {
      const [x, y] = line[i]
      lon.push(x)
      lat.push(y)
      if (i + 1 < line.length) {
        const [x2, y2] = line[i + 1]
        const steps = Math.floor(km(x, y, x2, y2) / 0.5)
        for (let s = 1; s <= steps; s++) {
          lon.push(x + ((x2 - x) * s) / (steps + 1))
          lat.push(y + ((y2 - y) * s) / (steps + 1))
        }
      }
    }
  }
  for (const f of json('public/infra/power_lines.geojson').features) {
    const kv = Number(f.properties?.kv)
    if (minKv && (kv ? kv < minKv : minKv > 69)) continue
    const g = f.geometry
    if (g?.type === 'LineString') add(g.coordinates)
    else if (g?.type === 'MultiLineString') g.coordinates.forEach(add)
  }
  return [lon, lat]
}
const REF = {
  hospitals: [['hospitals']], health: [['hospitals', 'health_centres']], schools: [['schools']], universities: [['universities']], ports: [['ports']], airports: [['airports'], null, isScheduled],
  town_centres: [['town_halls'], ['Municipal hall', 'City hall', 'Provincial capitol']], fire_stations: [['fire_stations']], substations: [['substations']], water_works: [['water_works']], telecom: [['telecom']],
}
const DEFAULT_KM = { hospitals: 10, health: 5, schools: 3, universities: 20, ports: 20, airports: 50, town_centres: 10, fire_stations: 10, road: 2, substations: 20, grid: 10, grid230: 20, grid500: 50, water_works: 25, telecom: 10 }
const dec = (s) => new Uint16Array(Buffer.from(s, 'base64').buffer.slice(0))

for (const id of Object.keys(A.targets)) {
  const b = Array.from(dec(A.targets[id]), (v) => (v === 65535 ? Infinity : v / 100))
  let a
  if (id === 'road') a = Array.from(dec(TRAVEL.road), (v) => (v === 65535 ? Infinity : v / 10))
  else {
    const [lon, lat] = id.startsWith('grid') ? linePts({ grid: 69, grid230: 230, grid500: 500 }[id]) : pts(...REF[id])
    const near = index(lon, lat)
    a = cells.map(([x, y]) => near(x, y))
  }
  let close = 0
  let n = 0
  let sum = 0
  let worst = { d: 0 }
  let pa = 0
  let pb = 0
  let P = 0
  const t = DEFAULT_KM[id]
  for (let i = 0; i < M; i++) {
    const p = POP.pop[i]
    P += p
    if (a[i] > t) pa += p
    if (b[i] > t) pb += p
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) continue
    n++
    const d = Math.abs(a[i] - b[i])
    sum += d
    if (d <= 0.05 + 0.002 * a[i]) close++
    if (d > worst.d) worst = { d, i, a: a[i], b: b[i] }
  }
  console.log(`${id.padEnd(13)} within 50 m (+0.2%) ${((close / n) * 100).toFixed(1)}%, mean ${(sum / n).toFixed(3)} km, largest ${worst.d.toFixed(2)} km (cell ${worst.i}: ${worst.a?.toFixed(2)} vs ${worst.b?.toFixed(2)}); beyond ${t} km: ${((pa / P) * 100).toFixed(2)}% vs ${((pb / P) * 100).toFixed(2)}%`)
}
