// Builds the infrastructure layers for the Infrastructure map view from an
// OpenStreetMap extract of the Philippines (ODbL, © OpenStreetMap contributors).
//
// Usage:
//   node scripts/build-infra.mjs <philippines.osm.pbf> [work dir]
//
// Get the extract from https://download.openstreetmap.fr/extracts/asia/ or
// https://download.geofabrik.de/asia/philippines.html. Set OSM_DATE=YYYY-MM-DD to the
// extract's date; otherwise the file date is used.
// Needs GDAL (ogr2ogr) 3.8 or later with the OSM and SQLite drivers.
//
// Writes:
//   public/infra/<layer>.geojson        one file per layer, slim properties (INFRA_DIR=dir to write
//                                       them, and the summary, elsewhere: the yearly series does)
//   src/data/infra-summary.json         counts and lengths per region

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { geoDistance } from 'd3-geo'
import { regions, regionOf } from './regions.mjs'
const INFRA = process.env.INFRA_DIR ?? 'public/infra'

const pbf = process.argv[2]
if (!pbf) {
  console.error('Usage: node scripts/build-infra.mjs <philippines.osm.pbf> [work dir]')
  process.exit(1)
}
const work = resolve(process.argv[3] ?? join(pbf, '..', 'infra-work'))
mkdirSync(work, { recursive: true })
mkdirSync(INFRA, { recursive: true })

const gpkg = join(work, 'osm.gpkg')
if (!existsSync(gpkg)) {
  console.log('Reading the extract (several minutes)…')
  execFileSync(
    'ogr2ogr',
    ['-f', 'GPKG', gpkg, pbf, 'points', 'lines', 'multipolygons', '-lco', 'SPATIAL_INDEX=NO', '-gt', '65536', '--config', 'OSM_CONFIG_FILE', 'scripts/osm/osmconf.ini', '--config', 'OSM_MAX_TMPFILE_SIZE', '2048'],
    { stdio: 'inherit' },
  )
}

// Point layers take OSM points plus the inside point of mapped areas
const pt = (where, cols) => `
  SELECT ${cols}, geom FROM points WHERE ${where}
  UNION ALL
  SELECT ${cols}, ST_PointOnSurface(geom) AS geom FROM multipolygons WHERE ${where}`

