// The GeoLibre project behind "Open in GeoLibre": the dashboard's analyses as layers ready to map,
// query, chart and print.
//
//   node scripts/build-geolibre.mjs
//
// Run after build-infra, build-population, build-power, build-resources, build-hazards, build-travel
// and build-bridges: it reads their outputs. Needs GDAL (gdal_translate, gdal raster polygonize, ogr2ogr) for the hazard zones.
// Writes:
//   public/geolibre/regions.geojson          one polygon per region with every regional figure
//   public/geolibre/access-gaps.geojson      populated H3 cells far from a hospital, clinic or school
//   public/geolibre/travel.geojson           populated H3 cells far in travel time, or off the all-season roads
//   public/geolibre/bridges-critical.geojson bridges on someone's fastest hospital route, with the detour
//   public/geolibre/hazard-<id>.geojson      hazard zones by class, from public/hazards/<id>.png
//   public/infra/ridi-infrastructure.geolibre.json   the project (the address the dashboard links to)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cellToBoundary, cellToLatLng } from 'h3-js'
import { PANEL, REGIONS, SECTORS } from '../src/lib/data.ts'

// Public address of the deployed files; GeoLibre fetches the layers from here
const SITE = process.env.SITE_URL ?? 'https://bcmagtalas.github.io/ridi-executive-dashboard/'
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const POP = json('src/data/population-summary.json')
const INFRA = json('src/data/infra-summary.json')
const POWER = json('src/data/power-summary.json')
const RES = json('src/data/resource-summary.json')
const HAZ = json('src/data/hazard-summary.json')
const HDEFS = json('src/data/hazard-defs.json')
const LAYERS = json('src/data/infra-layers.json')
const CELLS = json('public/infra/population.json')
// Access by sector (scripts/build-sector-access.mjs, docs/access-methods.md)
const SA = json('src/data/sector-access-summary.json')
const SA_CELLS = json('public/infra/sector-access.json')
const SA_SECTORS = ['ENR', 'WTR', 'ICT', 'TRN', 'EDU', 'HLT', 'SWM']
const SA_NAME = { ENR: 'Energy', WTR: 'Water', ICT: 'ICT', TRN: 'Transport', EDU: 'Education', HLT: 'Health', SWM: 'Solid waste' }
const SA_MEASURED = SA.meta.indicators.filter((x) => x.kind !== 'gap')
/** An area's sector access scores and indicators as percentages, for popups and charts */
const saProps = (a) => ({
  acc_overall: r1(a.overall * 100),
  ...Object.fromEntries(SA_SECTORS.map((s) => [`acc_${s.toLowerCase()}`, a.sectors[s] === null ? null : r1(a.sectors[s] * 100)])),
  ...Object.fromEntries(SA_MEASURED.map((x) => [`ai_${x.id}`, a.indicators[x.id] === null ? null : r1(a.indicators[x.id] * 100)])),
  hlt_per_10k: a.ratios.hlt_avail,
  edu_per_10k: a.ratios.edu_avail,
})
mkdirSync('public/geolibre', { recursive: true })
const r1 = (v) => Math.round(v * 10) / 10
const pct = (a, b) => (b ? r1((a / b) * 100) : 0)

// ---------------------------------------------------------------------------------------------
// Access: straight-line distance from each populated cell to the nearest facility, as in the app:
// Whitebox's near, from scripts/build-access.mjs (hundredths of a km; 65535 for none within reach)

const RAD = Math.PI / 180
const ACCESS = json('public/infra/access.json')
const decU16 = (s) => {
  const b = Buffer.from(s, 'base64')
  return new Uint16Array(b.buffer, b.byteOffset, b.length / 2)
}
const accessKm = (id) => {
  const a = decU16(ACCESS.targets[id])
  return (i) => (a[i] === 65535 ? Infinity : a[i] / 100)
}
const TARGETS = [
  { id: 'hosp', access: 'hospitals', km: 10 },
  { id: 'health', access: 'health', km: 5 },
  { id: 'school', access: 'schools', km: 3 },
]
const nearest = Object.fromEntries(TARGETS.map((t) => [t.id, accessKm(t.access)]))
const beyond = Object.fromEntries(REGIONS.map((r) => [r.code, { pop: 0, hosp: 0, health: 0, school: 0 }]))
const gapFeatures = []
CELLS.h3.forEach((h, i) => {
  const code = CELLS.regions[CELLS.r[i]]
  const people = CELLS.pop[i]
  const d = Object.fromEntries(TARGETS.map((t) => [t.id, nearest[t.id](i)]))
  const B = beyond[code]
  B.pop += people
  for (const t of TARGETS) if (d[t.id] > t.km) B[t.id] += people
  if (people > 0 && TARGETS.some((t) => d[t.id] > t.km)) {
    const ring = cellToBoundary(h, true).map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])
    gapFeatures.push({
      type: 'Feature',
      properties: { region: code, people: Math.round(people), hosp_km: r1(d.hosp), health_km: r1(d.health), school_km: r1(d.school) },
      geometry: { type: 'Polygon', coordinates: [ring] },
    })
  }
})
writeFileSync('public/geolibre/access-gaps.geojson', JSON.stringify({ type: 'FeatureCollection', features: gapFeatures }))

// ---------------------------------------------------------------------------------------------
// Travel time by road and ferry (build-travel.mjs), and the Rural Access Index: the cells more than
// 30 minutes from a hospital or town hall, or rural and more than 2 km from an all-season road

const TRAVEL = json('public/infra/travel.json')
const dec = (s) => {
  const b = Buffer.from(s, 'base64')
  return new Uint16Array(b.buffer, b.byteOffset, b.length / 2)
}
/** Minutes as stored; NO_ROUTE where no mapped road or ferry route reaches within the cap */
const NO_ROUTE = 999
const TT = { hosp: 'hospitals', health: 'health', school: 'schools', town: 'town_centres', port: 'ports', airport: 'airports' }
const mins = Object.fromEntries(Object.entries(TT).map(([k, id]) => [k, dec(TRAVEL.targets[id])]))
const roadKm = accessKm('road')
const CELL_KM2 = 5.16
const RURAL_DENSITY = 300
const TRAVEL_MIN = 30
const RAI_KM = 2
const tt = Object.fromEntries(REGIONS.map((r) => [r.code, { pop: 0, hosp: 0, town: 0, none: 0, rural: 0, near: 0 }]))
const travelFeatures = []
CELLS.h3.forEach((h, i) => {
  const people = CELLS.pop[i]
  const T = tt[CELLS.regions[CELLS.r[i]]]
  const m = Object.fromEntries(Object.keys(TT).map((k) => [k, mins[k][i] === 65535 ? NO_ROUTE : Math.min(mins[k][i], NO_ROUTE - 1)]))
  const road = Math.min(99, roadKm(i))
  const rural = people / CELL_KM2 < RURAL_DENSITY
  T.pop += people
  if (m.hosp > TRAVEL_MIN) T.hosp += people
  if (m.town > TRAVEL_MIN) T.town += people
  if (m.hosp === NO_ROUTE) T.none += people
  if (rural) {
    T.rural += people
    if (road <= RAI_KM) T.near += people
  }
  if (people > 0 && (m.hosp > TRAVEL_MIN || m.town > TRAVEL_MIN || (rural && road > RAI_KM))) {
    const ring = cellToBoundary(h, true).map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4])
    travelFeatures.push({
      type: 'Feature',
      properties: {
        region: CELLS.regions[CELLS.r[i]], people: Math.round(people), rural: rural ? 'yes' : 'no',
        hosp_min: m.hosp, health_min: m.health, school_min: m.school, town_min: m.town, port_min: m.port, airport_min: m.airport, road_km: r1(road),
      },
      geometry: { type: 'Polygon', coordinates: [ring] },
    })
  }
})
writeFileSync('public/geolibre/travel.geojson', JSON.stringify({ type: 'FeatureCollection', features: travelFeatures }))

// Access by sector, per cell: each sector's score (the mean of its measured indicators, 0-100) and
// the mean of the seven; and per province, the summary's figures on the province lab outlines
const saU8 = (s) => new Uint8Array(Buffer.from(s, 'base64'))
const saScore = Object.fromEntries(SA_MEASURED.map((x) => [x.id, saU8(SA_CELLS.scores[x.id])]))
const saRatio = Object.fromEntries(Object.entries(SA_CELLS.ratios).map(([k, v]) => [k, decU16(v)]))
const saProv = (() => {
  const b = Buffer.from(SA_CELLS.province, 'base64')
  return new Int16Array(b.buffer, b.byteOffset, b.length / 2)
})()
const provName = Object.fromEntries(SA.provinces.map((p) => [p.slug, p.name]))
const sectorCellFeatures = []
CELLS.h3.forEach((h, i) => {
  const people = CELLS.pop[i]
  if (people < 1) return
  const sec = Object.fromEntries(SA_SECTORS.map((s) => {
    const xs = SA_MEASURED.filter((x) => x.sector === s)
    return [s.toLowerCase(), Math.round(xs.reduce((a, x) => a + saScore[x.id][i], 0) / xs.length)]
  }))
  const ring = cellToBoundary(h, true).map(([x, y]) => [Math.round(x * 1e3) / 1e3, Math.round(y * 1e3) / 1e3])
  sectorCellFeatures.push({
    type: 'Feature',
    properties: {
      region: CELLS.regions[CELLS.r[i]], province: saProv[i] >= 0 ? provName[SA_CELLS.provinces[saProv[i]]] : '', people: Math.round(people),
      overall: Math.round(Object.values(sec).reduce((a, b) => a + b, 0) / SA_SECTORS.length), ...sec,
      hlt_per_10k: Math.round(saRatio.hlt_avail[i]) / 100, edu_per_10k: Math.round(saRatio.edu_avail[i]) / 100,
    },
    geometry: { type: 'Polygon', coordinates: [ring] },
  })
})
writeFileSync('public/geolibre/sector-access-cells.geojson', JSON.stringify({ type: 'FeatureCollection', features: sectorCellFeatures }))
const sectorProvinces = {
  type: 'FeatureCollection',
  features: SA.provinces.flatMap((p) => {
    const f = `public/network/${p.slug}/outline.geojson`
    const o = existsSync(f) ? json(f).features[0] : null
    if (!o) return []
    return [{ type: 'Feature', properties: { name: p.name, region: p.region, people: p.people, ...saProps(p) }, geometry: o.geometry }]
  }),
}
writeFileSync('public/geolibre/sector-access-provinces.geojson', JSON.stringify(sectorProvinces))

// ---------------------------------------------------------------------------------------------
// Critical bridges (build-bridges.mjs): bridges on someone's fastest route, with the people
// crossing and the detour if closed

const BR = json('public/infra/bridges-critical.json')
const bridgePts = json('public/infra/bridges.geojson').features
const brRegion = Object.fromEntries(REGIONS.map((r) => [r.code, { cuts: 0, long: 0, ph: 0 }]))
const bridgeFeatures = []
bridgePts.forEach((f, i) => {
  const d = BR.detour[i]
  const p = BR.people.hospitals[i]
  if (d === null || !p) return
  const lost = d < 0 ? BR.detourCap : d
  const ph = Math.round((p * lost) / 60)
  const R = brRegion[f.properties.r]
  if (R) {
    if (d < 0) R.cuts++
    else if (d >= 60) R.long++
    R.ph += (p * lost) / 60
  }
  bridgeFeatures.push({
    type: 'Feature',
    properties: {
      name: f.properties.name ?? 'Unnamed bridge', region: f.properties.r, length_m: f.properties.m, road: String(f.properties.kind ?? '').replace(/_/g, ' '),
      hosp_people: p, town_people: BR.people.town_centres[i], detour_min: d < 0 ? NO_ROUTE : d, if_closed: d < 0 ? `No way round within ${BR.detourCap / 60} hours` : `${d} min detour`, person_hours: ph,
    },
    geometry: f.geometry,
  })
})
// Most critical drawn last, on top
bridgeFeatures.sort((a, b) => a.properties.person_hours - b.properties.person_hours)
writeFileSync('public/geolibre/bridges-critical.geojson', JSON.stringify({ type: 'FeatureCollection', features: bridgeFeatures }))

// ---------------------------------------------------------------------------------------------
// One polygon per region, carrying every regional figure the dashboard shows

const RENEWABLE = ['geothermal', 'hydro', 'solar', 'wind', 'bio']
const sum = (o) => Object.values(o ?? {}).reduce((a, b) => a + b, 0)
const per100k = (code, id) => ((INFRA.regions[code]?.[id] ?? 0) / POP.regions[code].pop) * 1e5
const year2025 = Object.fromEntries(PANEL.filter((r) => r.year === 2025).map((r) => [r.code, r]))
const rank = (code, key) => 1 + Object.values(year2025).filter((r) => r[key] > year2025[code][key]).length

function regionProps(code) {
  const meta = REGIONS.find((r) => r.code === code)
  const pop = POP.regions[code].pop
  const growth = POP.regions[code].growth
  const pop2035 = pop * (1 + growth) ** (2035 - POP.year)
  const area = INFRA.regions[code].areaKm2
  const P = POWER.regions[code] ?? { mw: {}, offgrid: {}, committed: { year: {} } }
  const fuel = { ...P.mw }
  for (const [k, v] of Object.entries(P.offgrid ?? {})) fuel[k] = (fuel[k] ?? 0) + v
  const installed = sum(fuel)
  const gen = installed - (fuel.battery ?? 0)
  const committed2030 = Object.entries(P.committed?.year ?? {}).reduce((s, [y, v]) => s + (y !== 'tbd' && Number(y) <= 2030 ? v : 0), 0)
  const H = HAZ.regions[code]
  const extra = (id) => {
    const now = INFRA.regions[code]?.[id] ?? 0
    return now ? Math.max(0, Math.ceil(now * (pop2035 / pop) - now)) : 0
  }
  const row = year2025[code]
  return {
    code,
    name: meta.name,
    island: meta.island,
    pop_2023: Math.round(pop),
    growth_pct: Math.round(growth * 1000) / 10,
    pop_2035: Math.round(pop2035),
    density_km2: Math.round(pop / area),
    land_km2: Math.round(area),
    ridi_2025: Math.round(row.RIDI * 1000) / 1000,
    eidi_2025: Math.round(row.EIDI * 1000) / 1000,
    sidi_2025: Math.round(row.SIDI * 1000) / 1000,
    ridi_rank: rank(code, 'RIDI'),
    hosp_gap_pct: pct(beyond[code].hosp, beyond[code].pop),
    health_gap_pct: pct(beyond[code].health, beyond[code].pop),
    school_gap_pct: pct(beyond[code].school, beyond[code].pop),
    hosp_gap_people: Math.round(beyond[code].hosp),
    hosp_30min_pct: pct(tt[code].hosp, tt[code].pop),
    town_30min_pct: pct(tt[code].town, tt[code].pop),
    hosp_30min_people: Math.round(tt[code].hosp),
    no_route_pct: pct(tt[code].none, tt[code].pop),
    rai_pct: pct(tt[code].near, tt[code].rural),
    rural_pop: Math.round(tt[code].rural),
    bridges_no_way_round: brRegion[code].cuts,
    bridges_detour_1h: brRegion[code].long,
    bridge_person_hours: Math.round(brRegion[code].ph),
    bridge_hours_1000: r1((brRegion[code].ph / pop) * 1000),
    hospitals_100k: r1(per100k(code, 'hospitals')),
    clinics_100k: r1(per100k(code, 'health_centres')),
    schools_100k: r1(per100k(code, 'schools')),
    roads_km_100k: r1(per100k(code, 'roads')),
    extra_hospitals_2035: extra('hospitals'),
    extra_schools_2035: extra('schools'),
    mw_installed: Math.round(installed),
    mw_100k: r1((installed / pop) * 1e5),
    renewable_pct: gen ? r1((RENEWABLE.reduce((s, f) => s + (fuel[f] ?? 0), 0) / gen) * 100) : 0,
    committed_2030_mw: Math.round(committed2030),
    solar_kwh_kwp: Math.round(RES.solar.regions[code]?.mean ?? 0),
    river_pct: pct(H.river.pop, H.total.pop),
    coast_pct: pct(H.coast.pop, H.total.pop),
    landslide_pct: pct(H.landslide.pop, H.total.pop),
    fault_pct: pct(H.fault.pop, H.total.pop),
    wind_100yr_kmh: Math.round(H.windMean * 3.6),
    ...saProps(SA.regions[code]),
  }
}
const rounded = (g) => {
  const r = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] * 1e4) / 1e4, Math.round(c[1] * 1e4) / 1e4] : c.map(r))
  return { ...g, coordinates: r(g.coordinates) }
}
const regionsFc = {
  type: 'FeatureCollection',
  features: json('src/data/regions.geo.json').features.map((f) => ({ type: 'Feature', properties: regionProps(f.properties.code), geometry: rounded(f.geometry) })),
}
writeFileSync('public/geolibre/regions.geojson', JSON.stringify(regionsFc))

// The atlas layer: each region with its hospital travel-time figures under plain column names, because
// GeoLibre prints raw field names. It drives one print page per region and that page's one-row table.
const TABLE = [
  ['Region', 'code'],
  ['People', 'pop_2023', (v) => v.toLocaleString('en-US')],
  ['Hospital >30 min', 'hosp_30min_pct', (v) => `${v}%`],
  ['No route', 'no_route_pct', (v) => `${v}%`],
  ['Town >30 min', 'town_30min_pct', (v) => `${v}%`],
  ['Hospital >10 km', 'hosp_gap_pct', (v) => `${v}%`],
  ['Rank of 18', 'hosp_rank'],
]
const hospOrder = [...regionsFc.features].sort((x, y) => y.properties.hosp_30min_pct - x.properties.hosp_30min_pct).map((f) => f.properties.code)
writeFileSync(
  'public/geolibre/regions-table.geojson',
  JSON.stringify({
    type: 'FeatureCollection',
    features: regionsFc.features.map((f) => {
      const p = { ...f.properties, hosp_rank: hospOrder.indexOf(f.properties.code) + 1 }
      return {
        type: 'Feature',
        properties: { name: p.name, sort: p.hosp_30min_pct, ...Object.fromEntries(TABLE.map(([k, v, fmt]) => [k, fmt ? fmt(p[v]) : p[v]])) },
        geometry: f.geometry,
      }
    }),
  }),
)

// ---------------------------------------------------------------------------------------------
// Hazard zones: the app's class images turned into polygons, one multipolygon per class

