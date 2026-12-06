// Joins the Department of Energy's plant lists to the dashboard.
//
//   node scripts/build-power.mjs
//
// Reads public/power/doe.json (from scripts/doe/extract_doe.py) and public/infra/power_plants.geojson
// (from build-infra.mjs; run this after it). Writes:
//   src/data/power-summary.json        installed and dependable MW per region and fuel, and the
//                                      committed and indicative projects per region, fuel and year
//   public/infra/power_plants.geojson  mapped plants matched to a DOE station gain mw, dep and doe
import { readFileSync, writeFileSync } from 'node:fs'

const doe = JSON.parse(readFileSync('public/power/doe.json', 'utf8'))
const osm = JSON.parse(readFileSync('public/infra/power_plants.geojson', 'utf8'))
const r1 = (v) => Math.round(v * 10) / 10
// Start clean, so a rerun does not keep matches from the last one
for (const f of osm.features) for (const k of ['mw', 'dep', 'doe']) delete f.properties[k]

// Units of one station share a base name: "MASINLOC U1" and "MASINLOC U3" are Masinloc
const base = (name) => {
  let s = name.toUpperCase().replace(/\*+/g, '').trim()
  for (let i = 0; i < 4; i++)
    s = s
      .replace(/\s*\([^)]*\)\s*$/, '')
      .replace(/\s*[-–]?\s*(PHASE|PH)\s*[\dIVX]+[A-Z]?$/, '')
      .replace(/\s+(U|UNIT|BLOCK|MODULE)\s*[\dA-Z]*$/, '')
      .trim()
  return s
}

const stations = new Map()
for (const u of doe.units) {
  const key = `${u.r}|${u.fuel}|${base(u.name)}|${u.grid}`
  const s = stations.get(key) ?? { name: base(u.name), official: u.official ?? '', mun: u.mun, prov: u.prov, r: u.r, fuel: u.fuel, grid: u.grid, mw: 0, dep: 0, units: 0, since: u.since }
  s.mw += u.mw
  s.dep += u.dep
  s.units++
  if (u.since && (!s.since || u.since < s.since)) s.since = u.since
  if (!s.official && u.official) s.official = u.official
  stations.set(key, s)
}

// OSM plant:source values to the DOE fuel ids
const OSM_FUEL = {
  solar: 'solar', hydro: 'hydro', water: 'hydro', wind: 'wind', geothermal: 'geothermal', coal: 'coal', gas: 'gas',
  diesel: 'oil', oil: 'oil', bunker_fuel: 'oil', biomass: 'bio', biogas: 'bio', biofuel: 'bio', waste: 'bio', battery: 'battery',
}
const STOP = new Set(
  `power plant plants project projects station stations solar wind hydro hydroelectric geothermal coal fired coal-fired thermal diesel oil bunker gas
  natural combined cycle turbine biomass biogas energy farm park the and inc corp corporation company co phase unit units ph spp dpp hepp tpp gpp wpp
  bpp cfb circulating fluidized bed pulverized cogeneration grid connected ground mounted rooftop floating mini small micro large run river ror
  renewable renewables philippines philippine city municipality province facility sub battery storage system ess bess hybrid`.split(/\s+/),
)
const tokens = (...texts) => new Set(texts.join(' ').toLowerCase().split(/[^a-z0-9ñ]+/).filter((t) => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t)))

const candidates = []
osm.features.forEach((f, i) => {
  const p = f.properties
  if (!p.name) return
  const fuel = OSM_FUEL[p.kind] // undefined: OSM gives no source, any fuel may match
  const ot = tokens(p.name)
  if (!ot.size) return
  for (const s of stations.values()) {
    if (s.r !== p.r || (fuel && fuel !== s.fuel)) continue
    const nameShared = [...tokens(s.name, s.official)].filter((t) => ot.has(t)).length
    const munShared = [...tokens(s.mun)].filter((t) => ot.has(t)).length
    const score = nameShared + 0.5 * munShared + (fuel ? 0.25 : 0)
    if (nameShared + munShared > 0) candidates.push({ i, s, score })
  }
})
// Best pairs first; a station and a mapped plant each match once
candidates.sort((a, b) => b.score - a.score || b.s.mw - a.s.mw)
const usedPoint = new Set()
const usedStation = new Set()
let matchedMw = 0
for (const c of candidates) {
  if (usedPoint.has(c.i) || usedStation.has(c.s)) continue
  usedPoint.add(c.i)
  usedStation.add(c.s)
  const p = osm.features[c.i].properties
  p.mw = r1(c.s.mw)
  p.dep = r1(c.s.dep)
  p.doe = c.s.official ? `${c.s.name} · ${c.s.official}` : c.s.name
  matchedMw += c.s.mw
}
writeFileSync('public/infra/power_plants.geojson', JSON.stringify(osm))

// Per region: existing capacity by fuel, on-grid and off-grid, and the project pipeline by fuel and year
const regions = {}
const reg = (r) =>
  (regions[r] ??= { mw: {}, dep: 0, offgrid: {}, stations: 0, committed: { fuel: {}, year: {}, n: 0 }, indicative: { fuel: {}, year: {}, n: 0 } })
for (const s of stations.values()) {
  const R = reg(s.r)
  const bucket = s.grid === 'off' ? R.offgrid : R.mw
  bucket[s.fuel] = r1((bucket[s.fuel] ?? 0) + s.mw)
  R.dep = r1(R.dep + s.dep)
  R.stations++
}
for (const p of doe.projects) {
  const B = reg(p.r)[p.status]
  B.fuel[p.fuel] = r1((B.fuel[p.fuel] ?? 0) + p.mw)
  const y = p.cod?.[0] ?? 'tbd'
  B.year[y] = r1((B.year[y] ?? 0) + p.mw)
  B.n++
}

const total = (pick) => r1(Object.values(regions).reduce((s, R) => s + Object.values(pick(R)).reduce((a, b) => a + b, 0), 0))
const summary = {
  source: doe.source,
  existingAsOf: doe.existingAsOf,
  offgridAsOf: doe.offgridAsOf,
  projectsAsOf: doe.projectsAsOf,
  national: {
    grid: total((R) => R.mw),
    offgrid: total((R) => R.offgrid),
    committed: total((R) => R.committed.fuel),
    indicative: total((R) => R.indicative.fuel),
  },
  matched: { points: usedPoint.size, mappedPlants: osm.features.length, stations: usedStation.size, allStations: stations.size, mw: r1(matchedMw) },
  regions,
}
writeFileSync('src/data/power-summary.json', JSON.stringify(summary, null, 1))
console.log(
  `${stations.size} DOE stations; matched ${usedStation.size} to ${usedPoint.size} of ${osm.features.length} mapped plants (${r1(matchedMw).toLocaleString()} MW of ${(summary.national.grid + summary.national.offgrid).toLocaleString()} MW)`,
)
console.log(`grid ${summary.national.grid} MW, off-grid ${summary.national.offgrid} MW, committed ${summary.national.committed} MW, indicative ${summary.national.indicative} MW`)
