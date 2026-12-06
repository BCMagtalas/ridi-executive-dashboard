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
//   public/infra/<layer>.geojson        one file per layer, slim properties
//   public/infra/ridi-infrastructure.geolibre.json   the same layers as a GeoLibre project
//   src/data/infra-summary.json         counts and lengths per region

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { geoArea, geoBounds, geoContains, geoDistance } from 'd3-geo'

const pbf = process.argv[2]
if (!pbf) {
  console.error('Usage: node scripts/build-infra.mjs <philippines.osm.pbf> [work dir]')
  process.exit(1)
}
const work = resolve(process.argv[3] ?? join(pbf, '..', 'infra-work'))
mkdirSync(work, { recursive: true })
mkdirSync('public/infra', { recursive: true })

// Public address of the deployed files; GeoLibre fetches the layers from here
const SITE = process.env.SITE_URL ?? 'https://bcmagtalas.github.io/ridi-executive-dashboard/'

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
  { id: 'rail', group: 'transport', geom: 'line', sql: `SELECT name, railway AS kind, geom FROM lines WHERE railway IN ('rail','light_rail','subway','narrow_gauge','monorail')` },
  { id: 'airports', group: 'transport', geom: 'point', sql: pt(`aeroway = 'aerodrome'`, 'name, iata AS ref') },
  { id: 'ports', group: 'transport', geom: 'point', sql: pt(`amenity = 'ferry_terminal' OR landuse = 'port' OR industrial = 'port' OR harbour = 'yes'`, `name, CASE WHEN amenity = 'ferry_terminal' THEN 'Ferry terminal' ELSE 'Port' END AS kind`) },
  // Energy
  { id: 'power_plants', group: 'energy', geom: 'point', sql: pt(`power = 'plant'`, `name, "plant:source" AS kind, "plant:output:electricity" AS output`) },
  { id: 'power_lines', group: 'energy', geom: 'line', sql: `SELECT name, voltage, geom FROM lines WHERE power = 'line'` },
  { id: 'substations', group: 'energy', geom: 'point', sql: pt(`power = 'substation'`, 'name') },
  // Social
  { id: 'hospitals', group: 'social', geom: 'point', sql: pt(`amenity = 'hospital' OR healthcare = 'hospital'`, 'name') },
  { id: 'health_centres', group: 'social', geom: 'point', sql: pt(`(amenity IN ('clinic','doctors') OR healthcare IN ('clinic','centre')) AND COALESCE(amenity,'') <> 'hospital'`, 'name') },
  { id: 'schools', group: 'social', geom: 'point', sql: pt(`amenity = 'school'`, 'name') },
  { id: 'universities', group: 'social', geom: 'point', sql: pt(`amenity IN ('university','college')`, 'name, amenity AS kind') },
  // Water and telecom
  {
    id: 'dams',
    group: 'water',
    geom: 'point',
    sql: `${pt(`waterway = 'dam'`, 'name')}
      UNION ALL SELECT name, ST_Line_Interpolate_Point(geom, 0.5) AS geom FROM lines WHERE waterway = 'dam'`,
  },
  { id: 'water_works', group: 'water', geom: 'point', sql: pt(`man_made IN ('water_works','wastewater_plant')`, `name, CASE man_made WHEN 'water_works' THEN 'Water treatment' ELSE 'Wastewater treatment' END AS kind`) },
  { id: 'telecom', group: 'water', geom: 'point', sql: pt(`man_made = 'mast' OR (man_made = 'tower' AND "tower:type" = 'communication')`, 'name, operator') },
]

// Regions, for counts and lengths
// d3 reads polygons on the sphere, where ring order matters: the boundary file winds the
// RFC 7946 way (counter-clockwise), which d3 takes as everything outside the region
const rewind = (f) => {
  if (geoArea(f) <= 2 * Math.PI) return f
  const rev = (rings) => rings.map((ring) => [...ring].reverse())
  const g = f.geometry
  const coordinates = g.type === 'Polygon' ? rev(g.coordinates) : g.coordinates.map(rev)
  return { ...f, geometry: { ...g, coordinates } }
}
const regions = JSON.parse(readFileSync('src/data/regions.geo.json', 'utf8')).features.map(rewind).map((f) => ({
  code: f.properties.code,
  feature: f,
  bounds: geoBounds(f),
  areaKm2: geoArea(f) * 6371.0088 ** 2,
}))
const inBounds = ([x, y], [[x0, y0], [x1, y1]]) => x >= x0 && x <= x1 && y >= y0 && y <= y1
// Islands sit close to region edges; points just off the simplified coast go to the nearest region
function regionOf(p) {
  for (const r of regions) if (inBounds(p, r.bounds) && geoContains(r.feature, p)) return r.code
  let best = null
  let bestD = Infinity
  for (const r of regions) {
    const [[x0, y0], [x1, y1]] = r.bounds
    const dx = Math.max(x0 - p[0], 0, p[0] - x1)
    const dy = Math.max(y0 - p[1], 0, p[1] - y1)
    const d = dx * dx + dy * dy
    if (d < bestD) {
      bestD = d
      best = r.code
    }
  }
  return bestD < 0.1 * 0.1 ? best : null // about 11 km
}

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
const LINE_TOL = { roads: 0.0003, power_lines: 0.0003, rail: 0.00015 }