const tmp = mkdtempSync(join(tmpdir(), 'ridi-gl-'))
const [[w, n], , [e, s]] = HAZ.corners
const merc = (lon, lat) => [(lon * Math.PI * 6378137) / 180, 6378137 * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))]
const [x0, y1] = merc(w, n)
const [x1, y0] = merc(e, s)
for (const h of HDEFS.hazards.filter((d) => d.id !== 'fault')) {
  const tif = join(tmp, `${h.id}.tif`)
  const gpkg = join(tmp, `${h.id}.gpkg`)
  const raw = join(tmp, `${h.id}.geojson`)
  execFileSync('gdal_translate', ['-q', '-a_srs', 'EPSG:3857', '-a_ullr', x0, y1, x1, y0, '-a_nodata', '0', `public/hazards/${h.id}.png`, tif].map(String))
  execFileSync('gdal', ['raster', 'polygonize', '-i', tif, '-o', gpkg, '-l', 'zones', '--attribute-name', 'cls'], { stdio: 'ignore' })
  execFileSync('ogr2ogr', ['-f', 'GeoJSON', '-t_srs', 'EPSG:4326', '-lco', 'COORDINATE_PRECISION=4', '-dialect', 'SQLite', '-sql', 'SELECT ST_Union(geom) AS geom, cls FROM zones GROUP BY cls', raw, gpkg])
  const fc = json(raw)
  for (const f of fc.features) {
    const c = f.properties.cls
    f.properties = { hazard: h.label, cls: c, class: h.classes[c - 1], exposed: c >= h.from ? 'yes' : 'no' }
  }
  writeFileSync(`public/geolibre/hazard-${h.id}.geojson`, JSON.stringify(fc))
}

// ---------------------------------------------------------------------------------------------
// The project

/** Five classes at the quintiles of the 18 regional values, rounded to two significant figures */
function breaks(values, k = 5) {
  const v = [...values].sort((a, b) => a - b)
  const nice = (x) => {
    if (!x) return 0
    return Number(x.toPrecision(2))
  }
  const out = [Math.floor(v[0])]
  for (let i = 1; i < k; i++) {
    const b = nice(v[Math.floor((i * v.length) / k)])
    if (b > out.at(-1)) out.push(b)
  }
  return out
}
// Flag palette, light to dark: blue for access, red for hazard exposure, gold for power
const RAMPS = {
  FlagBlue: ['#e8eefa', '#b3c7ee', '#6f94dc', '#1d5bc6', '#002b82'],
  FlagRed: ['#fdecee', '#f5b0b8', '#e5677a', '#ce1126', '#850a18'],
  Gold: ['#fbf3dc', '#efd38a', '#d6a42c', '#a87a06', '#6e4f00'],
  Blues: ['#eff3ff', '#bdd7e7', '#6baed6', '#3182bd', '#08519c'],
  Oranges: ['#feedde', '#fdbe85', '#fd8d3c', '#e6550d', '#a63603'],
  Purples: ['#f2f0f7', '#cbc9e2', '#9e9ac8', '#756bb1', '#54278f'],
  Greens: ['#edf8e9', '#bae4b3', '#74c476', '#31a354', '#006d2c'],
  YlOrBr: ['#ffffd4', '#fed98e', '#fe9929', '#d95f0e', '#993404'],
  BuGn: ['#edf8fb', '#b2e2e2', '#66c2a4', '#2ca25f', '#006d2c'],
  Reds: ['#fee5d9', '#fcae91', '#fb6a4a', '#de2d26', '#a50f15'],
  RdPu: ['#feebe2', '#fbb4b9', '#f768a1', '#c51b8a', '#7a0177'],
}
const fmtN = (v) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : String(v))

const base = { minZoom: 0, maxZoom: 24, strokeWidthUnit: 'pixels', strokeOpacity: 1, strokeDash: [], strokeBlur: 0 }
const labels = (field) => ({
  enabled: true, field, expression: '', placement: 'point', lineGap: false, lineGapPadding: 3, lineSpacing: 250, onePerPolygon: true, size: 12, color: '#15171b',
  haloColor: '#ffffff', haloWidth: 1.5, minZoom: 0, maxZoom: 24, allowOverlap: false, anchor: 'center', offsetX: 0, offsetY: 0, rotation: 0, maxWidth: 10, transform: 'none',
  numberFormatEnabled: false, numberDecimals: 0, numberLocale: '', dedupe: 'off', sizeExpression: '', colorExpression: '', opacityExpression: '', visibilityExpression: '', priorityExpression: '',
})
const graduated = (field, ramp, unit = '') => {
  const b = breaks(regionsFc.features.map((f) => f.properties[field]))
  const colors = RAMPS[ramp].slice(RAMPS[ramp].length - b.length)
  return {
    vectorStyleMode: 'graduated',
    vectorStyleProperty: field,
    vectorStyleClassCount: b.length,
    vectorStyleColorRamp: ramp,
    vectorStyleClassificationScheme: 'manual',
    vectorStyleStops: b.map((v, i) => ({ value: v, color: colors[i], label: i < b.length - 1 ? `${fmtN(v)} to ${fmtN(b[i + 1])}${unit}` : `${fmtN(v)}${unit} or more` })),
    vectorStyleExpression: '',
  }
}
const regionSource = { type: 'geojson', data: `${SITE}geolibre/regions.geojson` }
const ATTR_OSM = '© OpenStreetMap contributors (ODbL)'
const meta = (title, abstract, license, attribution, extra = {}) => ({ descriptiveMetadata: { title, abstract, license, attribution, ...extra } })
const num = (field, label, o = {}) => ({ field, label, kind: 'number', format: { thousands: true, ...o } })

// Region figures, one choropleth each; the popups lead with the figure mapped
const CORE_POPUP = [num('pop_2023', 'People, 2023'), num('growth_pct', 'Growth a year', { decimals: 1, suffix: '%' })]
const CHOROPLETHS = [
  {
    id: 'map-hosp-gap', name: 'People beyond 10 km of a hospital, %', field: 'hosp_gap_pct', ramp: 'FlagBlue', unit: '%',
    popup: [num('hosp_gap_pct', 'Beyond 10 km of a hospital', { decimals: 1, suffix: '%' }), num('hosp_gap_people', 'People beyond 10 km'), num('hospitals_100k', 'Hospitals per 100k', { decimals: 1 }), num('extra_hospitals_2035', 'Extra hospitals by 2035 at today\'s ratio')],
    abstract: 'Share of residents whose straight-line distance to the nearest mapped hospital is more than 10 km. Kontur Population 2023 on H3 cells of about 5 km²; hospitals from OpenStreetMap. Straight-line distance understates travel.',
    license: 'ODbL-1.0', attribution: `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`,
  },
  {
    id: 'map-health-gap', name: 'People beyond 5 km of a hospital or clinic, %', field: 'health_gap_pct', ramp: 'FlagBlue', unit: '%',
    popup: [num('health_gap_pct', 'Beyond 5 km of a hospital or clinic', { decimals: 1, suffix: '%' }), num('clinics_100k', 'Clinics per 100k', { decimals: 1 })],
    abstract: 'Share of residents more than 5 km in a straight line from the nearest mapped hospital, clinic or health centre.',
    license: 'ODbL-1.0', attribution: `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`,
  },
  {
    id: 'map-school-gap', name: 'People beyond 3 km of a school, %', field: 'school_gap_pct', ramp: 'FlagBlue', unit: '%',
    popup: [num('school_gap_pct', 'Beyond 3 km of a school', { decimals: 1, suffix: '%' }), num('schools_100k', 'Schools per 100k', { decimals: 1 }), num('extra_schools_2035', 'Extra schools by 2035 at today\'s ratio')],
    abstract: 'Share of residents more than 3 km in a straight line from the nearest mapped school.',
    license: 'ODbL-1.0', attribution: `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`,
  },
  {
    id: 'map-hosp-30', name: 'People more than 30 min from a hospital by road and ferry, %', field: 'hosp_30min_pct', ramp: 'FlagBlue', unit: '%', on: true,
    popup: [num('hosp_30min_pct', 'More than 30 min from a hospital', { decimals: 1, suffix: '%' }), num('hosp_30min_people', 'People more than 30 min away'), num('no_route_pct', 'No road or ferry route to one', { decimals: 1, suffix: '%' }), num('hosp_gap_pct', 'Beyond 10 km in a straight line', { decimals: 1, suffix: '%' })],
    abstract: `Share of residents whose quickest trip to the nearest mapped hospital by road and ferry takes more than ${TRAVEL_MIN} minutes. Each road class has a typical speed (motorway ${TRAVEL.speeds.motorway} km/h, tertiary ${TRAVEL.speeds.tertiary}, residential streets ${TRAVEL.speeds.residential}, tracks ${TRAVEL.speeds.track}); people walk to the road at ${TRAVEL.walk} km/h; ferries run at ${TRAVEL.ferry} km/h plus ${TRAVEL.ferryWait} minutes waiting. No traffic, no schedules: a lower bound on real trips.`,
    license: 'ODbL-1.0', attribution: `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`,
  },
  {
    id: 'map-town-30', name: 'People more than 30 min from a town or city hall by road and ferry, %', field: 'town_30min_pct', ramp: 'FlagBlue', unit: '%',
    popup: [num('town_30min_pct', 'More than 30 min from a town or city hall', { decimals: 1, suffix: '%' })],
    abstract: `Share of residents more than ${TRAVEL_MIN} minutes by road and ferry from the nearest municipal hall, city hall or provincial capitol mapped in OpenStreetMap: a proxy for reaching a town centre and its services. Same travel model as the hospital layer.`,
    license: 'ODbL-1.0', attribution: `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`,
  },
  {
    id: 'map-rai', name: 'Rural Access Index: rural people within 2 km of an all-season road, %', field: 'rai_pct', ramp: 'FlagBlue', unit: '%',
    popup: [num('rai_pct', 'Rural Access Index', { decimals: 1, suffix: '%' }), num('rural_pop', 'Rural people')],
    abstract: `SDG indicator 9.1.1: share of rural people living within ${RAI_KM} km of an all-season road. Rural means a grid cell with fewer than ${RURAL_DENSITY} people per km². All-season roads are every mapped road class in OpenStreetMap except tracks; distance is straight-line from the cell centre. Higher is better.`,
    license: 'ODbL-1.0', attribution: `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`,
  },
  {
    id: 'map-bridges', name: 'Bridge closures: person-hours at stake per 1,000 people (hospital trips)', field: 'bridge_hours_1000', ramp: 'FlagRed', unit: ' h',
    popup: [num('bridge_hours_1000', 'Person-hours per 1,000 people', { decimals: 1 }), num('bridge_person_hours', 'Person-hours at stake'), num('bridges_no_way_round', 'Bridges with no way round'), num('bridges_detour_1h', 'Bridges adding an hour or more')],
    abstract: `For each bridge on someone's fastest road route to a hospital: the people crossing it times the detour if it closed, with no way round within ${BR.detourCap / 60} hours counted as ${BR.detourCap / 60} hours. Summed over the region's bridges and divided by its population. A measure of how much hospital access depends on single bridges; a missing road or ferry in OpenStreetMap makes bridges look more critical than they are.`,
    license: 'ODbL-1.0', attribution: `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`,
  },
  {
    id: 'map-mw', name: 'Installed generating capacity, MW per 100,000 people', field: 'mw_100k', ramp: 'Gold', unit: ' MW',
    popup: [num('mw_100k', 'MW per 100,000 people', { decimals: 1 }), num('mw_installed', 'Installed, MW'), num('renewable_pct', 'Renewable share', { decimals: 1, suffix: '%' }), num('committed_2030_mw', 'Committed by 2030, MW')],
    abstract: 'Installed capacity of grid-connected and off-grid plants per 100,000 people, from the Department of Energy lists of existing power plants (October 2026; off-grid March 2026). Committed projects: DOE private sector-initiated power projects with a target date by 2030.',
    license: 'other-open', attribution: 'Department of Energy, Philippines',
  },
  {
    id: 'map-renewable', name: 'Renewable share of generating capacity, %', field: 'renewable_pct', ramp: 'Gold', unit: '%',
    popup: [num('renewable_pct', 'Renewable share', { decimals: 1, suffix: '%' }), num('mw_installed', 'Installed, MW'), num('solar_kwh_kwp', 'Solar PV output, kWh/kWp a year')],
    abstract: 'Geothermal, hydro, solar, wind and biomass as a share of installed generating capacity, battery storage left out. DOE lists; solar resource from the Global Solar Atlas 2.0.',
    license: 'other-open', attribution: 'Department of Energy, Philippines; Global Solar Atlas 2.0 (Solargis, World Bank/ESMAP), CC BY 4.0',
  },
  ...['river', 'coast', 'landslide', 'fault'].map((id) => {
    const h = HDEFS.hazards.find((x) => x.id === id)
    return {
      id: `map-${id}`, name: { river: 'People in a 100-year river flood zone (0.5 m or deeper), %', coast: 'People in a 100-year coastal flood zone (0.5 m or deeper), %', landslide: 'People on high or very high landslide susceptibility, %', fault: `People within ${HDEFS.faultKm} km of an active fault, %` }[id], field: `${id}_pct`,
      ramp: 'FlagRed', unit: '%',
      popup: [num(`${id}_pct`, `${h.label}: people exposed`, { decimals: 1, suffix: '%' })],
      abstract: `Share of residents living ${h.exposed}. ${HAZ.sources[id]}. A global model on a grid of about 1 km: it shows where hazard is likely, not what will happen at a site; check sites in HazardHunterPH (PHIVOLCS, MGB, PAGASA).`,
      license: id === 'fault' ? 'CC-BY-SA-4.0' : id === 'landslide' ? 'public domain' : 'CC-BY-4.0', attribution: HAZ.sources[id],
    }
  }),
  {
    id: 'map-wind', name: 'Typhoon wind, 100-year, km/h, where people live', field: 'wind_100yr_kmh', ramp: 'FlagRed', unit: ' km/h',
    popup: [num('wind_100yr_kmh', '100-year typhoon wind, km/h')],
    abstract: `Strongest typhoon wind expected once in 100 years (10-minute sustained), averaged over where people live. ${HAZ.sources.wind}.`,
    license: 'CC0-1.0', attribution: HAZ.sources.wind,
  },
  ...['overall', ...SA_SECTORS].map((s) => {
    const key = s.toLowerCase()
    const ind = s === 'overall' ? [] : SA.meta.indicators.filter((x) => x.sector === s)
    return {
      id: `map-acc-${key}`, name: s === 'overall' ? 'Access by sector: all seven sectors, score out of 100' : `Access by sector: ${SA_NAME[s]}, score out of 100`, field: `acc_${key}`, ramp: 'FlagBlue', unit: '',
      popup: s === 'overall'
        ? [num('acc_overall', 'All sectors', { decimals: 1 }), ...SA_SECTORS.map((k) => num(`acc_${k.toLowerCase()}`, SA_NAME[k], { decimals: 1 }))]
        : [num(`acc_${key}`, `${SA_NAME[s]} access score`, { decimals: 1 }), ...ind.filter((x) => x.kind !== 'gap').map((x) => num(`ai_${x.id}`, x.kind === 'ratio' ? `${x.name}, score` : `${x.name}, % of people`, { decimals: 1 })), ...(s === 'HLT' ? [num('hlt_per_10k', 'Facilities per 10,000 within 60 min', { decimals: 2 })] : s === 'EDU' ? [num('edu_per_10k', 'Schools per 10,000 within 30 min', { decimals: 2 })] : [])],
      abstract: s === 'overall'
        ? `The Access dimension of the RIDI framework measured from the map: the mean of the seven sectors' access scores, each the mean of its measured indicators, weighted by people. Method: docs/access-methods.md in the dashboard's repository (scripts/build-sector-access.mjs). Higher is better.`
        : `${SA_NAME[s]} access, out of 100: the mean of ${ind.map((x) => `${x.name.toLowerCase()} (${x.kind === 'gap' ? 'not measured' : x.what})`).join('; and ')}. Weighted by people; higher is better. Method: docs/access-methods.md (scripts/build-sector-access.mjs).`,
      license: s === 'ICT' || s === 'overall' ? 'ODbL-1.0; CC-BY-NC-SA-4.0 (Ookla speed tests)' : 'ODbL-1.0', attribution: `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)${s === 'ENR' || s === 'overall' ? '; HREA, University of Michigan; gridfinder (CC BY 4.0)' : ''}${s === 'ICT' || s === 'overall' ? '; Speedtest® by Ookla® Global Fixed and Mobile Network Performance Maps (CC BY-NC-SA 4.0)' : ''}`,
    }
  }),
  {
    id: 'map-ridi', name: 'RIDI 2025 (illustrative panel)', field: 'ridi_2025', ramp: 'FlagBlue', unit: '',
    popup: [num('ridi_2025', 'RIDI 2025', { decimals: 3 }), num('ridi_rank', 'Rank of 18'), num('eidi_2025', 'EIDI 2025', { decimals: 3 }), num('sidi_2025', 'SIDI 2025', { decimals: 3 })],
    abstract: 'Regional Infrastructure Development Index, 2025. The index panel in this prototype is illustrative, generated for the dashboard, not official statistics.',
    license: 'other', attribution: 'RIDI dashboard prototype (illustrative)',
  },
]
const regionLayers = CHOROPLETHS.map((c) => ({
  id: c.id,
  name: c.name,
  type: 'geojson',
  source: regionSource,
  visible: !!c.on,
  opacity: 1,
  groupId: 'g-regions',
  style: { ...base, fillColor: '#cccccc', fillOpacity: 0.85, strokeColor: '#ffffff', strokeWidth: 1, circleRadius: 4, textColor: '#111827', textHaloColor: '#ffffff', textHaloWidth: 1.5, textSize: 12, labels: labels('code'), ...graduated(c.field, c.ramp, c.unit) },
  popup: { click: true, hover: true, titleField: 'name', fields: [...c.popup.map((f, i) => ({ ...f, hover: i === 0 })), ...CORE_POPUP] },
  ...meta(c.name, c.abstract, c.license, c.attribution, { keywords: ['Philippines', 'regions', 'infrastructure planning'] }),
}))

// Access gaps: cells beyond each threshold, shaded by distance
const gapSource = { type: 'geojson', data: `${SITE}geolibre/access-gaps.geojson` }
const gapLayer = (id, name, field, km, steps, on = false) => ({
  id,
  name,
  type: 'geojson',
  source: gapSource,
  visible: on,
  opacity: 1,
  groupId: 'g-access',
  filterExpression: ['>', ['get', field], km],
  style: {
    ...base, fillColor: '#1d5bc6', fillOpacity: 0.8, strokeColor: '#ffffff', strokeWidth: 0, circleRadius: 3, labels: labels(''),
    vectorStyleMode: 'graduated', vectorStyleProperty: field, vectorStyleClassCount: steps.length, vectorStyleColorRamp: 'FlagBlue', vectorStyleClassificationScheme: 'manual', vectorStyleExpression: '',
    vectorStyleStops: steps.map((v, i) => ({ value: v, color: RAMPS.FlagBlue.slice(1)[i], label: i < steps.length - 1 ? `${v} to ${steps[i + 1]} km` : `${v} km or more` })),
  },
  popup: { click: true, hover: true, titleField: 'region', fields: [num(field, 'Distance, km', { decimals: 1, suffix: ' km', thousands: false }), num('people', 'People in the cell'), num('hosp_km', 'To a hospital, km', { decimals: 1 }), num('health_km', 'To a hospital or clinic, km', { decimals: 1 }), num('school_km', 'To a school, km', { decimals: 1 })].map((f, i) => ({ ...f, hover: i < 2 })) },
  ...meta(name, `Populated H3 cells (about 5 km²) whose straight-line distance to the nearest mapped facility is more than ${km} km, with the people living in each. Kontur Population 2023; facilities from OpenStreetMap.`, 'ODbL-1.0', `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`),
})
const accessLayers = [
  gapLayer('gap-hosp', 'More than 10 km from a hospital', 'hosp_km', 10, [10, 15, 25, 50]),
  gapLayer('gap-health', 'More than 5 km from a hospital or clinic', 'health_km', 5, [5, 10, 15, 25]),
  gapLayer('gap-school', 'More than 3 km from a school', 'school_km', 3, [3, 5, 10, 20]),
]