const LAYERS = [
  // Transport
  { id: 'roads', group: 'transport', geom: 'line', sql: `SELECT name, ref, highway AS kind, geom FROM lines WHERE highway IN ('motorway','trunk','primary')` },
  { id: 'secondary_roads', group: 'transport', geom: 'line', sql: `SELECT name, ref, highway AS kind, geom FROM lines WHERE highway = 'secondary'` },
  { id: 'local_roads', group: 'transport', geom: 'line', sql: `SELECT name, ref, highway AS kind, geom FROM lines WHERE highway = 'tertiary'` },
  {
    id: 'bridges',
    group: 'transport',
    geom: 'point',
    // One point per bridge at its middle, with its deck length m (mid). Twin carriageways are merged below (near)
    near: true,
    mid: true,
    sql: `SELECT COALESCE(bridge_name, name) AS name, highway AS kind, geom
      FROM lines WHERE bridge IN ('yes','viaduct','movable','cantilever','suspension','trestle','covered')
      AND highway IN ('motorway','trunk','primary','secondary','tertiary','motorway_link','trunk_link','primary_link','secondary_link')`,
  },
  { id: 'rail', group: 'transport', geom: 'line', sql: `SELECT name, railway AS kind, geom FROM lines WHERE railway IN ('rail','light_rail','subway','narrow_gauge','monorail')` },
  { id: 'airports', group: 'transport', geom: 'point', sql: pt(`aeroway = 'aerodrome'`, 'name, iata AS ref') },
  { id: 'ports', group: 'transport', geom: 'point', sql: pt(`amenity = 'ferry_terminal' OR landuse = 'port' OR industrial = 'port' OR harbour = 'yes'`, `name, CASE WHEN amenity = 'ferry_terminal' THEN 'Ferry terminal' ELSE 'Port' END AS kind`) },
  { id: 'ferry_routes', group: 'transport', geom: 'line', sql: `SELECT name, geom FROM lines WHERE route = 'ferry'` },
  { id: 'bus_terminals', group: 'transport', geom: 'point', sql: pt(`amenity = 'bus_station'`, 'name, operator') },
  { id: 'lighthouses', group: 'transport', geom: 'point', sql: pt(`man_made = 'lighthouse'`, 'name') },
  // Energy
  { id: 'power_plants', group: 'energy', geom: 'point', sql: pt(`power = 'plant'`, `name, plant_source AS kind, plant_output_electricity AS output`) },
  { id: 'power_lines', group: 'energy', geom: 'line', sql: `SELECT name, voltage, geom FROM lines WHERE power = 'line'` },
  { id: 'substations', group: 'energy', geom: 'point', sql: pt(`power = 'substation'`, 'name') },
  // Social
  { id: 'hospitals', group: 'social', geom: 'point', sql: pt(`amenity = 'hospital' OR healthcare = 'hospital'`, 'name') },
  { id: 'health_centres', group: 'social', geom: 'point', sql: pt(`(amenity IN ('clinic','doctors') OR healthcare IN ('clinic','centre')) AND COALESCE(amenity,'') <> 'hospital'`, 'name') },
  { id: 'schools', group: 'social', geom: 'point', sql: pt(`amenity = 'school'`, 'name') },
  { id: 'universities', group: 'social', geom: 'point', sql: pt(`amenity IN ('university','college')`, 'name, amenity AS kind') },
  // Water supply and flood control
  {
    id: 'dams',
    group: 'water',
    geom: 'point',
    sql: `${pt(`waterway = 'dam'`, 'name')}
      UNION ALL SELECT name, ST_Line_Interpolate_Point(geom, 0.5) AS geom FROM lines WHERE waterway = 'dam'`,
  },
  { id: 'water_works', group: 'water', geom: 'point', sql: pt(`man_made IN ('water_works','wastewater_plant')`, `name, CASE man_made WHEN 'water_works' THEN 'Water treatment' ELSE 'Wastewater treatment' END AS kind`) },
  { id: 'water_storage', group: 'water', geom: 'point', sql: pt(`man_made IN ('water_tower','reservoir_covered','water_tank')`, `name, CASE man_made WHEN 'water_tower' THEN 'Water tower' WHEN 'reservoir_covered' THEN 'Covered reservoir' ELSE 'Water tank' END AS kind`) },
  { id: 'canals', group: 'water', geom: 'line', sql: `SELECT name, usage AS kind, geom FROM lines WHERE waterway = 'canal'` },
  {
    id: 'flood_defences',
    group: 'water',
    geom: 'line',
    sql: `SELECT name, CASE WHEN man_made = 'dyke' THEN 'Dike' WHEN man_made = 'breakwater' THEN 'Breakwater' WHEN man_made = 'groyne' THEN 'Groyne' ELSE 'Sea or flood wall' END AS kind, geom
      FROM lines WHERE man_made IN ('dyke','breakwater','groyne') OR barrier IN ('sea_wall','flood_wall')`,
  },
  // Telecom
  { id: 'telecom', group: 'telecom', geom: 'point', sql: pt(`man_made = 'mast' OR (man_made = 'tower' AND tower_type = 'communication')`, 'name, operator') },
  { id: 'data_centres', group: 'telecom', geom: 'point', sql: pt(`telecom = 'data_center'`, 'name, operator') },
  // Disaster response and public safety
  { id: 'fire_stations', group: 'safety', geom: 'point', sql: pt(`amenity = 'fire_station'`, 'name') },
  { id: 'police', group: 'safety', geom: 'point', sql: pt(`amenity = 'police'`, 'name') },
  {
    id: 'evacuation',
    group: 'safety',
    geom: 'point',
    sql: pt(`emergency IN ('assembly_point','evacuation_centre','shelter') OR LOWER(COALESCE(name,'')) LIKE '%evacuation%'`, 'name'),
  },
  // Local government, markets, waste and industry
  {
    id: 'town_halls',
    group: 'services',
    geom: 'point',
    // Kind from the name: most halls in OpenStreetMap are barangay halls
    sql: pt(
      `amenity = 'townhall'`,
      `name, CASE
        WHEN LOWER(COALESCE(name,'')) LIKE '%barangay%' OR LOWER(COALESCE(name,'')) LIKE '%brgy%' OR LOWER(COALESCE(name,'')) LIKE '%bgy%' THEN 'Barangay hall'
        WHEN LOWER(COALESCE(name,'')) LIKE '%capitol%' OR LOWER(COALESCE(name,'')) LIKE '%provincial%' THEN 'Provincial capitol'
        WHEN LOWER(COALESCE(name,'')) LIKE '%city hall%' THEN 'City hall'
        WHEN LOWER(COALESCE(name,'')) LIKE '%municipal%' OR LOWER(COALESCE(name,'')) LIKE '%town hall%' THEN 'Municipal hall'
        ELSE 'Other hall' END AS kind`,
    ),
  },
  { id: 'markets', group: 'services', geom: 'point', sql: pt(`amenity = 'marketplace'`, 'name') },
  {
    id: 'waste',
    group: 'services',
    geom: 'point',
    sql: pt(
      `landuse = 'landfill' OR amenity = 'waste_transfer_station' OR (amenity = 'recycling' AND recycling_type = 'centre')`,
      `name, CASE WHEN landuse = 'landfill' THEN 'Landfill' WHEN amenity = 'waste_transfer_station' THEN 'Transfer station' ELSE 'Materials recovery' END AS kind`,
    ),
  },
  {
    id: 'economic_zones',
    group: 'services',
    geom: 'point',
    sql: pt(
      `landuse = 'industrial' AND (industrial = 'estate' OR LOWER(COALESCE(name,'')) LIKE '%economic zone%' OR LOWER(COALESCE(name,'')) LIKE '%ecozone%' OR LOWER(COALESCE(name,'')) LIKE '%industrial park%' OR LOWER(COALESCE(name,'')) LIKE '%industrial estate%' OR LOWER(COALESCE(name,'')) LIKE '%techno%park%' OR LOWER(COALESCE(name,'')) LIKE '%freeport%')`,
      'name, operator',
    ),
  },
]