const round = (n) => Math.round(n * 1e5) / 1e5
const roundCoords = (c) => (typeof c[0] === 'number' ? c.map(round) : c.map(roundCoords))
const clean = (props) => Object.fromEntries(Object.entries(props).filter(([, v]) => v != null && v !== ''))

const summary = Object.fromEntries(regions.map((r) => [r.code, { areaKm2: Math.round(r.areaKm2) }]))
const totals = {}
const meta = []

for (const L of LAYERS) {
  const raw = join(work, `${L.id}.geojson`)
  rmSync(raw, { force: true })
  execFileSync('ogr2ogr', ['-f', 'GeoJSON', raw, gpkg, '-dialect', 'SQLite', '-sql', L.sql.replace(/\s+/g, ' '), '-nln', L.id, '-overwrite'], { stdio: 'inherit' })
  const fc = JSON.parse(readFileSync(raw, 'utf8'))
  const seen = new Set()
  const features = []
  let total = 0
  for (const f of fc.features) {
    if (!f.geometry) continue
    const coords = roundCoords(f.geometry.coordinates)
    if (L.geom === 'point') {
      const key = coords.join(',')
      if (seen.has(key)) continue
      seen.add(key)
      const code = regionOf(coords)
      if (!code) continue // offshore or outside the country
      summary[code][L.id] = (summary[code][L.id] ?? 0) + 1
      total += 1
      features.push({ type: 'Feature', properties: clean({ ...f.properties, r: code }), geometry: { type: 'Point', coordinates: coords } })
    } else {
      const parts = f.geometry.type === 'MultiLineString' ? coords : [coords]
      for (const line of parts)
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1]
          const b = line[i]
          const code = regionOf([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
          if (!code) continue
          const km = geoDistance(a, b) * 6371.0088
          summary[code][L.id] = (summary[code][L.id] ?? 0) + km
          total += km
        }
      const tol = LINE_TOL[L.id] ?? 0.0002
      const simple = parts.map((line) => simplify(line, tol).map((p) => p.map((n) => Math.round(n * 1e4) / 1e4)))
      features.push({
        type: 'Feature',
        properties: clean(f.properties),
        geometry: simple.length === 1 ? { type: 'LineString', coordinates: simple[0] } : { type: 'MultiLineString', coordinates: simple },
      })
    }
  }
  const out = `public/infra/${L.id}.geojson`
  writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }))
  totals[L.id] = L.geom === 'line' ? Math.round(total) : total
  meta.push({ id: L.id, group: L.group, geom: L.geom, features: features.length, bytes: statSync(out).size })
  console.log(`${L.id.padEnd(15)} ${String(features.length).padStart(7)} features  ${(statSync(out).size / 1e6).toFixed(1)} MB  ${L.geom === 'line' ? `${Math.round(total)} km` : ''}`)
}

for (const code of Object.keys(summary))
  for (const L of LAYERS) {
    const v = summary[code][L.id] ?? 0
    summary[code][L.id] = L.geom === 'line' ? Math.round(v) : v
  }

const extractDate = process.env.OSM_DATE ?? new Date(statSync(pbf).mtime).toISOString().slice(0, 10)
writeFileSync(
  'src/data/infra-summary.json',
  JSON.stringify({ extract: extractDate, layers: meta, totals, regions: summary }, null, 1),
)

// GeoLibre project with the same layers, colours and view
const COLORS = Object.fromEntries(JSON.parse(readFileSync('src/data/infra-layers.json', 'utf8')).layers.map((l) => [l.id, l]))
const project = {
  version: '0.1.0',
  name: 'Philippine infrastructure (OpenStreetMap)',
  mapView: { center: [122.5, 12.3], zoom: 5.2, bearing: 0, pitch: 0 },
  basemapStyleUrl: 'https://tiles.openfreemap.org/styles/positron',
  basemapVisible: true,
  basemapOpacity: 1,
  // Later layers draw on top: lines first, then points from smallest to largest
  layers: [...LAYERS].sort((a, b) => (a.geom === b.geom ? (COLORS[a.id].size ?? 0) - (COLORS[b.id].size ?? 0) : a.geom === 'line' ? -1 : 1)).map((L) => ({
    id: L.id,
    name: COLORS[L.id].name,
    type: 'geojson',
    source: { type: 'geojson', data: `${SITE}infra/${L.id}.geojson` },
    visible: COLORS[L.id].on,
    opacity: 1,
    style: L.geom === 'line'
      ? { strokeColor: COLORS[L.id].color, strokeWidth: (COLORS[L.id].width ?? 1) * 1.5, strokeWidthUnit: 'pixels', strokeOpacity: 1, strokeDash: COLORS[L.id].dash ? [2, 1.5] : [] }
      : { fillColor: COLORS[L.id].color, fillOpacity: 0.95, strokeColor: '#ffffff', strokeWidth: 0.75, strokeWidthUnit: 'pixels', circleRadius: COLORS[L.id].size ?? 2 },
  })),
}
writeFileSync('public/infra/ridi-infrastructure.geolibre.json', JSON.stringify(project, null, 1))
console.log(`Extract ${extractDate}; wrote ${LAYERS.length} layers and the GeoLibre project`)