// Travel time: cells beyond 30 minutes, shaded by minutes, no route darkest
const travelSource = { type: 'geojson', data: `${SITE}geolibre/travel.geojson` }
const TRAVEL_ABSTRACT = `Populated H3 cells (about 5 km²) and the quickest trip by road and ferry from each to the nearest mapped facility, from scripts/build-travel.mjs. Road classes have typical speeds; people walk to the road at ${TRAVEL.walk} km/h; ferries ${TRAVEL.ferry} km/h plus ${TRAVEL.ferryWait} minutes waiting. ${NO_ROUTE} means no mapped road or ferry route within ${TRAVEL.cap / 60} hours. No traffic or schedules, so real trips take longer.`
const minPopup = (field, label) => ({
  click: true, hover: true, titleField: 'region',
  fields: [num(field, label, { suffix: ' min', thousands: false }), num('people', 'People in the cell'), num('hosp_min', 'To a hospital, min'), num('health_min', 'To a hospital or clinic, min'), num('school_min', 'To a school, min'), num('town_min', 'To a town or city hall, min'), num('port_min', 'To a port, min'), num('airport_min', 'To an airport, min'), num('road_km', 'To an all-season road, km', { decimals: 1 })].map((f, i) => ({ ...f, hover: i < 2 })),
})
const travelLayer = (id, name, field, label, on = false) => ({
  id, name, type: 'geojson', source: travelSource, visible: on, opacity: 1, groupId: 'g-access',
  filterExpression: ['>', ['get', field], TRAVEL_MIN],
  style: {
    ...base, fillColor: '#1d5bc6', fillOpacity: 0.8, strokeColor: '#ffffff', strokeWidth: 0, circleRadius: 3, labels: labels(''),
    vectorStyleMode: 'graduated', vectorStyleProperty: field, vectorStyleClassCount: 5, vectorStyleColorRamp: 'FlagBlue', vectorStyleClassificationScheme: 'manual', vectorStyleExpression: '',
    vectorStyleStops: [
      { value: 30, color: RAMPS.FlagBlue[1], label: '30 min to 1 h' },
      { value: 60, color: RAMPS.FlagBlue[2], label: '1 to 2 h' },
      { value: 120, color: RAMPS.FlagBlue[3], label: '2 to 4 h' },
      { value: 240, color: RAMPS.FlagBlue[4], label: '4 h or more' },
      { value: NO_ROUTE, color: '#2b2b33', label: 'No road or ferry route' },
    ],
  },
  popup: minPopup(field, label),
  ...meta(name, `${TRAVEL_ABSTRACT} Shown: cells more than ${TRAVEL_MIN} minutes away.`, 'ODbL-1.0', `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`),
})
accessLayers.push(
  travelLayer('tt-hosp', 'More than 30 min from a hospital by road', 'hosp_min', 'To a hospital, min', true),
  travelLayer('tt-town', 'More than 30 min from a town or city hall by road', 'town_min', 'To a town or city hall, min'),
  {
    id: 'tt-rai', name: 'Rural, more than 2 km from an all-season road', type: 'geojson', source: travelSource, visible: false, opacity: 1, groupId: 'g-access',
    filterExpression: ['all', ['==', ['get', 'rural'], 'yes'], ['>', ['get', 'road_km'], RAI_KM]],
    style: {
      ...base, fillColor: '#1d5bc6', fillOpacity: 0.8, strokeColor: '#ffffff', strokeWidth: 0, circleRadius: 3, labels: labels(''),
      vectorStyleMode: 'graduated', vectorStyleProperty: 'road_km', vectorStyleClassCount: 4, vectorStyleColorRamp: 'FlagBlue', vectorStyleClassificationScheme: 'manual', vectorStyleExpression: '',
      vectorStyleStops: [2, 5, 10, 20].map((v, i, a) => ({ value: v, color: RAMPS.FlagBlue[i + 1], label: i < a.length - 1 ? `${v} to ${a[i + 1]} km` : `${v} km or more` })),
    },
    popup: minPopup('road_km', 'To an all-season road, km'),
    ...meta('Rural, more than 2 km from an all-season road', `The people left out of the Rural Access Index (SDG 9.1.1): rural cells (fewer than ${RURAL_DENSITY} people per km²) more than ${RAI_KM} km in a straight line from a mapped road other than a track. ${TRAVEL_ABSTRACT}`, 'ODbL-1.0', `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`),
  },
)

// Critical bridges: sized by people crossing, coloured by the detour if closed
const bridgeLayer = {
  id: 'bridges-critical',
  name: 'Critical bridges: detour if closed (hospital trips)',
  type: 'geojson',
  source: { type: 'geojson', data: `${SITE}geolibre/bridges-critical.geojson` },
  visible: false,
  opacity: 1,
  groupId: 'g-access',
  style: {
    ...base, fillColor: '#ce1126', fillOpacity: 0.92, strokeColor: '#ffffff', strokeWidth: 0.75, circleRadius: 3.5, labels: labels(''),
    vectorStyleMode: 'graduated', vectorStyleProperty: 'detour_min', vectorStyleClassCount: 5, vectorStyleColorRamp: 'custom', vectorStyleClassificationScheme: 'manual', vectorStyleExpression: '',
    vectorStyleStops: [
      { value: 0, color: '#f5b0b8', label: 'Under 10 min' },
      { value: 10, color: '#e5677a', label: '10 to 30 min' },
      { value: 30, color: '#ce1126', label: '30 min to 1 h' },
      { value: 60, color: '#850a18', label: 'Over 1 h' },
      { value: NO_ROUTE, color: '#2b2b33', label: `No way round within ${BR.detourCap / 60} h` },
    ],
  },
  popup: {
    click: true, hover: true, titleField: 'name',
    fields: [
      { field: 'if_closed', label: 'If closed', hover: true },
      num('hosp_people', 'People whose fastest hospital trip crosses it'),
      num('town_people', 'People whose fastest trip to a town hall crosses it'),
      num('person_hours', 'Person-hours at stake'),
      num('length_m', 'Length, m'),
      { field: 'road', label: 'Road class' },
      { field: 'region', label: 'Region' },
    ].map((f, i) => ({ ...f, hover: i < 2 })),
  },
  ...meta(
    'Critical bridges',
    `Road bridges (tertiary and above) on someone's fastest route to a hospital, from scripts/build-bridges.mjs. People: residents whose fastest road and ferry trip to the nearest hospital crosses the bridge. Detour: the quickest way from one end of the bridge to the other by road or ferry with the bridge closed, searched up to ${BR.detourCap / 60} hours; it is the most a trip can lose, since some people would go to another hospital. Person-hours: people times detour, no way round counted as ${BR.detourCap / 60} hours. A road or ferry missing from OpenStreetMap makes a bridge look more critical than it is.`,
    'ODbL-1.0',
    `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`,
  ),
}
accessLayers.push(bridgeLayer)

// Hazard zones by class, and the faults
const hazardLayers = [
  ...HDEFS.hazards
    .filter((h) => h.id !== 'fault')
    .map((h) => ({
      id: `hz-${h.id}`,
      name: h.what.replace(/ \(.*\)$/, ''),
      type: 'geojson',
      source: { type: 'geojson', data: `${SITE}geolibre/hazard-${h.id}.geojson` },
      visible: false,
      opacity: 0.75,
      groupId: 'g-hazards',
      style: {
        ...base, fillColor: h.colors[1], fillOpacity: 0.85, strokeColor: '#ffffff', strokeWidth: 0, circleRadius: 3, labels: labels(''),
        vectorStyleMode: 'categorized', vectorStyleProperty: 'cls', vectorStyleClassCount: h.classes.length, vectorStyleColorRamp: 'custom', vectorStyleClassificationScheme: 'first',
        vectorStyleStops: h.classes.map((label, i) => ({ value: i + 1, color: h.colors[i], label })), vectorStyleExpression: '',
      },
      popup: { click: true, hover: true, titleField: 'hazard', fields: [{ field: 'class', label: 'Class', hover: true }, { field: 'exposed', label: 'Counted as exposed' }] },
      ...meta(h.what, `${h.what}, in classes, on a Web Mercator grid of 1 km cells. Exposed means ${h.exposed}. ${HAZ.sources[h.id]}. For a site decision, use HazardHunterPH (PHIVOLCS, MGB, PAGASA).`, h.id === 'landslide' ? 'public domain' : h.id === 'wind' ? 'CC0-1.0' : 'CC-BY-4.0', HAZ.sources[h.id]),
    })),
  {
    id: 'hz-fault',
    name: 'Active faults',
    type: 'geojson',
    source: { type: 'geojson', data: `${SITE}hazards/faults.geojson` },
    visible: false,
    opacity: 1,
    groupId: 'g-hazards',
    style: { ...base, fillColor: '#a3271f', fillOpacity: 1, strokeColor: '#a3271f', strokeWidth: 1.8, circleRadius: 3, labels: labels('') },
    popup: { click: true, hover: true, titleField: 'name', fields: [{ field: 'slip', label: 'Slip', hover: true }] },
    ...meta('Active faults', `Mapped active faults near the Philippines. ${HAZ.sources.fault}. Traces are mapped at regional scale and can be off by a kilometre or more.`, 'CC-BY-SA-4.0', HAZ.sources.fault),
  },
]

// The infrastructure layers, as on the dashboard map: lines first, then points smallest to largest
const infraLayers = [...LAYERS.layers]
  .map((l) => ({ ...l, geom: INFRA.layers.find((m) => m.id === l.id)?.geom ?? 'point' }))
  .sort((a, b) => (a.geom === b.geom ? (a.size ?? 0) - (b.size ?? 0) : a.geom === 'line' ? -1 : 1))
  .map((l) => ({
    id: l.id,
    name: l.name,
    type: 'geojson',
    source: { type: 'geojson', data: `${SITE}infra/${l.id}.geojson` },
    visible: false,
    opacity: 1,
    groupId: 'g-infra',
    style:
      l.geom === 'line'
        ? { ...base, strokeColor: l.color, strokeWidth: (l.width ?? 1) * 1.5, strokeDash: l.dash ? [2, 1.5] : [], fillColor: l.color, fillOpacity: 1, circleRadius: 3, labels: labels('') }
        : { ...base, fillColor: l.color, fillOpacity: 0.95, strokeColor: '#ffffff', strokeWidth: 0.75, circleRadius: l.size ?? 2, labels: labels('') },
    popup: {
      click: true,
      hover: true,
      titleField: 'name',
      fields: [
        { field: 'kind', label: 'Type', hover: true },
        ...(l.id === 'power_plants' ? [num('mw', 'Installed, MW (DOE)', { decimals: 1 }), num('dep', 'Dependable, MW (DOE)', { decimals: 1 }), { field: 'doe', label: 'DOE list name' }] : []),
        ...(l.geom === 'line' ? [num('km', 'Length, km', { decimals: 2 })] : []),
        ...(l.id === 'bridges' ? [num('m', 'Length, m', { decimals: 0 })] : []),
        { field: 'kv', label: 'Voltage, kV' },
        { field: 'ref', label: 'Reference' },
        { field: 'operator', label: 'Operator' },
        { field: 'r', label: 'Region' },
      ],
    },
    ...meta(l.name, `${l.desc}. Mapped in OpenStreetMap (extract of ${INFRA.extract}); not an official inventory, and coverage differs by region.`, 'ODbL-1.0', ATTR_OSM),
  }))
// The main networks stay on for context

// Drives the atlas and its table; kept hidden, as the mask and the choropleth already show the region
const tableLayer = {
  id: 'report-table',
  name: 'Region pages (atlas)',
  type: 'geojson',
  source: { type: 'geojson', data: `${SITE}geolibre/regions-table.geojson` },
  visible: false,
  opacity: 1,
  groupId: 'g-regions',
  style: { ...base, fillColor: '#111827', fillOpacity: 1, strokeColor: '#ffffff', strokeWidth: 1, circleRadius: 3, labels: labels('') },
  ...meta('Region pages (atlas)', 'One polygon per region with its hospital travel-time and access figures under plain column names. It drives the Print Layout atlas, one page per region, and each page\'s table. The same values as the regional analysis layers.', 'ODbL-1.0', `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`),
}

// Hospitals on, so each region page shows them against the travel-time cells
for (const L of infraLayers) if (L.id === 'hospitals') L.visible = true

// ---------------------------------------------------------------------------------------------
// Planning analyses (scripts/build-planning.mjs) and the controls that drive them.
// Derived layers are DuckDB queries or vector tools that GeoLibre reruns whenever a control
// in the Layers panel's App Controls changes. A query names a layer by the slug of its name
// ("Travel cells" is travel_cells), so the base layers keep short, stable names.
const PLAN = json('src/data/planning-summary.json')
const ATTR_POP = `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0)`
const PLAN_ABSTRACT = `Travel by road and ferry over OpenStreetMap at typical speeds, from scripts/build-planning.mjs; no traffic or schedules, so real trips take longer.`
const plan = (o) => ({ type: 'geojson', visible: false, opacity: 1, groupId: 'g-planning', ...o })
const derived = (o) => ({ ...plan(o), source: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } })
const sql = (text, upstream, params) => ({ kind: 'sql-query', engine: 'duckdb', sql: text.replace(/\s+/g, ' ').trim(), upstreamLayerIds: upstream, parameterIds: params, autoUpdate: true })
const point = (color, r = 4) => ({ ...base, fillColor: color, fillOpacity: 0.95, strokeColor: '#ffffff', strokeWidth: 1, circleRadius: r, labels: labels('') })
const cellStyle = (color) => ({ ...base, fillColor: color, fillOpacity: 0.8, strokeColor: '#ffffff', strokeWidth: 0, circleRadius: 3, labels: labels('') })
const stops = (field, ramp, cuts, unit = '', from = 0) => ({
  vectorStyleMode: 'graduated', vectorStyleProperty: field, vectorStyleClassCount: cuts.length, vectorStyleColorRamp: 'custom', vectorStyleClassificationScheme: 'manual', vectorStyleExpression: '',
  vectorStyleStops: cuts.map((v, i) => ({ value: v, color: RAMPS[ramp][i + from], label: i < cuts.length - 1 ? `${fmtN(v)} to ${fmtN(cuts[i + 1])}${unit}` : `${fmtN(v)}${unit} or more` })),
})
const FLAGS = ['river', 'coast', 'landslide', 'fault'].map((k) => ({ field: k, label: { river: 'River flood zone, 100-year (1 = yes)', coast: 'Coastal flood zone, 100-year (1 = yes)', landslide: 'High landslide susceptibility (1 = yes)', fault: `Within ${HDEFS.faultKm} km of an active fault (1 = yes)` }[k] }))

// The controls. Values are the defaults the project opens with.
const FACILITY = [
  { value: 'hosp', label: 'Hospital' },
  { value: 'health', label: 'Hospital or clinic' },
  { value: 'school', label: 'School' },
  { value: 'town', label: 'Town or city hall' },
  { value: 'port', label: 'Port' },
  { value: 'airport', label: 'Airport with scheduled flights' },
]
const REGION_OPTS = [{ value: 'All', label: 'All regions' }, ...REGIONS.map((r) => ({ value: r.code, label: `${r.code} · ${r.name}` }))]
const appParameters = [
  { id: 'facility', type: 'select', label: 'Travel time to', options: FACILITY, defaultValue: 'hosp', value: 'hosp' },
  { id: 'minutes', type: 'number', label: 'More than', min: 15, max: 240, step: 15, unit: 'min', defaultValue: 60, value: 60 },
  { id: 'region', type: 'select', label: 'Region', options: REGION_OPTS, defaultValue: 'All', value: 'All' },
  { id: 'sites', type: 'number', label: 'New hospitals to build', min: 1, max: PLAN.sites.picked, step: 1, unit: 'sites', defaultValue: 10, value: 10 },
  { id: 'radius', type: 'number', label: 'Straight-line radius around each new hospital', min: 5, max: 40, step: 5, unit: 'km', defaultValue: 15, value: 15 },
  {
    id: 'hazard', type: 'select', label: 'Facilities exposed to',
    options: [{ value: 'any', label: 'Any of these hazards' }, { value: 'river', label: 'River flood (100-year)' }, { value: 'coast', label: 'Coastal flood (100-year)' }, { value: 'landslide', label: 'Landslide (high)' }, { value: 'fault', label: `Active fault (${HDEFS.faultKm} km)` }],
    defaultValue: 'any', value: 'any',
  },
  { id: 'kind', type: 'select', label: 'Facility type', options: [{ value: 'All', label: 'All types' }, ...Object.keys(PLAN.facilities).map((k) => ({ value: k, label: k }))], defaultValue: 'Hospital', value: 'Hospital' },
  {
    id: 'sector', type: 'select', label: 'Access score for',
    options: [{ value: 'overall', label: 'All seven sectors' }, ...SA_SECTORS.map((s) => ({ value: s, label: SA_NAME[s] }))],
    defaultValue: 'overall', value: 'overall',
  },
  { id: 'below', type: 'number', label: 'Access score below', min: 10, max: 100, step: 10, unit: 'of 100', defaultValue: 50, value: 50 },
  { id: 'year', type: 'number', label: 'RIDI year', min: Math.min(...PANEL.map((r) => r.year)), max: Math.max(...PANEL.map((r) => r.year)), step: 1, unit: '', defaultValue: 2025, value: 2025 },
]

// RIDI by year: the panel as one polygon per region and year, so a control can pick the year
const regionGeom = Object.fromEntries(regionsFc.features.map((f) => [f.properties.code, f.geometry]))
const byYear = {
  type: 'FeatureCollection',
  features: PANEL.map((r) => ({
    type: 'Feature',
    properties: { code: r.code, name: r.name, island: r.island, year: r.year, ridi: r.RIDI, eidi: r.EIDI, sidi: r.SIDI, rank: r.nationalRank, ...Object.fromEntries(SECTORS.map((s) => [s.key.toLowerCase(), Math.round(r[s.key] * 1000) / 1000])) },
    geometry: regionGeom[r.code],
  })),
}
for (const f of byYear.features) for (const k of ['ridi', 'eidi', 'sidi']) f.properties[k] = Math.round(f.properties[k] * 1000) / 1000
writeFileSync('public/geolibre/ridi-by-year.geojson', JSON.stringify(byYear))