// Douglas–Peucker on lon/lat; lengths are measured before simplifying, so totals stay exact
function simplify(line, tol) {
  if (line.length < 3) return line
  const keep = new Uint8Array(line.length)
  keep[0] = keep[line.length - 1] = 1
  const stack = [[0, line.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()
    const [ax, ay] = line[i]
    const [bx, by] = line[j]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    let max = 0
    let idx = -1
    for (let k = i + 1; k < j; k++) {
      const [px, py] = line[k]
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
      const ex = px - ax - t * dx
      const ey = py - ay - t * dy
      const d = ex * ex + ey * ey
      if (d > max) {
        max = d
        idx = k
      }
    }
    if (idx >= 0 && max > tol * tol) {
      keep[idx] = 1
      stack.push([i, idx], [idx, j])
    }
  }
  return line.filter((_, k) => keep[k])
}
const LINE_TOL = { roads: 0.0003, secondary_roads: 0.0004, local_roads: 0.0005, power_lines: 0.0003, rail: 0.00015 }

// ONLY=a,b rebuilds just those layers and keeps the rest of the summary as it is
const only = process.env.ONLY?.split(',').filter(Boolean)
const BUILD = only ? LAYERS.filter((l) => only.includes(l.id)) : LAYERS

const round = (n) => Math.round(n * 1e5) / 1e5
const roundCoords = (c) => (typeof c[0] === 'number' ? c.map(round) : c.map(roundCoords))
// Highest voltage of a line in kV (OSM voltage is volts, ';' between circuits)
const maxKv = (v) => {
  const kv = String(v ?? '')
    .split(';')
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
  return kv.length ? Math.max(...kv) / 1000 : undefined
}
const clean = (props) => Object.fromEntries(Object.entries(props).filter(([, v]) => v != null && v !== ''))

const prev = only && existsSync('src/data/infra-summary.json') ? JSON.parse(readFileSync('src/data/infra-summary.json', 'utf8')) : null
const summary = Object.fromEntries(regions.map((r) => [r.code, { ...prev?.regions[r.code], areaKm2: Math.round(r.areaKm2) }]))
const totals = { ...prev?.totals }
const meta = prev ? prev.layers.filter((m) => !BUILD.some((l) => l.id === m.id)) : []
for (const L of BUILD) for (const code of Object.keys(summary)) delete summary[code][L.id]

for (const L of BUILD) {
  const raw = join(work, `${L.id}.geojson`)
  rmSync(raw, { force: true })
  execFileSync('ogr2ogr', ['-f', 'GeoJSON', raw, gpkg, '-dialect', 'SQLite', '-sql', L.sql.replace(/\s+/g, ' '), '-nln', L.id, '-overwrite'], { stdio: 'inherit' })
  const fc = JSON.parse(readFileSync(raw, 'utf8'))
  const seen = new Set()
  const features = []
  let total = 0
  for (const f of fc.features) {
    if (!f.geometry) continue
    if (L.mid) {
      // The bridge line becomes its middle point, with its length in metres
      const line = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates.flat() : f.geometry.coordinates
      const seg = line.slice(1).map((b, i) => geoDistance(line[i], b) * 6371008.8)
      const m = seg.reduce((a, b) => a + b, 0)
      let at = m / 2
      let k = 0
      while (k < seg.length - 1 && at > seg[k]) at -= seg[k++]
      const t = seg[k] ? at / seg[k] : 0
      const [a, b] = [line[k], line[k + 1] ?? line[k]]
      f.properties.m = Math.round(m)
      f.geometry = { type: 'Point', coordinates: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }
    }
    const coords = roundCoords(f.geometry.coordinates)
    if (L.geom === 'point') {
      // Twin carriageways of one bridge sit a few metres apart: one point per ~100 m cell
      const key = L.near ? coords.map((n) => n.toFixed(3)).join(',') : coords.join(',')
      if (seen.has(key)) continue
      seen.add(key)
      const code = regionOf(coords)
      if (!code) continue // offshore or outside the country
      summary[code][L.id] = (summary[code][L.id] ?? 0) + 1
      total += 1
      features.push({ type: 'Feature', properties: clean({ ...f.properties, r: code }), geometry: { type: 'Point', coordinates: coords } })
    } else {
      const parts = f.geometry.type === 'MultiLineString' ? coords : [coords]
      // Length per region, so the app can total filtered lines by region exactly
      const byRegion = {}
      for (const line of parts)
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1]
          const b = line[i]
          const code = regionOf([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
          if (!code) continue
          const km = geoDistance(a, b) * 6371.0088
          summary[code][L.id] = (summary[code][L.id] ?? 0) + km
          byRegion[code] = (byRegion[code] ?? 0) + km
          total += km
        }
      const codes = Object.keys(byRegion)
      if (!codes.length) continue // wholly offshore
      const main = codes.sort((x, y) => byRegion[y] - byRegion[x])[0]
      const km = Math.round(codes.reduce((s, c) => s + byRegion[c], 0) * 100) / 100
      const rk = codes.length > 1 ? Object.fromEntries(codes.map((c) => [c, Math.round(byRegion[c] * 100) / 100])) : undefined
      const tol = LINE_TOL[L.id] ?? 0.0002
      const simple = parts.map((line) => simplify(line, tol).map((p) => p.map((n) => Math.round(n * 1e4) / 1e4)))
      features.push({
        type: 'Feature',
        properties: clean({ ...f.properties, r: main, km, rk, kv: maxKv(f.properties.voltage) }),
        geometry: simple.length === 1 ? { type: 'LineString', coordinates: simple[0] } : { type: 'MultiLineString', coordinates: simple },
      })
    }
  }
  const out = `${INFRA}/${L.id}.geojson`
  writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }))
  totals[L.id] = L.geom === 'line' ? Math.round(total) : total
  meta.push({ id: L.id, group: L.group, geom: L.geom, features: features.length, bytes: statSync(out).size })
  console.log(`${L.id.padEnd(15)} ${String(features.length).padStart(7)} features  ${(statSync(out).size / 1e6).toFixed(1)} MB  ${L.geom === 'line' ? `${Math.round(total)} km` : ''}`)
}

for (const code of Object.keys(summary))
  for (const L of BUILD) {
    const v = summary[code][L.id] ?? 0
    summary[code][L.id] = L.geom === 'line' ? Math.round(v) : v
  }

const extractDate = process.env.OSM_DATE ?? new Date(statSync(pbf).mtime).toISOString().slice(0, 10)
writeFileSync(
  INFRA === 'public/infra' ? 'src/data/infra-summary.json' : `${INFRA}/infra-summary.json`,
  JSON.stringify({ extract: extractDate, layers: LAYERS.map((l) => meta.find((m) => m.id === l.id)).filter(Boolean), totals, regions: summary }, null, 1),
)

console.log(`Extract ${extractDate}; wrote ${BUILD.length} layers; run build-geolibre.mjs for the GeoLibre project`)
