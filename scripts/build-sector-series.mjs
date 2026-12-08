// Access by sector for each year, 2021 to 2025: the Sectors tab's figures rebuilt from what was
// mapped, who lived where and what the speed tests and night lights showed at the end of each year.
//
// For each year Y it runs the same pipeline as today's figures, into <work>/Y/:
//   1. osmium time-filter: OpenStreetMap as it stood at Y-12-31 23:59:59 UTC, from the full history
//   2. build-infra.mjs: the facility layers of that snapshot
//   3. ogr2ogr: its drivable roads and ferry routes (as build-travel.mjs's header)
//   4. build-population-year.mjs: WorldPop's people for Y on the grid's cells
//   5. build-travel.mjs --engine=dijkstra: travel times (the same minutes as Whitebox, faster),
//      and build-travel-walk.mjs: walking times to schools
//   6. build-access.mjs: straight-line distances
//   7. prep-series.py: Ookla's Q4 speed tests and Black Marble's yearly night lights for Y
//   8. build-sector-extra.mjs: electrification, internet and mobile per cell
//   9. build-sector-access.mjs: the indicators, summed over the country, regions and provinces
// then writes src/data/sector-access-series.json from the years' summaries.
//
// Inputs, in <dl>:
//   philippines.osh.pbf                                full history (Geofabrik, osm-internal; ODbL)
//   phl_pop_<Y>_CN_100m_R2025A_v1.tif                  WorldPop Global2 R2025A, Y = 2020..2025
//   <Y>-10-01_performance_{fixed,mobile}_tiles.parquet Ookla, Q4 of Y
//   viirs/VNP46A4.A<Y>001.h{29,30}v{06,07,08}.*.h5     NASA Black Marble yearly lights, Y = 2020..2025
// and the predicted grid (gridfinder) as GRID=path/grid_ph.geojsonl, which has no years.
//
// A pixel's people count as electrified within a distance of any lit pixel, set so that the 2020
// lights and WorldPop 2020 give HREA's 2020 national figure (81.9%), then held for every year
// (electrify-series.mjs).
//
// Usage:
//   GRID=.../grid_ph.geojsonl node scripts/build-sector-series.mjs <dl> <work> [year ...] [--merge]
// Each step is skipped when its output exists, so a run can resume. --merge only writes the series.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const [dl, work, ...rest] = args.filter((a) => !a.startsWith('--')).map((a, i) => (i < 2 ? resolve(a) : a))
if (!dl || !work) throw new Error('usage: node scripts/build-sector-series.mjs <dl> <work> [year ...] [--merge]')
const YEARS = (rest.length ? rest : ['2021', '2022', '2023', '2024', '2025']).map(Number)
const LIT_KM = process.env.LIT_KM ?? '3'

const run = (cmd, argv, env = {}) => {
  console.log(`\n$ ${cmd} ${argv.join(' ')}`)
  execFileSync(cmd, argv, { stdio: 'inherit', env: { ...process.env, ...env } })
}
const NODE = ['--max-old-space-size=16000']