const SITES_ABSTRACT = `Where ${PLAN.sites.picked} new hospitals would bring the most people within ${PLAN.limit} minutes, picked one at a time (greedy maximal coverage) from ${PLAN.sites.candidates} municipal and city halls more than ${PLAN.limit} minutes from a hospital. Each pick counts only people not already covered by an existing hospital or an earlier pick. ${PLAN_ABSTRACT} A shortlist for site study, not a siting decision: land, staff, referral networks and hazards decide.`
const RIDI_POPUP = [num('ridi', 'RIDI', { decimals: 3, thousands: false }), num('eidi', 'EIDI', { decimals: 3, thousands: false }), num('sidi', 'SIDI', { decimals: 3, thousands: false }), num('rank', 'Rank of 18', { thousands: false }), ...SECTORS.map((s) => num(s.key.toLowerCase(), s.name, { decimals: 3, thousands: false }))]

const SA_LICENSE = 'ODbL-1.0; CC-BY-NC-SA-4.0 (Ookla speed tests)'
const SA_ATTR = `${ATTR_OSM}; Kontur Population 2023 (CC BY 4.0); High Resolution Electricity Access, University of Michigan; gridfinder (Arderne et al. 2020, CC BY 4.0); Speedtest® by Ookla® Global Fixed and Mobile Network Performance Maps (CC BY-NC-SA 4.0)`
const SA_ABSTRACT = `Access by sector, measured from the map (scripts/build-sector-access.mjs; method in docs/access-methods.md): for each RIDI sector two or more indicators (transport by road, sea and air; education basic and higher), scored per populated H3 cell (about 5 km²) and weighted by people. Health: a hospital or clinic within 30 min and a hospital within 1 h by road (DOH AO 2020-0019), and facilities per 10,000 people within 60 min shared among all who reach them (E2SFCA). Education: a school within 30 min on foot and schools per 10,000 within 30 min (E2SFCA), and a university or college within 60 min. Transport: the Rural Access Index (SDG 9.1.1) and a bus terminal within 30 min (road), a port or ferry terminal within 60 min (sea) and an airport or airstrip within 2 h (air). Energy: within 5 km of the grid as gridfinder predicts it (or 10 km of a 69 kV+ line or substation), and the electrification of settlements from night lights (HREA, 2020). Water: drinking water on premises and safely managed drinking water, modelled by province for 2020 (Greenwood et al. 2024, Science). ICT: mobile speed tests nearby or a mapped tower within 5 km, and speed tests averaging 25 Mbps or more (Ookla, 2024 Q4). Solid waste: a materials recovery facility or transfer station within 30 min and a landfill within 60 min. Facilities are what OpenStreetMap has mapped.`
const SA_POPUP = [num('overall', 'All sectors, score of 100'), ...SA_SECTORS.map((s) => num(s.toLowerCase(), SA_NAME[s])), num('people', 'People'), num('hlt_per_10k', 'Health facilities per 10,000 within 60 min', { decimals: 2 }), num('edu_per_10k', 'Schools per 10,000 within 30 min', { decimals: 2 }), { field: 'province', label: 'Province' }]
const scoreStops = (field) => ({
  ...stops(field, 'FlagBlue', [0]), vectorStyleClassCount: 5,
  vectorStyleStops: [
    { value: 0, color: '#ce1126', label: 'Under 20' },
    { value: 20, color: '#f08a7e', label: '20 to 40' },
    { value: 40, color: '#f3e3b5', label: '40 to 60' },
    { value: 60, color: RAMPS.FlagBlue[2], label: '60 to 80' },
    { value: 80, color: RAMPS.FlagBlue[4], label: '80 or more' },
  ],
})
const planningLayers = [
  plan({
    id: 'pl-sector-cells', name: 'Sector access cells', source: { type: 'geojson', data: `${SITE}geolibre/sector-access-cells.geojson` },
    style: { ...cellStyle('#1d5bc6'), ...scoreStops('overall') },
    popup: { click: true, hover: true, titleField: 'region', fields: SA_POPUP.map((f, i) => ({ ...f, hover: i < 1 })) },
    ...meta('Sector access cells', `Every populated cell with its access score out of 100 for each sector and overall. ${SA_ABSTRACT}`, SA_LICENSE, SA_ATTR),
  }),
  plan({
    id: 'acc-provinces', groupId: 'g-access', name: 'Access by sector: provinces', source: { type: 'geojson', data: `${SITE}geolibre/sector-access-provinces.geojson` },
    style: { ...base, fillColor: '#1d5bc6', fillOpacity: 0.8, strokeColor: '#ffffff', strokeWidth: 0.8, circleRadius: 3, labels: labels(''), ...scoreStops('acc_overall') },
    popup: { click: true, hover: true, titleField: 'name', fields: [num('acc_overall', 'All sectors, score of 100', { decimals: 1 }), ...SA_SECTORS.map((s) => num(`acc_${s.toLowerCase()}`, SA_NAME[s], { decimals: 1 })), num('people', 'People'), { field: 'region', label: 'Region' }].map((f, i) => ({ ...f, hover: i < 1 })) },
    ...meta('Access by sector: provinces', `Each of the 83 provinces with its access score out of 100, overall and by sector. ${SA_ABSTRACT}`, SA_LICENSE, SA_ATTR),
  }),
  // Base layers the queries read. Hidden: the derived layers above them are what the map shows.
  plan({
    id: 'pl-travel', name: 'Travel cells', source: travelSource,
    style: { ...cellStyle('#1d5bc6'), ...stops('hosp_min', 'FlagBlue', [0, 30, 60, 120, 240], ' min') },
    popup: minPopup('hosp_min', 'To a hospital, min'),
    ...meta('Travel cells', `Every populated H3 cell (about 5 km²) with its quickest trip to each kind of facility. ${TRAVEL_ABSTRACT}`, 'ODbL-1.0', ATTR_POP),
  }),
  plan({
    id: 'pl-sites', name: 'New hospital sites', source: { type: 'geojson', data: `${SITE}geolibre/new-hospital-sites.geojson` },
    style: { ...point('#15171b', 5), labels: { ...labels('rank'), size: 11, offsetY: -1.3, anchor: 'bottom' } },
    popup: { click: true, hover: true, titleField: 'site', fields: [num('rank', 'Pick', { thousands: false }), num('new_people', `People newly within ${PLAN.limit} min`), num('cumulative_people', 'Running total'), num('cumulative_pct', `Share of the ${fmtN(PLAN.peopleFar)} people now beyond ${PLAN.limit} min`, { decimals: 1, suffix: '%' }), { field: 'kind', label: 'Site' }, { field: 'region', label: 'Region' }, ...FLAGS].map((f, i) => ({ ...f, hover: i < 2 })) },
    ...meta('New hospital sites', SITES_ABSTRACT, 'ODbL-1.0', ATTR_POP),
  }),
  plan({
    id: 'pl-exposed', name: 'Facilities in hazard zones', source: { type: 'geojson', data: `${SITE}geolibre/facilities-exposed.geojson` },
    style: { ...point('#ce1126', 3), vectorStyleMode: 'categorized', vectorStyleProperty: 'count', vectorStyleClassCount: 3, vectorStyleColorRamp: 'custom', vectorStyleClassificationScheme: 'first', vectorStyleExpression: '', vectorStyleStops: [{ value: 1, color: '#e5677a', label: 'One hazard' }, { value: 2, color: '#ce1126', label: 'Two hazards' }, { value: 3, color: '#850a18', label: 'Three or more' }] },
    popup: { click: true, hover: true, titleField: 'name', fields: [{ field: 'hazards', label: 'Exposed to' }, { field: 'kind', label: 'Type' }, { field: 'region', label: 'Region' }, num('count', 'Hazards', { thousands: false }), ...FLAGS].map((f, i) => ({ ...f, hover: i < 2 })) },
    ...meta('Facilities in hazard zones', `Hospitals, clinics, schools, evacuation centres, fire and police stations and town halls mapped in OpenStreetMap that sit in a 100-year river or coastal flood zone, on high landslide susceptibility, or within ${HDEFS.faultKm} km of an active fault. Typhoon wind is left out: most of the country is exposed. ${HAZ.sources.river}; ${HAZ.sources.coast}; ${HAZ.sources.landslide}; ${HAZ.sources.fault}. Global models at about 1 km: check any site in HazardHunterPH.`, 'ODbL-1.0', ATTR_OSM),
  }),
  plan({
    id: 'pl-years', name: 'RIDI by year', source: { type: 'geojson', data: `${SITE}geolibre/ridi-by-year.geojson` },
    style: { ...base, fillColor: '#1d5bc6', fillOpacity: 0.85, strokeColor: '#ffffff', strokeWidth: 1, circleRadius: 3, labels: labels('code'), ...stops('ridi', 'FlagBlue', [0, 0.45, 0.55, 0.65, 0.75]) },
    popup: { click: true, hover: true, titleField: 'name', fields: [num('year', 'Year', { thousands: false }), ...RIDI_POPUP].map((f, i) => ({ ...f, hover: i < 2 })) },
    ...meta('RIDI by year', 'The dashboard panel, one polygon per region and year. Illustrative values of the prototype, not official statistics.', 'CC-BY-4.0', 'RIDI dashboard prototype'),
  }),

  // What the controls drive
  derived({
    id: 'pl-years-pick', name: 'RIDI in the chosen year', visible: false,
    style: { ...base, fillColor: '#1d5bc6', fillOpacity: 0.85, strokeColor: '#ffffff', strokeWidth: 1, circleRadius: 3, labels: labels('code'), ...stops('ridi', 'FlagBlue', [0, 0.45, 0.55, 0.65, 0.75]) },
    popup: { click: true, hover: true, titleField: 'name', fields: RIDI_POPUP.map((f, i) => ({ ...f, hover: i < 2 })) },
    derivation: sql('SELECT * FROM ridi_by_year WHERE year = {{year}}', ['pl-years'], ['year']),
    ...meta('RIDI in the chosen year', 'RIDI by region in the year set by the RIDI year control. Illustrative panel, not official statistics.', 'CC-BY-4.0', 'RIDI dashboard prototype'),
  }),
  derived({
    id: 'pl-far', name: 'People beyond the travel time (controls)',
    style: {
      ...cellStyle('#1d5bc6'), ...stops('minutes', 'FlagBlue', [15], ' min'), vectorStyleClassCount: 5,
      vectorStyleStops: [
        { value: 15, color: RAMPS.FlagBlue[1], label: '15 min to 1 h' },
        { value: 60, color: RAMPS.FlagBlue[2], label: '1 to 2 h' },
        { value: 120, color: RAMPS.FlagBlue[3], label: '2 to 4 h' },
        { value: 240, color: RAMPS.FlagBlue[4], label: '4 h or more' },
        { value: NO_ROUTE, color: '#2b2b33', label: 'No road or ferry route' },
      ],
    },
    popup: minPopup('minutes', 'Minutes to the chosen facility'),
    derivation: sql(
      `SELECT * FROM (
         SELECT *, CASE {{facility}} WHEN 'hosp' THEN hosp_min WHEN 'health' THEN health_min WHEN 'school' THEN school_min
                   WHEN 'town' THEN town_min WHEN 'port' THEN port_min ELSE airport_min END AS minutes
         FROM travel_cells)
       WHERE minutes > {{minutes}} AND ({{region}} = 'All' OR region = {{region}})`,
      ['pl-travel'], ['facility', 'minutes', 'region'],
    ),
    ...meta('People beyond the travel time', `Populated cells farther than the chosen time from the chosen kind of facility, in the chosen region; set them under App Controls in the Layers panel. ${TRAVEL_ABSTRACT}`, 'ODbL-1.0', ATTR_POP),
  }),
  derived({
    id: 'pl-sector-low', name: 'People below the access score (controls)',
    style: { ...cellStyle('#ce1126'), ...scoreStops('score') },
    popup: { click: true, hover: true, titleField: 'region', fields: [num('score', 'Score for the chosen sector, of 100'), ...SA_POPUP].map((f, i) => ({ ...f, hover: i < 2 })) },
    derivation: sql(
      `SELECT * FROM (
         SELECT *, CASE {{sector}} WHEN 'ENR' THEN enr WHEN 'WTR' THEN wtr WHEN 'ICT' THEN ict WHEN 'TRN' THEN trn
                   WHEN 'EDU' THEN edu WHEN 'HLT' THEN hlt WHEN 'SWM' THEN swm ELSE overall END AS score
         FROM sector_access_cells)
       WHERE score < {{below}} AND ({{region}} = 'All' OR region = {{region}})`,
      ['pl-sector-cells'], ['sector', 'below', 'region'],
    ),
    ...meta('People below the access score', `Populated cells whose access score for the chosen sector (or all seven) is below the chosen score, in the chosen region; set them under App Controls. ${SA_ABSTRACT}`, SA_LICENSE, SA_ATTR),
  }),
  derived({
    id: 'pl-reach', name: 'Radius around the new hospitals (controls)', opacity: 0.6,
    style: { ...base, fillColor: '#15171b', fillOpacity: 0.06, strokeColor: '#15171b', strokeWidth: 1.2, strokeDash: [2, 1.5], circleRadius: 3, labels: labels('') },
    derivation: { kind: 'vector-tool', toolId: 'buffer', parameters: { layer: 'pl-sites-top', distance: 15, units: 'kilometers', side: 'outside', dissolve: false }, parameterBindings: { distance: 'radius' }, autoUpdate: true },
    ...meta('Radius around the new hospitals', 'A straight-line circle around each chosen new hospital, set by the radius control. For a sense of scale only: the planning uses travel time, which roads, ferries and terrain bend.', 'ODbL-1.0', ATTR_OSM),
  }),
  derived({
    id: 'pl-sites-top', name: 'New hospitals to build (controls)', visible: true,
    style: { ...point('#15171b', 6), strokeColor: '#ffffff', strokeWidth: 1.5, labels: { ...labels('rank'), size: 12, offsetY: -1.4, anchor: 'bottom' } },
    popup: { click: true, hover: true, titleField: 'site', fields: [num('rank', 'Pick', { thousands: false }), num('new_people', `People newly within ${PLAN.limit} min`), num('cumulative_people', 'Running total'), num('cumulative_pct', `Share of people now beyond ${PLAN.limit} min`, { decimals: 1, suffix: '%' }), { field: 'region', label: 'Region' }, ...FLAGS].map((f, i) => ({ ...f, hover: i < 2 })) },
    derivation: sql("SELECT * FROM new_hospital_sites WHERE rank <= {{sites}} AND ({{region}} = 'All' OR region = {{region}})", ['pl-sites'], ['sites', 'region']),
    ...meta('New hospitals to build', `The first picks, as many as the New hospitals control says. ${SITES_ABSTRACT}`, 'ODbL-1.0', ATTR_POP),
  }),
  derived({
    id: 'pl-exposed-pick', name: 'Facilities exposed (controls)',
    style: { ...point('#ce1126', 4), vectorStyleMode: 'categorized', vectorStyleProperty: 'count', vectorStyleClassCount: 3, vectorStyleColorRamp: 'custom', vectorStyleClassificationScheme: 'first', vectorStyleExpression: '', vectorStyleStops: [{ value: 1, color: '#e5677a', label: 'One hazard' }, { value: 2, color: '#ce1126', label: 'Two hazards' }, { value: 3, color: '#850a18', label: 'Three or more' }] },
    popup: { click: true, hover: true, titleField: 'name', fields: [{ field: 'hazards', label: 'Exposed to' }, { field: 'kind', label: 'Type' }, { field: 'region', label: 'Region' }].map((f, i) => ({ ...f, hover: i < 2 })) },
    derivation: sql(
      `SELECT * FROM facilities_in_hazard_zones
       WHERE (CASE {{hazard}} WHEN 'river' THEN river = 1 WHEN 'coast' THEN coast = 1 WHEN 'landslide' THEN landslide = 1 WHEN 'fault' THEN fault = 1 ELSE count >= 1 END)
         AND ({{kind}} = 'All' OR kind = {{kind}}) AND ({{region}} = 'All' OR region = {{region}})`,
      ['pl-exposed'], ['hazard', 'kind', 'region'],
    ),
    ...meta('Facilities exposed', 'The facilities in hazard zones, filtered by the hazard, facility type and region controls.', 'ODbL-1.0', ATTR_OSM),
  }),

  // Fixed analyses
  plan({
    id: 'pl-catch', name: 'Hospital catchments: people served', opacity: 0.85, source: { type: 'geojson', data: `${SITE}geolibre/catchments.geojson` },
    style: { ...base, fillColor: '#1d5bc6', fillOpacity: 0.8, strokeColor: '#ffffff', strokeWidth: 0.4, circleRadius: 3, labels: labels(''), ...stops('people', 'FlagBlue', [0, 25000, 75000, 150000, 300000]) },
    popup: { click: true, hover: true, titleField: 'hospital', fields: [num('people', 'People for whom it is the nearest hospital'), num('people_over_30', `Of them, more than ${PLAN.limit} min away`), num('mean_min', 'Average trip, min', { thousands: false }), num('cells', 'Cells'), { field: 'region', label: 'Region' }].map((f, i) => ({ ...f, hover: i < 2 })) },
    ...meta('Hospital catchments', `Each populated cell assigned to the hospital it reaches fastest, then merged per hospital: the people each hospital would serve if everyone went to the nearest one. ${fmtN(PLAN.hospitals)} hospitals; ones that are nobody's nearest have no catchment. ${PLAN_ABSTRACT}`, 'ODbL-1.0', ATTR_POP),
  }),
  plan({
    id: 'pl-load', name: 'Hospital load: people per hospital', source: { type: 'geojson', data: `${SITE}geolibre/hospital-load.geojson` },
    style: { ...point('#b8860b', 4), ...stops('people', 'Gold', [0, 25000, 75000, 150000, 300000]) },
    popup: { click: true, hover: true, titleField: 'hospital', fields: [num('people', 'People in its catchment'), num('people_over_30', `More than ${PLAN.limit} min away`), num('mean_min', 'Average trip, min', { thousands: false }), { field: 'region', label: 'Region' }, ...FLAGS].map((f, i) => ({ ...f, hover: i < 2 })) },
    ...meta('Hospital load', `Mapped hospitals by the number of people for whom each is the nearest by road and ferry, with the hazards at its site. ${PLAN_ABSTRACT} Beds and staff are not mapped, so this is demand, not capacity.`, 'ODbL-1.0', ATTR_POP),
  }),
  plan({
    id: 'pl-double', name: `Far from a hospital and in a hazard zone`, source: { type: 'geojson', data: `${SITE}geolibre/double-burden.geojson` },
    style: { ...cellStyle('#ce1126'), ...stops('people', 'FlagRed', [0, 250, 1000, 2500, 5000], '', 0) },
    popup: { click: true, hover: true, titleField: 'region', fields: [num('people', 'People in the cell'), { field: 'hazards', label: 'Exposed to' }, num('hosp_min', 'To a hospital, min (9999: no route)', { thousands: false }), ...FLAGS].map((f, i) => ({ ...f, hover: i < 2 })) },
    ...meta('Double burden', `${fmtN(PLAN.doubleBurden.people)} people in ${fmtN(PLAN.doubleBurden.cells)} cells live more than ${PLAN.limit} minutes from a hospital and in a river or coastal flood zone or on high landslide susceptibility: the places where a disaster cuts people off from care. ${PLAN_ABSTRACT}`, 'ODbL-1.0', ATTR_POP),
  }),
]

