// Solar and wind resource per region, from the Global Solar Atlas and the Global Wind Atlas.
//
//   node scripts/build-resources.mjs path/to/PVOUT.asc path/to/wind-speed-100m.tif
//
// PVOUT.asc: yearly photovoltaic power potential (kWh/kWp), from the Philippines GIS data
// (LTAy_YearlyMonthlyTotals) at globalsolaratlas.info/download/philippines.
// The wind file: mean wind speed at 100 m (m/s), globalwindatlas.info/api/gis/country/PHL/wind-speed/100.
// Both are resampled with GDAL to a 0.025° grid (about 2.7 km) and averaged over each region's land.
// Writes src/data/resource-summary.json.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { regionOf, regions } from './regions.mjs'

const [pvoutPath, windPath] = process.argv.slice(2)
if (!pvoutPath || !windPath) throw new Error('usage: node scripts/build-resources.mjs PVOUT.asc wind-speed-100m.tif')

const STEP = 0.025
const BOX = ['116.9', '4.5', '126.7', '21.2']
const tmp = mkdtempSync(join(tmpdir(), 'ridi-res-'))

/** Raster to {lon, lat, value}[] on the common grid, averaging the source cells */
function grid(path, name) {
  const warped = join(tmp, `${name}.tif`)
  const xyz = join(tmp, `${name}.xyz`)
  execFileSync('gdalwarp', ['-q', '-overwrite', '-t_srs', 'EPSG:4326', '-te', ...BOX, '-tr', String(STEP), String(STEP), '-r', 'average', '-dstnodata', '-9999', path, warped])
  execFileSync('gdal_translate', ['-q', '-of', 'XYZ', warped, xyz])
  const out = []
  for (const line of readFileSync(xyz, 'utf8').split('\n')) {
    const [x, y, v] = line.split(/\s+/).map(Number)
    if (Number.isFinite(v) && v > 0 && v !== -9999) out.push([x, y, v])
  }
  return out
}

const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]
}

function summarise(cells, good) {
  const by = {}
  const all = []
  for (const [x, y, v] of cells) {
    const r = regionOf([x, y])
    if (!r) continue // sea and points well off the coast
    ;(by[r] ??= []).push(v)
    all.push(v)
  }
  const stats = (vs) => ({
    mean: Math.round((vs.reduce((a, b) => a + b, 0) / vs.length) * 100) / 100,
    p90: Math.round(quantile(vs, 0.9) * 100) / 100,
    good: Math.round((vs.filter((v) => v >= good).length / vs.length) * 1000) / 1000,
    cells: vs.length,
  })
  return { national: stats(all), regions: Object.fromEntries(regions.map((r) => [r.code, by[r.code] ? stats(by[r.code]) : null])) }
}

// Thresholds for "good": PV output of 1,400 kWh/kWp a year; mean wind of 7 m/s at 100 m
const SOLAR_GOOD = 1400
const WIND_GOOD = 7
const solar = summarise(grid(pvoutPath, 'pvout'), SOLAR_GOOD)
const wind = summarise(grid(windPath, 'wind'), WIND_GOOD)

writeFileSync(
  'src/data/resource-summary.json',
  JSON.stringify(
    {
      solar: { unit: 'kWh/kWp a year', good: SOLAR_GOOD, source: 'Global Solar Atlas 2.0 (Solargis, World Bank/ESMAP), PVOUT, long-term yearly average', ...solar },
      wind: { unit: 'm/s at 100 m', good: WIND_GOOD, source: 'Global Wind Atlas 3 (DTU, World Bank/ESMAP), mean wind speed at 100 m', ...wind },
    },
    null,
    1,
  ),
)
console.log(`solar: national mean ${solar.national.mean} kWh/kWp, ${(solar.national.good * 100).toFixed(0)}% of land at ${SOLAR_GOOD}+`)
console.log(`wind: national mean ${wind.national.mean} m/s, ${(wind.national.good * 100).toFixed(0)}% of land at ${WIND_GOOD}+ m/s`)
for (const r of regions) console.log(r.code, solar.regions[r.code]?.mean, wind.regions[r.code]?.mean, wind.regions[r.code]?.good)