function year(Y) {
  const dir = join(work, String(Y))
  const infra = join(dir, 'infra')
  const gis = join(dir, 'gis')
  const extra = join(dir, 'extra')
  for (const d of [infra, gis, extra]) mkdirSync(d, { recursive: true })
  const pbf = join(dir, 'ph.osm.pbf')
  const roads = join(dir, 'roads.geojsonl')
  const env = { INFRA_DIR: infra, OSM_DATE: `${Y}-12-31`, YEAR: String(Y), LIT_KM }

  if (!existsSync(pbf)) run('osmium', ['time-filter', '-O', '-o', pbf, join(dl, 'philippines.osh.pbf'), `${Y}-12-31T23:59:59Z`])
  if (!existsSync(join(infra, 'infra-summary.json'))) run('node', [...NODE, 'scripts/build-infra.mjs', pbf, gis], env)
  if (!existsSync(roads))
    run('ogr2ogr', ['-f', 'GeoJSONSeq', '-lco', 'COORDINATE_PRECISION=7', roads, join(gis, 'osm.gpkg'), '-dialect', 'SQLite', '-sql',
      "SELECT highway AS h, geom FROM lines WHERE highway IN ('motorway','trunk','primary','secondary','tertiary','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link','unclassified','residential','living_street','track','road','busway') UNION ALL SELECT 'ferry' AS h, geom FROM lines WHERE route = 'ferry'"])
  if (existsSync(join(gis, 'osm.gpkg'))) rmSync(join(gis, 'osm.gpkg'))
  if (!existsSync(join(infra, 'population.json'))) run('node', ['scripts/build-population-year.mjs', join(dl, `phl_pop_${Y}_CN_100m_R2025A_v1.tif`), String(Y)], env)
  if (!existsSync(join(infra, 'travel.json'))) run('node', [...NODE, 'scripts/build-travel.mjs', roads, '--engine=dijkstra'], env)
  if (!JSON.parse(readFileSync(join(infra, 'travel.json'), 'utf8')).walkTargets) run('node', [...NODE, 'scripts/build-travel-walk.mjs', roads], env)
  if (!existsSync(join(infra, 'access.json'))) run('node', [...NODE, 'scripts/build-access.mjs', roads], env)
  for (const t of ['fixed', 'mobile']) {
    const csv = join(extra, `ookla_${t}_ph.csv`)
    if (!existsSync(csv)) run('python3', ['scripts/prep-series.py', 'ookla', join(dl, `${Y}-10-01_performance_${t}_tiles.parquet`), csv])
  }
  // Night lights when the year's tiles are in; otherwise HREA 2020 (HREA=dir of build-sector-extra's
  // ls_sum.bin and n_sum.bin), and electrify.mjs swaps in the lights later
  const tiles = existsSync(join(dl, 'viirs')) ? readdirSync(join(dl, 'viirs')).filter((f) => f.startsWith(`VNP46A4.A${Y}001.`) && f.endsWith('.h5')).map((f) => join(dl, 'viirs', f)) : []
  if (!existsSync(join(extra, 'lit_km.bin')) && tiles.length >= 5) run('python3', ['scripts/prep-series.py', 'viirs', join(extra, 'rad.bin'), ...tiles])
  if (!existsSync(join(extra, 'lit_km.bin')))
    for (const f of ['ls_sum.bin', 'n_sum.bin']) if (!existsSync(join(extra, f))) symlinkSync(join(process.env.HREA, f), join(extra, f))
  if (!existsSync(join(infra, 'sector-extra.json'))) run('node', ['scripts/build-sector-extra.mjs', extra], env)
  if (!existsSync(join(infra, 'sector-access-summary.json'))) run('node', [...NODE, 'scripts/build-sector-access.mjs', roads], env)
}

if (!args.includes('--merge')) for (const Y of YEARS) year(Y)

// The series: per year, the overall, sector and indicator figures of the country, each region and
// each province, and the people they rest on
const pick = (a) => ({ people: a.people, overall: a.overall, sectors: a.sectors, indicators: a.indicators })
const years = {}
for (const Y of YEARS) {
  const p = join(work, String(Y), 'infra', 'sector-access-summary.json')
  if (!existsSync(p)) continue
  const s = JSON.parse(readFileSync(p, 'utf8'))
  const inf = JSON.parse(readFileSync(join(work, String(Y), 'infra', 'infra-summary.json'), 'utf8'))
  years[Y] = {
    osm: inf.extract,
    electrification: s.meta.electrification ? `night lights within ${s.meta.electrification.km} km` : 'HREA 2020, held',
    facilities: s.meta.facilities,
    national: pick(s.national),
    regions: Object.fromEntries(Object.entries(s.regions).map(([c, r]) => [c, pick(r)])),
    provinces: Object.fromEntries(s.provinces.map((p) => [p.slug, { overall: p.overall, sectors: p.sectors }])),
  }
}
writeFileSync(
  'src/data/sector-access-series.json',
  JSON.stringify({
    built: new Date().toISOString().slice(0, 10),
    method: 'scripts/build-sector-series.mjs; OpenStreetMap at the end of each year, WorldPop Global2 people, Ookla Q4 speed tests, Black Marble yearly night lights',
    years,
  }),
)
console.log(`\nseries: ${Object.keys(years).join(', ')}`)
for (const [Y, y] of Object.entries(years)) console.log(`${Y}  overall ${(y.national.overall * 100).toFixed(1)}  ` + Object.entries(y.national.sectors).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}`).join('  '))