// GeoLibre shows a derived layer's saved output when the project opens and reruns the query only
// when a control or an input changes, so the build saves each output at the default control values.
const DEF = Object.fromEntries(appParameters.map((p) => [p.id, p.defaultValue]))
const inRegion = (r) => DEF.region === 'All' || r === DEF.region
const minutesTo = (p) => p[`${DEF.facility}_min`]
const SITES_FC = json('public/geolibre/new-hospital-sites.geojson')
const sitesTop = SITES_FC.features.filter((f) => f.properties.rank <= DEF.sites && inRegion(f.properties.region))
const circle = ([lon, lat], km, n = 48) => {
  const ring = Array.from({ length: n + 1 }, (_, i) => {
    const a = (2 * Math.PI * (i % n)) / n
    return [Math.round((lon + (km / (111.32 * Math.cos(lat * RAD))) * Math.cos(a)) * 1e5) / 1e5, Math.round((lat + (km / 110.574) * Math.sin(a)) * 1e5) / 1e5]
  })
  return { type: 'Polygon', coordinates: [ring] }
}
const exposedAll = json('public/geolibre/facilities-exposed.geojson').features
const DEFAULT_OUTPUT = {
  'pl-years-pick': { file: 'default-ridi-year', features: byYear.features.filter((f) => f.properties.year === DEF.year) },
  'pl-far': {
    file: 'default-travel',
    features: travelFeatures.filter((f) => inRegion(f.properties.region) && minutesTo(f.properties) > DEF.minutes).map((f) => ({ ...f, properties: { ...f.properties, minutes: minutesTo(f.properties) } })),
  },
  'pl-sites-top': { file: 'default-sites', features: sitesTop },
  'pl-sector-low': {
    file: 'default-sector-low',
    features: sectorCellFeatures
      .map((f) => ({ ...f, properties: { ...f.properties, score: f.properties[DEF.sector === 'overall' ? 'overall' : DEF.sector.toLowerCase()] } }))
      .filter((f) => f.properties.score < DEF.below && inRegion(f.properties.region)),
  },
  'pl-reach': { file: 'default-reach', features: sitesTop.map((f) => ({ type: 'Feature', properties: f.properties, geometry: circle(f.geometry.coordinates, DEF.radius) })) },
  'pl-exposed-pick': { file: 'default-exposed', features: exposedAll.filter((f) => (DEF.kind === 'All' || f.properties.kind === DEF.kind) && inRegion(f.properties.region) && (DEF.hazard === 'any' ? f.properties.count >= 1 : f.properties[DEF.hazard] === 1)) },
}
for (const [id, { file, features }] of Object.entries(DEFAULT_OUTPUT)) {
  const L = planningLayers.find((l) => l.id === id)
  const fc = { type: 'FeatureCollection', features }
  // As files: GeoLibre loads a derived layer's saved output from a URL, not from inline data
  writeFileSync(`public/geolibre/${file}.geojson`, JSON.stringify(fc))
  L.source = { type: 'geojson', data: `${SITE}geolibre/${file}.geojson` }
}

// ---- Network lab: Masbate, with the Whitebox network tools (scripts/build-network.mjs)
// GeoLibre's App Controls rerun only its own vector tools and SQL, not Whitebox. So the Whitebox runs
// are saved as models (Processing > Model builder, a click to rerun) and their results ship as
// layers; the controls then pick among results precomputed for each closure and number of sites.
const NET = json('src/data/network-summary.json')
const NET_ABSTRACT = `Whitebox network tools on ${NET.area}: every mapped road, cut into pieces of at most 1 km, at typical speeds by class. Times add the walk at ${NET.walk} km/h from each cell to the road node it joins (up to ${NET.snapMetres / 1000} km) and from a hospital's node to the hospital, as the national travel times do, with no ferries or hospitals off the islands. From scripts/build-network.mjs with geolibre-wasm ${NET.wasm}, the WebAssembly build GeoLibre runs; the saved models give Whitebox's road times, without the walks.`
const net = (o) => ({ type: 'geojson', visible: false, opacity: 1, groupId: 'g-network', ...o })
const netSrc = (n) => ({ type: 'geojson', data: `${SITE}geolibre/net-${n}.geojson` })
// GeoLibre Web passes Whitebox's output_mode option as an output file, so Network Service Area fails there
// whatever it is given (validation error: output_mode must be one of 'nodes', 'edges', or 'polygons')
const NET_SERVICE = 'Not saved as a model: GeoLibre Web reads the tool’s output_mode option as a file to write, so the tool fails there; open Processing > Whitebox toolbox > Network Service Area to try it once that is fixed.'
const lineStyle = (color, width = 1.5, dash = []) => ({ ...base, strokeColor: color, strokeWidth: width, strokeDash: dash, fillColor: color, fillOpacity: 1, circleRadius: 3, labels: labels('') })
const CLOSURE = [
  { value: 'none', label: 'No roads closed' },
  { value: 'flood', label: `Roads in flood zones closed (${fmtN(NET.roads.floodKm)} km)` },
  { value: 'landslide', label: `Roads on high landslide susceptibility closed (${fmtN(NET.roads.landslideKm)} km)` },
]
appParameters.push(
  { id: 'closure', type: 'select', label: 'Masbate: road closures', options: CLOSURE, defaultValue: 'flood', value: 'flood' },
  { id: 'net_sites', type: 'number', label: 'Masbate: new hospitals (location-allocation)', min: 1, max: NET.maxNew, step: 1, unit: 'sites', defaultValue: 3, value: 3 },
)
const NET_MIN_STOPS = [
  { value: 0, color: RAMPS.FlagBlue[0], label: `Under 15 min` },
  { value: 15, color: RAMPS.FlagBlue[1], label: '15 to 30 min' },
  { value: 30, color: RAMPS.FlagBlue[2], label: '30 min to 1 h' },
  { value: 60, color: RAMPS.FlagBlue[3], label: '1 to 2 h' },
  { value: 120, color: RAMPS.FlagBlue[4], label: '2 h or more' },
  { value: NET.noRoute, color: '#2b2b33', label: 'No road route to a hospital' },
]
const netMinutes = (field) => ({ vectorStyleMode: 'graduated', vectorStyleProperty: field, vectorStyleClassCount: NET_MIN_STOPS.length, vectorStyleColorRamp: 'custom', vectorStyleClassificationScheme: 'manual', vectorStyleExpression: '', vectorStyleStops: NET_MIN_STOPS })
const ROAD_POPUP = [{ field: 'kind', label: 'Road class' }, num('km', 'Length, km', { decimals: 2 }), num('minutes', 'Minutes to drive', { decimals: 1 }), num('flood', 'In a flood zone (1 = yes)', { thousands: false }), num('landslide', 'High landslide susceptibility (1 = yes)', { thousands: false })]
const CELL_POPUP = [num('people', 'People'), num('min_open', 'Minutes to a hospital, no closures (9999: no route)', { thousands: false }), num('min_flood', 'With flood closures', { thousands: false }), num('min_slide', 'With landslide closures', { thousands: false }), num('lost_flood', `Loses ${NET.limit}-min access in a flood (1 = yes)`, { thousands: false })]
const pct1 = (a) => r1((a / NET.people) * 100)
const networkLayers = [
  // The tools' inputs
  net({ id: 'net-roads', name: 'Masbate roads (network)', source: netSrc('roads'), style: lineStyle('#9aa3ad', 1), popup: { click: true, hover: false, titleField: 'kind', fields: ROAD_POPUP }, ...meta('Masbate roads', `${fmtN(NET.roads.pieces)} pieces of road, ${fmtN(NET.roads.km)} km, each with cost (minutes per metre at its class speed) and the closure fields none, flood and landslide used as blocked_field. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-main', name: 'Masbate main roads', source: netSrc('main-roads'), style: lineStyle('#6b7280', 1.4), popup: { click: true, hover: false, titleField: 'kind', fields: ROAD_POPUP }, ...meta('Masbate main roads', `The roads above without residential streets and tracks, ${fmtN(NET.roads.mainKm)} km: the input to the centrality model, which is too slow on every street in a browser. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-hospitals', name: 'Masbate hospitals', source: netSrc('hospitals'), style: point('#b8860b', 5), popup: { click: true, hover: true, titleField: 'name', fields: [] }, ...meta('Masbate hospitals', `The ${NET.hospitals} hospitals mapped in OpenStreetMap on Masbate and Ticao; existing = true marks them as required in location-allocation.`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-towns', name: 'Masbate town halls', source: netSrc('towns'), style: point('#4b5563', 3.5), popup: { click: true, hover: true, titleField: 'name', fields: [{ field: 'kind', label: 'Type' }] }, ...meta('Masbate town halls', `${NET.towns} municipal and city halls: the origins of the routes and the candidate sites for new hospitals.`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-demand', name: 'Masbate population points', source: netSrc('demand'), style: cellStyle('#1d5bc6'), popup: { click: true, hover: true, titleField: 'h3', fields: [num('people', 'People')] }, ...meta('Masbate population points', `The centre of each of ${fmtN(NET.cells)} populated H3 cells, ${fmtN(NET.people)} people: demand for location-allocation, weighted by people.`, 'CC-BY-4.0', ATTR_POP) }),
  net({ id: 'net-candidates', name: 'Masbate hospital candidates', source: netSrc('candidates'), style: point('#4b5563', 3), popup: { click: true, hover: true, titleField: 'name', fields: [{ field: 'existing', label: 'Existing hospital' }] }, ...meta('Masbate hospital candidates', 'Existing hospitals (existing = true, always kept) and town halls (candidates): the facilities input of location-allocation.', 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-cells', name: 'Masbate cells', source: netSrc('cells'), style: { ...cellStyle('#1d5bc6'), ...netMinutes('min_open') }, popup: { click: true, hover: true, titleField: 'h3', fields: CELL_POPUP.map((f, i) => ({ ...f, hover: i < 2 })) }, ...meta('Masbate cells', `Minutes from each populated cell to the nearest hospital by closest facility, three runs: no closures, flood closures and landslide closures. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_POP) }),
  net({ id: 'net-sites', name: 'Masbate hospital sites', source: netSrc('sites'), style: point('#15171b', 5), popup: { click: true, hover: true, titleField: 'name', fields: [num('k', 'New hospitals in this solution', { thousands: false }), num('served', 'People it would serve')] }, ...meta('Masbate hospital sites', `Location-allocation solutions for 1 to ${NET.maxNew} new hospitals; k is the number added. Read by the New hospitals control.`, 'ODbL-1.0', ATTR_POP) }),
  net({ id: 'net-curve', name: 'Masbate coverage by new hospitals', source: netSrc('curve'), style: point('#15171b', 3), ...meta('Masbate coverage', 'One point per solution, k = 1 to 8, for the coverage chart.', 'ODbL-1.0', ATTR_POP) }),

  // Results
  net({ id: 'net-islands', name: 'Roads not joined to the main network (connected components)', source: netSrc('islands'), style: lineStyle('#ce1126', 2), popup: { click: true, hover: true, titleField: 'kind', fields: [num('component', 'Component', { thousands: false }), num('component_km', 'Km in this component', { decimals: 1 })] }, ...meta('Roads not joined to the main network', `${fmtN(NET.topology.cutOffKm)} km of road in ${NET.topology.components - 1} pieces with no mapped link to the largest network (which holds ${NET.topology.largestShare}% of road nodes): Ticao, and stretches the map leaves unconnected. Some are real gaps; many are mapping gaps worth fixing in OpenStreetMap. Network connected components and topology audit. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-central', name: 'Junctions on the most shortest paths (betweenness)', source: netSrc('central'), style: { ...point('#ce1126', 4), ...stops('betweenness', 'FlagRed', [0.05, 0.2, 0.4, 0.6, 0.8], '', 0) }, popup: { click: true, hover: true, titleField: 'betweenness', fields: [num('betweenness', 'Betweenness, share of the highest', { decimals: 2, thousands: false }), num('degree', 'Roads meeting', { thousands: false })] }, ...meta('Junctions on the most shortest paths', `Betweenness centrality of the main-road junctions, scaled so the highest is 1; those under 0.05 are left out. A closure at a dark junction reroutes the most trips. Network centrality metrics. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-reach', name: `Roads within ${NET.limit} min of a hospital (service area)`, source: netSrc('reach'), style: { ...lineStyle('#1d5bc6', 1.6), vectorStyleMode: 'graduated', vectorStyleProperty: 'minutes', vectorStyleClassCount: 3, vectorStyleColorRamp: 'custom', vectorStyleClassificationScheme: 'manual', vectorStyleExpression: '', vectorStyleStops: [{ value: 0, color: '#002b82', label: 'Under 10 min' }, { value: 10, color: '#1d5bc6', label: '10 to 20 min' }, { value: 20, color: '#6f94dc', label: '20 to 30 min' }] }, popup: { click: true, hover: true, titleField: 'minutes', fields: [num('minutes', 'Minutes from the nearest hospital', { decimals: 1 })] }, ...meta('Roads within 30 minutes of a hospital', `Network service area from the ${NET.hospitals} hospitals, no closures. ${NET_SERVICE} ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-reach-flood', name: `Roads within ${NET.limit} min of a hospital, flood roads closed`, source: netSrc('reach-flood'), style: { ...lineStyle('#ce1126', 1.6), vectorStyleMode: 'graduated', vectorStyleProperty: 'minutes', vectorStyleClassCount: 3, vectorStyleColorRamp: 'custom', vectorStyleClassificationScheme: 'manual', vectorStyleExpression: '', vectorStyleStops: [{ value: 0, color: '#850a18', label: 'Under 10 min' }, { value: 10, color: '#ce1126', label: '10 to 20 min' }, { value: 20, color: '#e5677a', label: '20 to 30 min' }] }, popup: { click: true, hover: true, titleField: 'minutes', fields: [num('minutes', 'Minutes from the nearest hospital', { decimals: 1 })] }, ...meta('Roads within 30 minutes of a hospital, flood roads closed', `As the layer above with blocked_field = flood: the ${fmtN(NET.roads.floodKm)} km of road in a 100-year river or coastal flood zone closed. Switch between the two to see what a flood takes away. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-routes', name: 'Fastest route from each town hall to a hospital (closest facility)', source: netSrc('routes'), style: { ...lineStyle('#15171b', 2.2), ...stops('minutes', 'Gold', [0, 15, 30, 60, 90], ' min', 0) }, popup: { click: true, hover: true, titleField: 'town', fields: [{ field: 'hospital', label: 'Nearest hospital' }, num('minutes', 'Minutes', { thousands: false })].map((f, i) => ({ ...f, hover: i < 2 })) }, ...meta('Fastest route from each town hall to a hospital', `Closest facility on the road network, no closures; the longest takes ${NET.routeMinutes} minutes. Town halls with no route are on Ticao or a road the map leaves unconnected. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-access', name: 'Hospitals within an hour of each town hall (accessibility)', source: netSrc('access'), style: { ...point('#1d5bc6', 5), ...stops('hospitals_60', 'FlagBlue', [0, 1, 2, 4, 6], '', 0) }, popup: { click: true, hover: true, titleField: 'name', fields: [num('hospitals_60', 'Hospitals within 60 min', { thousands: false })] }, ...meta('Hospitals within an hour of each town hall', `Network accessibility metrics: how many of the ${NET.hospitals} hospitals each town hall reaches in 60 minutes by road. ${NET.towns60.none} reach none. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_OSM) }),
  net({ id: 'net-alloc', name: `Who the new hospitals would serve (${NET.maxNew} new)`, opacity: 0.8, source: netSrc('alloc'), style: { ...lineStyle('#b8860b', 1.2), ...stops('minutes', 'Gold', [0, 15, 30, 60, 90], ' min', 0) }, popup: { click: true, hover: true, titleField: 'site', fields: [num('people', 'People in the cell'), num('minutes', 'Minutes to the new hospital', { thousands: false })] }, ...meta('Who the new hospitals would serve', `The routes from each cell to the new hospital it is allocated to, in the solution with ${NET.maxNew} new hospitals. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_POP) }),

  // What the controls drive
  derived({
    id: 'net-cells-pick', groupId: 'g-network', name: 'Masbate: people beyond the travel time, with closures (controls)',
    style: { ...cellStyle('#1d5bc6'), ...netMinutes('minutes') },
    popup: { click: true, hover: true, titleField: 'h3', fields: [num('people', 'People'), num('minutes', 'Minutes to a hospital with the chosen closures (9999: no route)', { thousands: false }), num('min_open', 'With no closures', { thousands: false })].map((f, i) => ({ ...f, hover: i < 2 })) },
    derivation: sql(`SELECT * FROM (SELECT *, CASE {{closure}} WHEN 'flood' THEN min_flood WHEN 'landslide' THEN min_slide ELSE min_open END AS minutes FROM masbate_cells) WHERE minutes > {{minutes}}`, ['net-cells'], ['closure', 'minutes']),
    ...meta('Masbate: people beyond the travel time, with closures', `Populated cells farther from a hospital than the More than control, with the roads the closure control names closed. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_POP),
  }),
  derived({
    id: 'net-sites-pick', groupId: 'g-network', name: 'Masbate: new hospitals, location-allocation (controls)',
    style: { ...point('#15171b', 6), strokeColor: '#ffffff', strokeWidth: 1.5, labels: { ...labels('first_k'), size: 12, offsetY: -1.4, anchor: 'bottom' } },
    popup: { click: true, hover: true, titleField: 'name', fields: [num('served', 'People it would serve'), num('within_30', `People in Masbate within ${NET.limit} min, with these sites`), num('within_30_pct', 'Share of the province', { decimals: 1, suffix: '%' }), num('mean_min', 'Average trip, min', { decimals: 1 }), num('first_k', 'Picked from this many new hospitals on', { thousands: false })].map((f, i) => ({ ...f, hover: i < 2 })) },
    derivation: sql('SELECT * FROM masbate_hospital_sites WHERE k = {{net_sites}}', ['net-sites'], ['net_sites']),
    ...meta('Masbate: new hospitals', `Town halls where new hospitals would cut total travel time the most, weighted by people, with the existing hospitals kept (location-allocation, greedy solver), as many as the control says. The number is the smallest solution a site first appears in: solutions are solved afresh for each number, so a site can come and go. ${NET_ABSTRACT}`, 'ODbL-1.0', ATTR_POP),
  }),
]

// The curve: one feature per solution
const NET_SITES = json('public/geolibre/net-sites.geojson').features
writeFileSync(
  'public/geolibre/net-curve.geojson',
  JSON.stringify({ type: 'FeatureCollection', features: NET.curve.map((c) => ({ type: 'Feature', properties: { k: c.k, within_30: c.within, within_30_pct: pct1(c.within), mean_min: c.mean }, geometry: NET_SITES.find((f) => f.properties.k === c.k && f.properties.first_k === c.k)?.geometry ?? NET_SITES[0].geometry })) }),
)
// Saved outputs at the default control values, as for the planning layers
const NDEF = Object.fromEntries(appParameters.map((p) => [p.id, p.defaultValue]))
const NET_CELLS = json('public/geolibre/net-cells.geojson').features
const pickMin = (p) => ({ flood: p.min_flood, landslide: p.min_slide }[NDEF.closure] ?? p.min_open)
const NET_DEFAULT = {
  'net-cells-pick': { file: 'net-default-cells', features: NET_CELLS.filter((f) => pickMin(f.properties) > NDEF.minutes).map((f) => ({ ...f, properties: { ...f.properties, minutes: pickMin(f.properties) } })) },
  'net-sites-pick': { file: 'net-default-sites', features: NET_SITES.filter((f) => f.properties.k === NDEF.net_sites) },
}
for (const [id, { file, features }] of Object.entries(NET_DEFAULT)) {
  writeFileSync(`public/geolibre/${file}.geojson`, JSON.stringify({ type: 'FeatureCollection', features }))
  networkLayers.find((l) => l.id === id).source = { type: 'geojson', data: `${SITE}geolibre/${file}.geojson` }
}

// The Whitebox runs as Model Builder graphs: input layers -> Whitebox tool -> output layer
const ROUTE = { edge_cost_field: 'cost', max_snap_distance: NET.snapDegrees }
function wbModel(id, name, toolId, inputs, parameters, outName, extra = null) {
  const nodes = Object.entries(inputs).map(([port, layerId], i) => ({ id: `in-${port}`, kind: 'input', x: 40, y: 40 + i * 120, layerId }))
  const edges = Object.keys(inputs).map((port) => ({ id: `e-${port}`, from: `in-${port}`, fromPort: 'out', to: 'tool', toPort: port }))
  nodes.push({ id: 'tool', kind: 'tool', x: 320, y: 100, provider: 'whitebox', toolId, parameters })
  if (extra) {
    nodes.push(...extra.nodes)
    edges.push(...extra.edges)
  }
  nodes.push({ id: 'out', kind: 'output', x: 600, y: 100, name: outName })
  edges.push({ id: 'e-out', from: 'tool', fromPort: 'output', to: 'out', toPort: 'in' })
  return { id, name, steps: [], graph: { nodes, edges } }
}
const netModels = [
  wbModel('m-net-closest', 'Masbate (Whitebox): fastest route from each town hall to a hospital', 'closest_facility_network', { input: 'net-roads', incidents: 'net-towns', facilities: 'net-hospitals' }, { ...ROUTE, blocked_field: 'none' }, 'Routes to the nearest hospital'),
  wbModel('m-net-closest-flood', 'Masbate (Whitebox): fastest route to a hospital, flood roads closed', 'closest_facility_network', { input: 'net-roads', incidents: 'net-towns', facilities: 'net-hospitals' }, { ...ROUTE, blocked_field: 'flood' }, 'Routes to the nearest hospital, flood roads closed'),
  wbModel('m-net-la', 'Masbate (Whitebox): 3 new hospitals by location-allocation', 'location_allocation_network', { input: 'net-roads', demand_points: 'net-demand', facilities: 'net-candidates' }, { ...ROUTE, facility_count: NET.hospitals + 3, demand_weight_field: 'people', required_facility_field: 'existing', solver_mode: 'greedy' }, 'Allocation to existing and 3 new hospitals'),
  wbModel('m-net-central', 'Masbate (Whitebox): betweenness of main-road junctions', 'network_centrality_metrics', { input: 'net-main' }, { edge_cost_field: 'cost' }, 'Junction centrality'),
  wbModel('m-net-components', 'Masbate (Whitebox): connected pieces of the road network', 'network_connected_components', { input: 'net-roads' }, {}, 'Road network components'),
  wbModel('m-net-audit', 'Masbate (Whitebox): topology audit, dead ends and disconnected nodes', 'network_topology_audit', { input: 'net-roads' }, {}, 'Road network audit'),
  wbModel('m-net-access', 'Masbate (Whitebox): hospitals within an hour of each town hall', 'network_accessibility_metrics', { input: 'net-roads', origins: 'net-towns', destinations: 'net-hospitals' }, { ...ROUTE, impedance_cutoff: 60 }, 'Hospitals within 60 min'),
  wbModel('m-net-od', 'Masbate (Whitebox): routes from every town hall to every hospital', 'network_routes_from_od', { input: 'net-roads', origins: 'net-towns', destinations: 'net-hospitals' }, { ...ROUTE }, 'Town hall to hospital routes'),
]

const netWidgets = [
  { id: 'w-net-beyond', layerId: 'net-cells-pick', type: 'indicator', field: 'people', indicatorAggregation: 'sum', suffix: ' people', title: 'Masbate: people beyond the chosen time, with the chosen closures', color: '#ce1126' },
  { id: 'w-net-hist', layerId: 'net-cells-pick', type: 'histogram', field: 'minutes', bins: 16, title: 'Masbate: cells beyond the chosen time, by minutes (9999: no route)', color: '#ce1126' },
  { id: 'w-net-sites', layerId: 'net-sites-pick', type: 'list', listFields: ['name', 'served', 'first_k'], sortBy: 'served', sortDir: 'desc', limit: NET.maxNew, title: 'Masbate: new hospitals by location-allocation, people each would serve', color: '#15171b' },
  { id: 'w-net-curve', layerId: 'net-curve', type: 'line', field: 'within_30_pct', title: `Masbate: share within ${NET.limit} min of a hospital as new hospitals are added (1 to ${NET.maxNew}), %`, color: '#15171b' },
  { id: 'w-net-routes', layerId: 'net-routes', type: 'histogram', field: 'minutes', bins: 12, title: 'Masbate: minutes from each town hall to the nearest hospital', color: '#b8860b' },
  { id: 'w-net-access', layerId: 'net-access', type: 'bar', category: 'name', aggregation: 'sum', valueField: 'hospitals_60', title: 'Masbate: hospitals within an hour of each town hall', color: '#1d5bc6' },
]

// ---- Network lab for every province (scripts/build-network-provinces.mjs): an index layer here, with a
// link to each province's own project (written at the end of this script)
const PROV = json('src/data/network-provinces.json')
const provUrl = (slug) => `https://web.geolibre.app/?url=${encodeURIComponent(`${SITE}network/${slug}.geolibre.json`)}`
const PROV_SUM = Object.fromEntries(PROV.provinces.map((s) => [s.slug, s]))
const pctOf = (a, s) => r1((a / s.people) * 100)
const provIndex = {
  type: 'FeatureCollection',
  features: json('public/network/areas.geojson').features.flatMap((f) => {
    const s = PROV_SUM[f.properties.slug]
    if (!s || s.skipped) return []
    return [{
      type: 'Feature',
      properties: {
        name: s.name, region: s.region, people: s.people, hospitals: s.hospitalsInside, roads_km: Math.round(s.roads.km),
        within_pct: pctOf(s.within.open, s), beyond_pct: r1(100 - pctOf(s.within.open, s)), flood_pct: pctOf(s.within.flood, s), slide_pct: pctOf(s.within.slide, s),
        flood_drop: s.within.open - s.within.flood, slide_drop: s.within.open - s.within.slide, no_route: s.noRouteBy.open,
        new3_gain: (s.curve[Math.min(2, s.curve.length - 1)]?.within ?? s.within.open) - s.within.open, cut_off_km: s.topology.cutOffKm,
        project: provUrl(s.slug),
      },
      geometry: f.geometry,
    }]
  }),
}
writeFileSync('public/geolibre/net-provinces.geojson', JSON.stringify(provIndex))
// For the dashboard's province picker
writeFileSync('src/data/network-province-index.json', JSON.stringify(PROV.provinces.filter((p) => !p.skipped).map((p) => ({ name: p.name, slug: p.slug, region: p.region }))) + '\n')
const PROV_ABSTRACT = `The Masbate network lab run on every province with the same Whitebox network tools (scripts/build-network-provinces.mjs, geolibre-wasm ${PROV.wasm}): roads but residential streets and tracks shown, cut into pieces of at most ${PROV.pieceKm} km at typical speeds by class; hospitals and roads within 10 km of the province count. Travel times and new sites route on every road class, residential streets included, and add the walk at ${PROV.walk} km/h from each cell to the road node it joins (up to ${PROV.snapMetres / 1000} km) and from a hospital's node to the hospital, as the national travel times do; no ferries. The saved models run on the roads shown and give Whitebox's road times without the walks, so they differ from the layers. Each province opens as its own GeoLibre project, with the layers, models, controls and charts of the Masbate lab: the link is in the popup.`
networkLayers.unshift(
  net({
    id: 'net-provinces', name: 'Network lab: every province (open each one from its popup)', visible: false, opacity: 0.85, source: { type: 'geojson', data: `${SITE}geolibre/net-provinces.geojson` },
    style: { ...base, fillColor: '#ce1126', fillOpacity: 0.8, strokeColor: '#ffffff', strokeWidth: 0.6, circleRadius: 3, labels: labels(''), ...stops('beyond_pct', 'FlagRed', [0, 10, 20, 35, 50], '%') },
    popup: {
      click: true, hover: true, titleField: 'name',
      fields: [
        num('beyond_pct', `People more than ${PROV.limit} min by road from a hospital`, { decimals: 1, suffix: '%' }),
        num('flood_drop', `Lose ${PROV.limit}-min access when flood roads close`),
        num('slide_drop', 'When landslide roads close'),
        num('new3_gain', `Brought within ${PROV.limit} min by 3 new hospitals`),
        num('people', 'People'),
        num('hospitals', 'Hospitals in the province', { thousands: false }),
        num('cut_off_km', 'Km of road not joined to the main network', { decimals: 1 }),
        { field: 'project', label: 'Province network lab', kind: 'link', format: { linkLabel: 'Open in GeoLibre' } },
      ].map((f, i) => ({ ...f, hover: i < 2 })),
    },
    ...meta('Network lab: every province', `${provIndex.features.length} provinces, shaded by the share of people more than ${PROV.limit} minutes by road from a hospital. ${PROV_ABSTRACT}`, 'ODbL-1.0', ATTR_POP, { lineage: 'PSA 2023 boundaries via philippines-json-maps (MIT), simplified; Metro Manila is the four NCR districts, Basilan includes the City of Isabela and Cotabato the BARMM Special Geographic Area.' }),
  }),
)
netWidgets.push(
  { id: 'w-prov-flood', layerId: 'net-provinces', type: 'list', listFields: ['name', 'flood_drop', 'flood_pct'], sortBy: 'flood_drop', sortDir: 'desc', limit: 15, title: `Provinces: people who lose ${PROV.limit}-min access to a hospital when flood roads close`, color: '#ce1126' },
  { id: 'w-prov-beyond', layerId: 'net-provinces', type: 'list', listFields: ['name', 'beyond_pct', 'new3_gain'], sortBy: 'beyond_pct', sortDir: 'desc', limit: 15, title: `Provinces: share more than ${PROV.limit} min from a hospital by road, and people 3 new hospitals would bring within`, color: '#1d5bc6' },
)

// GeoLibre draws later layers on top: regions at the bottom, then hazards, gaps and infrastructure
const layers = [tableLayer, ...regionLayers, ...hazardLayers, ...accessLayers, ...infraLayers, ...planningLayers, ...networkLayers]

const ISLANDS = { Luzon: [121.3, 15.6, 6.2], Visayas: [123.4, 10.8, 7], Mindanao: [125, 7.6, 6.8] }
const bbox = (geom) => {
  let [a, b, c, d] = [180, 90, -180, -90]
  const walk = (x) => (typeof x[0] === 'number' ? ((a = Math.min(a, x[0])), (b = Math.min(b, x[1])), (c = Math.max(c, x[0])), (d = Math.max(d, x[1]))) : x.forEach(walk))
  walk(geom.coordinates)
  return [a, b, c, d]
}
const bookmarks = [
  ...Object.entries(ISLANDS).map(([name, [lng, lat, zoom]]) => ({ id: `bm-${name.toLowerCase()}`, name, lng, lat, zoom, pitch: 0, bearing: 0, createdAt: 0, groupId: 'bg-islands' })),
  ...regionsFc.features.map((f) => {
    const [a, b, c, d] = bbox(f.geometry)
    // Fit the region in a map of about 900 x 560 pixels (512-pixel tiles)
    const merY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
    const zx = Math.log2((900 / 512) * (360 / (c - a)))
    const zy = Math.log2((560 / 512) * ((2 * Math.PI) / (merY(d) - merY(b))))
    const zoom = Math.round(Math.max(5, Math.min(11, Math.min(zx, zy) - 0.15)) * 10) / 10
    return { id: `bm-${f.properties.code}`, name: `${f.properties.code} · ${f.properties.name}`, lng: Math.round(((a + c) / 2) * 100) / 100, lat: Math.round(((b + d) / 2) * 100) / 100, zoom, pitch: 0, bearing: 0, createdAt: 0, groupId: 'bg-regions' }
  }),
]

// Bar colours follow the dashboard's flag palette: blue for access, gold for power, red for hazard exposure
const planWidgets = [
  { id: 'w-far-people', layerId: 'pl-far', type: 'indicator', field: 'people', indicatorAggregation: 'sum', suffix: ' people', title: 'People beyond the chosen travel time (App Controls)', color: '#1d5bc6' },
  { id: 'w-far-region', layerId: 'pl-far', type: 'bar', category: 'region', aggregation: 'sum', valueField: 'people', title: 'People beyond the chosen travel time, by region', color: '#1d5bc6' },
  { id: 'w-far-hist', layerId: 'pl-far', type: 'histogram', field: 'minutes', bins: 20, title: 'Cells beyond the chosen travel time, by minutes', color: '#1d5bc6' },
  { id: 'w-sites-people', layerId: 'pl-sites-top', type: 'indicator', field: 'new_people', indicatorAggregation: 'sum', suffix: ' people', title: `People the chosen new hospitals bring within ${PLAN.limit} min`, color: '#15171b' },
  { id: 'w-sites-list', layerId: 'pl-sites-top', type: 'list', listFields: ['rank', 'site', 'region', 'new_people'], sortBy: 'rank', sortDir: 'asc', limit: PLAN.sites.picked, title: 'New hospitals, in the order picked', color: '#15171b' },
  { id: 'w-sites-curve', layerId: 'pl-sites', type: 'line', field: 'cumulative_pct', title: `Coverage curve: share of people beyond ${PLAN.limit} min reached as hospitals are added, %`, color: '#15171b' },
  { id: 'w-sites-region', layerId: 'pl-sites-top', type: 'bar', category: 'region', aggregation: 'sum', valueField: 'new_people', title: 'People reached by the chosen new hospitals, by region', color: '#15171b' },
  { id: 'w-exp-count', layerId: 'pl-exposed-pick', type: 'indicator', field: 'count', indicatorAggregation: 'count', suffix: ' facilities', title: 'Facilities exposed (App Controls)', color: '#ce1126' },
  { id: 'w-exp-hazard', layerId: 'pl-exposed-pick', type: 'pie', category: 'hazards', aggregation: 'count', title: 'Exposed facilities by hazard', color: '#ce1126' },
  { id: 'w-exp-region', layerId: 'pl-exposed-pick', type: 'bar', category: 'region', aggregation: 'count', title: 'Exposed facilities by region', color: '#ce1126' },
  { id: 'w-double', layerId: 'pl-double', type: 'indicator', field: 'people', indicatorAggregation: 'sum', suffix: ' people', title: `Far from a hospital (over ${PLAN.limit} min) and in a flood or landslide zone`, color: '#ce1126' },
  { id: 'w-catch-box', layerId: 'pl-catch', type: 'box', field: 'people', title: 'People per hospital catchment', color: '#1d5bc6' },
  { id: 'w-year', layerId: 'pl-years-pick', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'ridi', title: 'RIDI in the chosen year (illustrative)', color: '#1d5bc6' },
  { id: 'w-scatter', layerId: 'map-hosp-30', type: 'scatter', xField: 'hosp_30min_pct', yField: 'ridi_2025', title: 'RIDI 2025 (y) against people more than 30 min from a hospital, % (x)', color: '#1d5bc6' },
  { id: 'w-island', layerId: 'map-hosp-30', type: 'selector', category: 'island', multiple: true, title: 'Island group', color: '#1d5bc6' },
  { id: 'w-acc-low', layerId: 'pl-sector-low', type: 'indicator', field: 'people', indicatorAggregation: 'sum', suffix: ' people', title: 'People below the chosen access score for the chosen sector', color: '#ce1126' },
  { id: 'w-acc-low-region', layerId: 'pl-sector-low', type: 'bar', category: 'region', aggregation: 'sum', valueField: 'people', title: 'People below the chosen access score, by region', color: '#ce1126' },
  { id: 'w-acc-overall', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'acc_overall', title: 'Access by sector, all seven, score of 100', color: '#1d5bc6' },
  ...SA_SECTORS.map((s) => ({ id: `w-acc-${s.toLowerCase()}`, layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: `acc_${s.toLowerCase()}`, title: `Access: ${SA_NAME[s]}, score of 100`, color: '#1d5bc6' })),
]
const widgets = [
  ...planWidgets,
  ...netWidgets,
  { id: 'w-hosp', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'hosp_gap_pct', title: 'People beyond 10 km of a hospital, %', color: '#1d5bc6' },
  { id: 'w-school', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'school_gap_pct', title: 'People beyond 3 km of a school, %', color: '#1d5bc6' },
  { id: 'w-hosp30', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'hosp_30min_pct', title: 'People more than 30 min from a hospital by road, %', color: '#1d5bc6' },
  { id: 'w-rai', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'rai_pct', title: 'Rural Access Index, %', color: '#1d5bc6' },
  { id: 'w-bridges', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'bridge_hours_1000', title: 'Bridge closures: person-hours per 1,000 people', color: '#ce1126' },
  { id: 'w-mw', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'mw_100k', title: 'Installed MW per 100,000 people', color: '#b8860b' },
  { id: 'w-river', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'river_pct', title: 'People in a 100-year river flood zone, %', color: '#ce1126' },
  { id: 'w-slide', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'landslide_pct', title: 'People on high landslide susceptibility, %', color: '#ce1126' },
  { id: 'w-wind', layerId: 'map-hosp-30', type: 'bar', category: 'code', aggregation: 'sum', valueField: 'wind_100yr_kmh', title: '100-year typhoon wind where people live, km/h', color: '#ce1126' },
]

// A guided tour: each chapter flies the map and fades its layers in
const STORY_LAYERS = ['map-hosp-30', 'tt-hosp', 'bridges-critical', 'pl-double', 'pl-catch', 'pl-load', 'pl-sites-top', 'pl-reach', 'pl-exposed-pick', 'hospitals', 'net-reach', 'net-reach-flood', 'net-hospitals', 'net-sites-pick']
const show = (...ids) => STORY_LAYERS.map((layerId) => ({ layerId, opacity: ids.includes(layerId) ? 1 : 0, duration: 800 }))
const worst = regionsFc.features.find((f) => f.properties.code === hospOrder[0])
const worstBm = bookmarks.find((b) => b.id === `bm-${worst.properties.code}`)
const topBridge = [...bridgeFeatures].sort((a, b) => b.properties.person_hours - a.properties.person_hours)[0]
const sitesFc = SITES_FC
const site1 = sitesFc.features[0]
const at = (center, zoom, extra = {}) => ({ center, zoom, pitch: 0, bearing: 0, ...extra })
const P = (...t) => t.map((x) => `<p>${x}</p>`).join('')
const NATIONAL = at([122, 11.8], 5.1)
const storymap = {
  title: 'Far from care, in harm’s way', subtitle: 'Hospital access, hazards and where to build next, Philippines', byline: 'RIDI dashboard companion', footer: 'Road and ferry travel at typical speeds over OpenStreetMap; population Kontur 2023; hazards from open global models. Not official statistics.', theme: 'light', showMarkers: false, markerColor: '#0038a8', inset: true, insetPosition: 'bottom-right',
  chapters: [
    {
      id: 'ch-national', title: `${fmtN(PLAN.peopleFar)} people live more than ${PLAN.limit} minutes from a hospital`, alignment: 'left',
      description: P(`That is the trip by road and ferry, at typical speeds, to the nearest of ${fmtN(PLAN.hospitals)} hospitals mapped in OpenStreetMap. Darker regions have a larger share of their people that far out.`, `${fmtN(PLAN.noRoute)} people have no mapped road or ferry route to a hospital at all.`),
      location: NATIONAL, mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('map-hosp-30', 'hospitals'),
    },
    {
      id: 'ch-worst', title: `${worst.properties.name}: ${worst.properties.hosp_30min_pct}% beyond ${PLAN.limit} minutes`, alignment: 'left',
      description: P(`The region with the largest share. Each cell is about 5 km² of homes; the darker it is, the longer the trip. Black cells have no road or ferry route on the map.`),
      location: at([worstBm.lng, worstBm.lat], worstBm.zoom), mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('tt-hosp', 'hospitals'),
    },
    {
      id: 'ch-bridges', title: 'One bridge can cut a hospital trip', alignment: 'right',
      description: P(`Bridges on someone’s fastest route to a hospital, by the detour if each were closed. The one with the most at stake, ${topBridge.properties.name || 'unnamed'} (${topBridge.properties.region}), carries the hospital trips of ${fmtN(topBridge.properties.hosp_people)} people.`),
      location: at(topBridge.geometry.coordinates, 10), mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('bridges-critical', 'hospitals'),
    },
    {
      id: 'ch-double', title: `${fmtN(PLAN.doubleBurden.people)} people are far from care and in a hazard zone`, alignment: 'left',
      description: P(`They live more than ${PLAN.limit} minutes from a hospital and in a 100-year flood zone or on high landslide susceptibility. When a typhoon or earthquake strikes, the road out is the first thing at risk.`),
      location: NATIONAL, mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('pl-double'),
    },
    {
      id: 'ch-catch', title: 'Who each hospital serves', alignment: 'right',
      description: P(`Each cell goes to the hospital it reaches fastest. Big catchments mark hospitals carrying whole provinces; the points show the same load, darker for more people.`),
      location: at([123.6, 10.6], 7), mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('pl-catch', 'pl-load'),
    },
    {
      id: 'ch-sites', title: `${PLAN.sites.picked} new hospitals would reach ${fmtN(PLAN.sites.people)} more people`, alignment: 'left',
      description: P(`Picked one at a time from ${PLAN.sites.candidates} town and city halls beyond ${PLAN.limit} minutes, each where it adds the most people. The first, ${site1.properties.site}, would bring ${fmtN(site1.properties.new_people)} people within ${PLAN.limit} minutes.`, 'Change how many to build, and the radius drawn around them, under App Controls in the Layers panel.'),
      location: at(site1.geometry.coordinates, 7.5), mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('pl-sites-top', 'pl-reach', 'hospitals'),
    },
    {
      id: 'ch-exposed', title: 'Facilities built in harm’s way', alignment: 'right',
      description: P(`${PLAN.facilities.Hospital.any} of ${fmtN(PLAN.facilities.Hospital.total)} mapped hospitals sit in a flood zone, on high landslide susceptibility or within ${HDEFS.faultKm} km of an active fault, and ${fmtN(PLAN.facilities.School.any)} schools. Pick a hazard and facility type under App Controls.`),
      location: at([121.03, 14.6], 9.5), mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('pl-exposed-pick'),
    },
    {
      id: 'ch-masbate', title: `Masbate: a flood puts ${fmtN(NET.within.open - NET.within.flood)} more people beyond ${NET.limit} minutes`, alignment: 'left',
      description: P(
        `On the roads alone, ${fmtN(NET.within.open)} of Masbate’s ${fmtN(NET.people)} people are within ${NET.limit} minutes of one of its ${NET.hospitals} hospitals (blue). Close the ${fmtN(NET.roads.floodKm)} km of road in flood zones and that falls to ${fmtN(NET.within.flood)} (red).`,
        `Three new hospitals at the town halls location-allocation picks (black) would bring ${fmtN(NET.curve[2].within)} within ${NET.limit} minutes. Worked out with GeoLibre’s Whitebox network tools; rerun them from Processing > Model builder.`,
      ),
      location: at([123.45, 12.15], 8.6), mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('net-reach', 'net-reach-flood', 'net-hospitals', 'net-sites-pick'),
    },
    {
      id: 'ch-end', title: 'Explore it yourself', alignment: 'center',
      description: P('Close the story to use the map: the App Controls in the Layers panel drive the planning layers, and the charts are under Processing > Dashboard in the Analyst workspace.', 'Dashboard: <a href="https://bcmagtalas.github.io/ridi-executive-dashboard/">bcmagtalas.github.io/ridi-executive-dashboard</a>'),
      location: NATIONAL, mapAnimation: 'flyTo', durationSeconds: 20, onChapterEnter: show('map-hosp-30', 'tt-hosp', 'pl-sites-top', 'hospitals'),
    },
  ].map((c) => ({ image: '', hidden: false, rotateAnimation: false, onChapterExit: [], ...c })),
}

// Plugins switched on with the project: basemaps and historical imagery. Swipe, elevation profile, Overture,
// grids and the rest stay in the Plugins menu: they draw on the map or add layers as soon as they start.
const plugins = {
  manifestUrls: [],
  activePluginIds: ['maplibre-layer-control', 'maplibre-gl-basemap-control', 'maplibre-gl-esri-wayback'],
  mapControlPositions: { 'maplibre-layer-control': 'top-right', 'maplibre-gl-basemap-control': 'top-right' },
  settings: {},
}

// Saved Model Builder pipelines, ready to run under Processing > Model builder
const models = [
  {
    id: 'm-hosp-flood', name: 'Hospitals in a river flood zone, with a 2 km working area',
    steps: [
      { id: 's1', toolId: 'select-by-location', parameters: { layer: 'hospitals', overlay: 'hz-river', predicate: 'intersects' } },
      { id: 's2', toolId: 'buffer', parameters: { distance: 2, units: 'kilometers', side: 'outside', dissolve: false }, inputParam: 'layer' },
    ],
  },
  {
    id: 'm-schools-near-sites', name: 'Schools within 10 km of the chosen new hospitals',
    steps: [
      { id: 's1', toolId: 'buffer', parameters: { layer: 'pl-sites-top', distance: 10, units: 'kilometers', side: 'outside', dissolve: true } },
      { id: 's2', toolId: 'select-by-location', parameters: { layer: 'schools', predicate: 'within' }, inputParam: 'overlay' },
    ],
  },
  {
    id: 'm-exposed-by-region', name: 'Count exposed facilities in each region',
    steps: [{ id: 's1', toolId: 'summarize-within', parameters: { layer: 'map-hosp-30', overlay: 'pl-exposed', field: 'count', min_overlap_pct: 0 } }],
  },
  ...netModels,
]

// The ten best new sites as bookmarks
bookmarks.push({ id: 'bm-masbate', name: 'Masbate network lab', lng: 123.45, lat: 12.15, zoom: 8.6, pitch: 0, bearing: 0, createdAt: 0, groupId: 'bg-network' })
bookmarks.push(...sitesFc.features.slice(0, 10).map((f) => ({ id: `bm-site-${f.properties.rank}`, name: `${f.properties.rank}. ${f.properties.site} (${f.properties.region})`, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], zoom: 9.5, pitch: 0, bearing: 0, createdAt: 0, groupId: 'bg-sites' })))

const project = {
  version: '0.2.0',
  name: 'RIDI: regional infrastructure, access and hazards, Philippines',
  // West of centre, so the islands clear the layer panel and the printed table
  mapView: { center: [119.6, 11.9], zoom: 4.75, bearing: 0, pitch: 0 },
  basemapStyleUrl: 'https://tiles.openfreemap.org/styles/positron',
  basemapVisible: true,
  basemapOpacity: 1,
  layerGroups: [
    { id: 'g-network', name: 'Network lab (Whitebox network tools): every province, Masbate in full', collapsed: true, visible: true, opacity: 1 },
    { id: 'g-planning', name: 'Planning: App Controls drive these', collapsed: false, visible: true, opacity: 1 },
    { id: 'g-infra', name: 'Infrastructure (OpenStreetMap)', collapsed: true, visible: true, opacity: 1 },
    { id: 'g-access', name: 'Access, travel time and bridges', collapsed: true, visible: true, opacity: 1 },
    { id: 'g-hazards', name: 'Natural hazards', collapsed: true, visible: true, opacity: 1 },
    { id: 'g-regions', name: 'Regional analysis (one at a time)', collapsed: false, visible: true, opacity: 1 },
  ],
  layers,
  selectedLayerId: 'map-hosp-30',
  bookmarkGroups: [
    { id: 'bg-islands', name: 'Island groups', collapsed: false },
    { id: 'bg-regions', name: 'Regions', collapsed: true },
    { id: 'bg-sites', name: 'Top new hospital sites', collapsed: true },
    { id: 'bg-network', name: 'Network lab', collapsed: true },
  ],
  bookmarks,
  widgets,
  dashboardColumns: 2,
  appParameters,
  plugins,
  models,
  // Opens as one large map with its legend: regions by hospital travel time, the cells and hospitals.
  // The bar charts (widgets) are under Processing > Dashboard, in GeoLibre's Analyst workspace; a project cannot open that panel.
  mapLayout: { rows: 1, cols: 1, syncView: true },
  // The legend opens with the project; the chart panel cannot (GeoLibre keeps it closed on load)
  legend: { title: 'Legend', groupByLayer: true, panelVisible: true, overrides: { 'map-hosp-30': { label: 'People more than 30 min from a hospital' }, 'tt-hosp': { label: 'Travel time to a hospital' } } },
  // One page per region, worst hospital travel time first: the region masked in its surroundings,
  // its cells more than 30 minutes from a hospital and the hospitals, and a one-row table of its figures. Turn Atlas off for a national page.
  printLayout: {
    title: '{atlas.name}: access to hospitals',
    subtitle: `{atlas.attr:Hospital >30 min} of people live more than 30 minutes by road and ferry from a mapped hospital. Population 2023; OpenStreetMap ${INFRA.extract}`,
    paperSize: 'a4',
    orientation: 'landscape',
    showLegend: true,
    showScaleBar: true,
    showNorthArrow: true,
    showDate: true,
    showAttribution: true,
    showFooter: true,
    footerText: 'Page {atlas.pagenumber} of {atlas.total}. Table: share of people more than 30 min by road and ferry from a hospital, with no road or ferry route to one, more than 30 min from a town or city hall, and more than 10 km in a straight line from a hospital; rank 1 has the worst hospital travel time. Typical road speeds, no traffic or schedules: real trips take longer. OpenStreetMap is not an official inventory. Hazard layers are global models: check sites in HazardHunterPH.',
    showDataTable: true,
    tableLayerId: 'report-table',
    tableTitle: '',
    tableColumns: TABLE.map(([k]) => k),
    tableFilterToAtlasFeature: true,
    tableMaxRows: 18,
    tablePosition: 'bottom-left',
    tablePageFilter: 'all',
    atlasEnabled: true,
    atlasLayerId: 'report-table',
    atlasCoverage: 'features',
    atlasNameField: 'name',
    atlasExtentMode: 'margin',
    atlasMarginPct: 20,
    atlasMaskEnabled: true,
    atlasSortField: 'sort',
    atlasSortDescending: true,
    atlasFilenamePattern: 'RIDI-{atlas.pagenumber}-{atlas.name}',
  },
  interaction: { identify: 'all', controls: { search: false, scale: true, measure: { visible: true, collapsed: true }, minimap: { visible: true, collapsed: true } } },
  metadata: {
    description:
      'Companion to the RIDI dashboard (https://bcmagtalas.github.io/ridi-executive-dashboard/). Opens as one map of hospital travel time, with the new hospitals worth building as numbered black points. App Controls, at the top of the Layers panel, drive the Planning layers: travel time to any kind of facility beyond a chosen number of minutes, in one region or all; how many new hospitals to build and a radius around them; which facilities sit in which hazard zone; and the RIDI year. A story version, which opens as a presentation of the findings chapter by chapter: https://web.geolibre.app/?url=https://bcmagtalas.github.io/ridi-executive-dashboard/infra/ridi-story.geolibre.json. Charts that follow the controls: Analyst workspace, Processing > Dashboard. Saved models: Processing > Model builder. Regional analysis: one polygon per region with population, access, power and hazard figures, one layer each. Access, travel time and bridges: cells beyond the planning distances or 30 minutes by road and ferry, rural people off the all-season network, and the bridges whose closure costs hospital trips the most. Planning: hospital catchments and load, new hospital sites (greedy maximal coverage from town halls), facilities in hazard zones, and people both far from a hospital and in a hazard zone. Network lab: Masbate province worked through with the Whitebox network tools (closest facility, service area, location-allocation, centrality, connected components, topology audit, accessibility, OD routes), each saved as a model under Processing > Model builder; the Masbate controls switch road closures and the number of new hospitals. The same lab for every province: the Network lab: every province layer shades each by the share of people more than 30 minutes by road from a hospital, and its popup opens that province’s own project, with the same layers, models, controls and charts. Natural hazards: open global models. Infrastructure: OpenStreetMap. Print Layout opens as an atlas, one page per region; turn Atlas off for a national page.',
    sources: [
      'OpenStreetMap contributors (ODbL)',
      'Kontur Population 2023 (CC BY 4.0); OCHA subnational population 2022–2025 (CC BY-IGO)',
      'Department of Energy, Philippines: existing power plants and private sector-initiated projects',
      'Global Solar Atlas 2.0 and Global Wind Atlas 3.0 (World Bank/ESMAP, CC BY 4.0)',
      ...Object.values(HAZ.sources),
      'RIDI, EIDI and SIDI: illustrative panel of the dashboard prototype, not official statistics',
    ],
  },
}
writeFileSync('public/infra/ridi-infrastructure.geolibre.json', JSON.stringify(project, null, 1))
// The same project with the story map, which GeoLibre opens as a presentation
// Chapters fade layers by opacity, which does nothing to a hidden layer: the story's layers start
// switched on and transparent, except those the first chapter shows
const firstShown = new Set(storymap.chapters[0].onChapterEnter.filter((a) => a.opacity > 0).map((a) => a.layerId))
const storyLayers = layers.map((l) => (STORY_LAYERS.includes(l.id) ? { ...l, visible: true, opacity: firstShown.has(l.id) ? 1 : 0 } : l))
writeFileSync('public/infra/ridi-story.geolibre.json', JSON.stringify({ ...project, name: 'RIDI story: far from care, in harm’s way', layers: storyLayers, storymap }, null, 1))
// ---- One project per province: the Masbate lab's layers, models, controls and charts on that
// province's files. Layer names are short and the same in every project, so the SQL of the derived
// layers reads the same tables (cells, hospital_sites) everywhere.
const AREAS = Object.fromEntries(json('public/network/areas.geojson').features.map((f) => [f.properties.slug, f]))
let provProjects = 0
for (const s of PROV.provinces) {
  if (s.skipped) continue
  const dir = `public/network/${s.slug}`
  const src = (n) => ({ type: 'geojson', data: `${SITE}network/${s.slug}/${n}.geojson` })
  const L = (o) => ({ type: 'geojson', visible: false, opacity: 1, groupId: 'g-results', ...o })
  const abstract = `${s.name}: ${PROV_ABSTRACT.replace(/ Each province opens.*$/, '')} From scripts/build-network-provinces.mjs; the saved models give the same result in GeoLibre.`
  const pct = (a) => r1((a / s.people) * 100)
  const sitesDefault = Math.min(3, s.maxNew)
  const closure = [
    { value: 'none', label: 'No roads closed' },
    { value: 'flood', label: `Roads in flood zones closed (${fmtN(s.roads.floodKm)} km)` },
    { value: 'landslide', label: `Roads on high landslide susceptibility closed (${fmtN(s.roads.landslideKm)} km)` },
  ]
  const params = [
    { id: 'closure', type: 'select', label: 'Road closures', options: closure, defaultValue: 'flood', value: 'flood' },
    { id: 'minutes', type: 'number', label: 'More than', min: 15, max: 240, step: 15, unit: 'min', defaultValue: 30, value: 30 },
    ...(s.maxNew ? [{ id: 'net_sites', type: 'number', label: 'New hospitals (location-allocation)', min: 1, max: s.maxNew, step: 1, unit: 'sites', defaultValue: sitesDefault, value: sitesDefault }] : []),
  ]
  const sites = json(`${dir}/sites.geojson`).features
  const cellsAll = json(`${dir}/cells.geojson`).features
  writeFileSync(`${dir}/curve.geojson`, JSON.stringify({ type: 'FeatureCollection', features: s.curve.map((c) => ({ type: 'Feature', properties: { k: c.k, within_30: c.within, within_30_pct: pct(c.within), mean_min: c.mean }, geometry: (sites.find((f) => f.properties.k === c.k && f.properties.first_k === c.k) ?? sites[0]).geometry })) }))
  const pickMinP = (p) => p.min_flood
  writeFileSync(`${dir}/default-cells.geojson`, JSON.stringify({ type: 'FeatureCollection', features: cellsAll.filter((f) => pickMinP(f.properties) > 30).map((f) => ({ ...f, properties: { ...f.properties, minutes: pickMinP(f.properties) } })) }))
  writeFileSync(`${dir}/default-sites.geojson`, JSON.stringify({ type: 'FeatureCollection', features: sites.filter((f) => f.properties.k === sitesDefault) }))
  writeFileSync(`${dir}/outline.geojson`, JSON.stringify({ type: 'FeatureCollection', features: [AREAS[s.slug]] }))
  const roadPopup = [{ field: 'kind', label: 'Road class' }, num('km', 'Length, km', { decimals: 2 }), num('flood', 'In a flood zone (1 = yes)', { thousands: false }), num('landslide', 'High landslide susceptibility (1 = yes)', { thousands: false })]
  const cellPopup = [num('people', 'People'), num('min_open', 'Minutes to a hospital, no closures (9999: no route)', { thousands: false }), num('min_flood', 'With flood closures', { thousands: false }), num('min_slide', 'With landslide closures', { thousands: false }), num('lost_flood', `Loses ${PROV.limit}-min access in a flood (1 = yes)`, { thousands: false })]
  const pLayers = [
    L({ id: 'outline', groupId: 'g-inputs', visible: true, name: `${s.name} (outline)`, source: src('outline'), style: { ...base, fillColor: '#ffffff', fillOpacity: 0, strokeColor: '#15171b', strokeWidth: 1.4, strokeDash: [3, 2], circleRadius: 3, labels: labels('') }, popup: { click: false, hover: false, fields: [] }, ...meta(`${s.name}`, 'Province boundary, PSA 2023 (simplified), via philippines-json-maps (MIT).', 'MIT', 'PSA; philippines-json-maps') }),
    L({ id: 'net-roads', groupId: 'g-inputs', name: 'Roads', source: src('roads'), style: lineStyle('#9aa3ad', 1), popup: { click: true, hover: false, titleField: 'kind', fields: roadPopup }, ...meta('Roads', `${fmtN(s.roads.pieces)} pieces of road, ${fmtN(s.roads.km)} km, each with cost (minutes per metre at its class speed) and the closure fields none, flood and landslide used as blocked_field. ${abstract}`, 'ODbL-1.0', ATTR_OSM) }),
    L({ id: 'net-main', groupId: 'g-inputs', name: 'Main roads', source: src('main-roads'), style: lineStyle('#6b7280', 1.4), popup: { click: true, hover: false, titleField: 'kind', fields: roadPopup.slice(0, 2) }, ...meta('Main roads', `Motorway, trunk, primary and secondary roads, ${fmtN(s.roads.mainKm)} km: the input to the centrality model. ${abstract}`, 'ODbL-1.0', ATTR_OSM) }),
    L({ id: 'net-hospitals', groupId: 'g-inputs', visible: true, name: 'Hospitals', source: src('hospitals'), style: point('#b8860b', 5), popup: { click: true, hover: true, titleField: 'name', fields: [num('inside', 'In the province (1) or within 10 km of it (0)', { thousands: false })] }, ...meta('Hospitals', `${s.hospitals} hospitals mapped in OpenStreetMap, ${s.hospitalsInside} in the province and the rest within 10 km of it; existing = true marks them as required in location-allocation.`, 'ODbL-1.0', ATTR_OSM) }),
    L({ id: 'net-towns', groupId: 'g-inputs', name: 'Town halls', source: src('towns'), style: point('#4b5563', 3.5), popup: { click: true, hover: true, titleField: 'name', fields: [{ field: 'kind', label: 'Type' }] }, ...meta('Town halls', `${s.towns} municipal and city halls and the provincial capitol: the origins of the routes and the candidate sites for new hospitals.`, 'ODbL-1.0', ATTR_OSM) }),
    L({ id: 'net-demand', groupId: 'g-inputs', name: 'Population points', source: src('demand'), style: cellStyle('#1d5bc6'), popup: { click: true, hover: true, titleField: 'people', fields: [num('people', 'People')] }, ...meta('Population points', `The centre of each of ${fmtN(s.cells)} populated H3 cells, ${fmtN(s.people)} people: demand for location-allocation, weighted by people.`, 'CC-BY-4.0', ATTR_POP) }),
    L({ id: 'net-candidates', groupId: 'g-inputs', name: 'Hospital candidates', source: src('candidates'), style: point('#4b5563', 3), popup: { click: true, hover: true, titleField: 'name', fields: [{ field: 'existing', label: 'Existing hospital' }] }, ...meta('Hospital candidates', 'Existing hospitals (existing = true, always kept) and town halls (candidates): the facilities input of location-allocation.', 'ODbL-1.0', ATTR_OSM) }),
    L({ id: 'net-cells', groupId: 'g-inputs', name: 'Cells', source: src('cells'), style: { ...cellStyle('#1d5bc6'), ...netMinutes('min_open') }, popup: { click: true, hover: true, titleField: 'people', fields: cellPopup.map((f, i) => ({ ...f, hover: i < 2 })) }, ...meta('Cells', `Minutes from each populated cell to the nearest hospital by closest facility, three runs: no closures, flood closures and landslide closures. ${abstract}`, 'ODbL-1.0', ATTR_POP) }),
    L({ id: 'net-sites', groupId: 'g-inputs', name: 'Hospital sites', source: src('sites'), style: point('#15171b', 5), popup: { click: true, hover: true, titleField: 'name', fields: [num('k', 'New hospitals in this solution', { thousands: false }), num('served', 'People it would serve')] }, ...meta('Hospital sites', `Location-allocation solutions for 1 to ${s.maxNew} new hospitals; k is the number added. Read by the New hospitals control.`, 'ODbL-1.0', ATTR_POP) }),
    L({ id: 'net-curve', groupId: 'g-inputs', name: 'Coverage by new hospitals', source: src('curve'), style: point('#15171b', 3), ...meta('Coverage by new hospitals', `One point per solution, k = 1 to ${s.maxNew}, for the coverage chart.`, 'ODbL-1.0', ATTR_POP) }),
    L({ id: 'net-islands', name: 'Roads not joined to the main network (connected components)', source: src('islands'), style: lineStyle('#ce1126', 2), popup: { click: true, hover: true, titleField: 'kind', fields: [num('component', 'Component', { thousands: false }), num('component_km', 'Km in this component', { decimals: 1 })] }, ...meta('Roads not joined to the main network', `${fmtN(s.topology.cutOffKm)} km of road in ${s.topology.components - 1} pieces with no mapped link to the largest network (which holds ${s.topology.largestShare}% of road nodes): other islands, and stretches the map leaves unconnected, many of them mapping gaps worth fixing in OpenStreetMap. Network connected components and topology audit. ${abstract}`, 'ODbL-1.0', ATTR_OSM) }),
    L({ id: 'net-central', name: 'Junctions on the most shortest paths (betweenness)', source: src('central'), style: { ...point('#ce1126', 4), ...stops('betweenness', 'FlagRed', [0.05, 0.2, 0.4, 0.6, 0.8], '', 0) }, popup: { click: true, hover: true, titleField: 'betweenness', fields: [num('betweenness', 'Betweenness, share of the highest', { decimals: 2, thousands: false }), num('degree', 'Roads meeting', { thousands: false })] }, ...meta('Junctions on the most shortest paths', `Betweenness centrality of the main-road junctions, scaled so the highest is 1; those under 0.05 are left out. A closure at a dark junction reroutes the most trips. Network centrality metrics. ${abstract}`, 'ODbL-1.0', ATTR_OSM) }),
    L({ id: 'net-routes', name: 'Fastest route from each town hall to a hospital (closest facility)', source: src('routes'), style: { ...lineStyle('#15171b', 2.2), ...stops('minutes', 'Gold', [0, 15, 30, 60, 90], ' min', 0) }, popup: { click: true, hover: true, titleField: 'town', fields: [{ field: 'hospital', label: 'Nearest hospital' }, num('minutes', 'Minutes', { thousands: false })].map((f, i) => ({ ...f, hover: i < 2 })) }, ...meta('Fastest route from each town hall to a hospital', `Closest facility on the road network, no closures${s.routeMinutes != null ? `; the longest takes ${s.routeMinutes} minutes` : ''}. Town halls with no route are on another island or a road the map leaves unconnected. ${abstract}`, 'ODbL-1.0', ATTR_OSM) }),
    L({ id: 'net-access', name: 'Hospitals within an hour of each town hall (accessibility)', source: src('access'), style: { ...point('#1d5bc6', 5), ...stops('hospitals_60', 'FlagBlue', [0, 1, 2, 4, 6], '', 0) }, popup: { click: true, hover: true, titleField: 'name', fields: [num('hospitals_60', 'Hospitals within 60 min', { thousands: false })] }, ...meta('Hospitals within an hour of each town hall', `Network accessibility metrics: how many of the ${s.hospitals} hospitals each town hall reaches in 60 minutes by road. ${s.towns60.none} reach none. ${abstract}`, 'ODbL-1.0', ATTR_OSM) }),
    L({
      id: 'net-cells-pick', visible: true, name: 'People beyond the travel time, with closures (controls)', source: src('default-cells'),
      style: { ...cellStyle('#1d5bc6'), ...netMinutes('minutes') },
      popup: { click: true, hover: true, titleField: 'people', fields: [num('people', 'People'), num('minutes', 'Minutes to a hospital with the chosen closures (9999: no route)', { thousands: false }), num('min_open', 'With no closures', { thousands: false })].map((f, i) => ({ ...f, hover: i < 2 })) },
      derivation: sql(`SELECT * FROM (SELECT *, CASE {{closure}} WHEN 'flood' THEN min_flood WHEN 'landslide' THEN min_slide ELSE min_open END AS minutes FROM cells) WHERE minutes > {{minutes}}`, ['net-cells'], ['closure', 'minutes']),
      ...meta('People beyond the travel time, with closures', `Populated cells farther from a hospital than the More than control, with the roads the closure control names closed. ${abstract}`, 'ODbL-1.0', ATTR_POP),
    }),
    ...(s.maxNew
      ? [L({
          id: 'net-sites-pick', visible: true, name: 'New hospitals, location-allocation (controls)', source: src('default-sites'),
          style: { ...point('#15171b', 6), strokeColor: '#ffffff', strokeWidth: 1.5, labels: { ...labels('first_k'), size: 12, offsetY: -1.4, anchor: 'bottom' } },
          popup: { click: true, hover: true, titleField: 'name', fields: [num('served', 'People it would serve'), num('within_30', `People in ${s.name} within ${PROV.limit} min, with these sites`), num('within_30_pct', 'Share of the province', { decimals: 1, suffix: '%' }), num('mean_min', 'Average trip, min', { decimals: 1 }), num('first_k', 'Picked from this many new hospitals on', { thousands: false })].map((f, i) => ({ ...f, hover: i < 2 })) },
          derivation: sql('SELECT * FROM hospital_sites WHERE k = {{net_sites}}', ['net-sites'], ['net_sites']),
          ...meta('New hospitals', `Town halls where new hospitals would cut total travel time the most, weighted by people, with the existing hospitals kept (location-allocation, greedy solver), as many as the control says. The number is the smallest solution a site first appears in. ${abstract}`, 'ODbL-1.0', ATTR_POP),
        })]
      : []),
  ]
  const route = { edge_cost_field: 'cost', max_snap_distance: PROV.snapDegrees }
  const pModels = [
    wbModel('m-net-closest', 'Whitebox: fastest route from each town hall to a hospital', 'closest_facility_network', { input: 'net-roads', incidents: 'net-towns', facilities: 'net-hospitals' }, { ...route, blocked_field: 'none' }, 'Routes to the nearest hospital'),
    wbModel('m-net-closest-flood', 'Whitebox: fastest route to a hospital, flood roads closed', 'closest_facility_network', { input: 'net-roads', incidents: 'net-towns', facilities: 'net-hospitals' }, { ...route, blocked_field: 'flood' }, 'Routes to the nearest hospital, flood roads closed'),
    ...(s.maxNew ? [wbModel('m-net-la', `Whitebox: ${sitesDefault} new hospitals by location-allocation`, 'location_allocation_network', { input: 'net-roads', demand_points: 'net-demand', facilities: 'net-candidates' }, { ...route, facility_count: s.hospitals + sitesDefault, demand_weight_field: 'people', required_facility_field: 'existing', solver_mode: 'greedy' }, `Allocation to existing and ${sitesDefault} new hospitals`)] : []),
    wbModel('m-net-central', 'Whitebox: betweenness of main-road junctions', 'network_centrality_metrics', { input: 'net-main' }, { edge_cost_field: 'cost' }, 'Junction centrality'),
    wbModel('m-net-components', 'Whitebox: connected pieces of the road network', 'network_connected_components', { input: 'net-roads' }, {}, 'Road network components'),
    wbModel('m-net-audit', 'Whitebox: topology audit, dead ends and disconnected nodes', 'network_topology_audit', { input: 'net-roads' }, {}, 'Road network audit'),
    wbModel('m-net-access', 'Whitebox: hospitals within an hour of each town hall', 'network_accessibility_metrics', { input: 'net-roads', origins: 'net-towns', destinations: 'net-hospitals' }, { ...route, impedance_cutoff: 60 }, 'Hospitals within 60 min'),
    wbModel('m-net-od', 'Whitebox: routes from every town hall to every hospital', 'network_routes_from_od', { input: 'net-roads', origins: 'net-towns', destinations: 'net-hospitals' }, { ...route }, 'Town hall to hospital routes'),
  ]
  const pWidgets = [
    { id: 'w-net-beyond', layerId: 'net-cells-pick', type: 'indicator', field: 'people', indicatorAggregation: 'sum', suffix: ' people', title: 'People beyond the chosen time, with the chosen closures', color: '#ce1126' },
    { id: 'w-net-hist', layerId: 'net-cells-pick', type: 'histogram', field: 'minutes', bins: 16, title: 'Cells beyond the chosen time, by minutes (9999: no route)', color: '#ce1126' },
    ...(s.maxNew
      ? [
          { id: 'w-net-sites', layerId: 'net-sites-pick', type: 'list', listFields: ['name', 'served', 'first_k'], sortBy: 'served', sortDir: 'desc', limit: s.maxNew, title: 'New hospitals by location-allocation, people each would serve', color: '#15171b' },
          { id: 'w-net-curve', layerId: 'net-curve', type: 'line', field: 'within_30_pct', title: `Share within ${PROV.limit} min of a hospital as new hospitals are added (1 to ${s.maxNew}), %`, color: '#15171b' },
        ]
      : []),
    { id: 'w-net-routes', layerId: 'net-routes', type: 'histogram', field: 'minutes', bins: 12, title: 'Minutes from each town hall to the nearest hospital', color: '#b8860b' },
    { id: 'w-net-access', layerId: 'net-access', type: 'bar', category: 'name', aggregation: 'sum', valueField: 'hospitals_60', title: 'Hospitals within an hour of each town hall', color: '#1d5bc6' },
  ]
  const [bx0, by0, bx1, by1] = s.bbox
  const zoom = r1(Math.max(5.5, Math.min(11, Math.log2(360 / Math.max(bx1 - bx0, (by1 - by0) * 1.3)) + 0.4)))
  const center = [Math.round(((bx0 + bx1) / 2) * 1000) / 1000, Math.round(((by0 + by1) / 2) * 1000) / 1000]
  const drop = s.within.open - s.within.flood
  const lab = {
    version: '0.2.0',
    name: `${s.name}: road network lab (Whitebox network tools)`,
    mapView: { center, zoom, bearing: 0, pitch: 0 },
    basemapStyleUrl: 'https://tiles.openfreemap.org/styles/positron',
    basemapVisible: true,
    basemapOpacity: 1,
    layerGroups: [
      { id: 'g-results', name: 'Results: App Controls drive the top two', collapsed: false, visible: true, opacity: 1 },
      { id: 'g-inputs', name: 'The tools’ inputs', collapsed: true, visible: true, opacity: 1 },
    ],
    // Later layers draw on top: inputs below the results
    layers: [...pLayers.filter((l) => l.groupId === 'g-inputs'), ...pLayers.filter((l) => l.groupId !== 'g-inputs')],
    selectedLayerId: 'net-cells-pick',
    bookmarkGroups: [{ id: 'bg-prov', name: 'Province', collapsed: false }],
    bookmarks: [{ id: 'bm-prov', name: s.name, lng: center[0], lat: center[1], zoom, pitch: 0, bearing: 0, createdAt: 0, groupId: 'bg-prov' }],
    widgets: pWidgets,
    dashboardColumns: 2,
    appParameters: params,
    plugins,
    models: pModels,
    mapLayout: { rows: 1, cols: 1, syncView: true },
    legend: { title: 'Legend', groupByLayer: true, panelVisible: true, overrides: {} },
    interaction: { identify: 'all', controls: { search: false, scale: true, measure: { visible: true, collapsed: true }, minimap: { visible: true, collapsed: true } } },
    metadata: {
      description: `${s.name} (${s.region}) worked through with GeoLibre’s Whitebox network tools, as the Masbate lab in the RIDI project. On the roads alone, ${fmtN(s.within.open)} of ${fmtN(s.people)} people (${pct(s.within.open)}%) are within ${PROV.limit} minutes of a hospital; closing the ${fmtN(s.roads.floodKm)} km of road in flood zones leaves ${fmtN(s.within.flood)} (${drop > 0 ? `${fmtN(drop)} fewer` : 'no change'}), and closing roads on high landslide susceptibility leaves ${fmtN(s.within.slide)}.${s.maxNew ? ` ${sitesDefault} new hospitals at the town halls location-allocation picks would bring ${fmtN(s.curve[sitesDefault - 1].within)} within ${PROV.limit} minutes.` : ''} App Controls, at the top of the Layers panel, switch road closures, the travel time and the number of new hospitals. Charts: Analyst workspace, Processing > Dashboard. The Whitebox runs are saved as models: Developer workspace, Processing > Model builder. ${abstract} RIDI project: https://web.geolibre.app/?url=${SITE}infra/ridi-infrastructure.geolibre.json`,
      sources: ['OpenStreetMap contributors (ODbL)', 'Kontur Population 2023 (CC BY 4.0)', ...Object.values(HAZ.sources).filter((x) => /Aqueduct|Landslide/i.test(x)), 'PSA 2023 boundaries via philippines-json-maps (MIT)'],
    },
  }
  writeFileSync(`public/network/${s.slug}.geolibre.json`, JSON.stringify(lab, null, 1))
  provProjects++
}
console.log(`${provProjects} province projects; index ${(readFileSync('public/geolibre/net-provinces.geojson').length / 1e6).toFixed(1)} MB`)

const size = (p) => `${(readFileSync(p).length / 1e6).toFixed(1)} MB`
console.log(`${travelFeatures.length} travel cells (${size('public/geolibre/travel.geojson')}); ${bridgeFeatures.length} bridges (${size('public/geolibre/bridges-critical.geojson')})`)
console.log(`${layers.length} layers; ${gapFeatures.length} gap cells (${size('public/geolibre/access-gaps.geojson')}); regions ${size('public/geolibre/regions.geojson')}`)
for (const c of REGIONS) {
  const p = regionsFc.features.find((f) => f.properties.code === c.code).properties
  console.log(c.code.padEnd(6), `hosp ${p.hosp_gap_pct}%  health ${p.health_gap_pct}%  school ${p.school_gap_pct}%  30min ${p.hosp_30min_pct}%  rai ${p.rai_pct}%  bridge h/1000 ${p.bridge_hours_1000}  mw/100k ${p.mw_100k}`)
}
