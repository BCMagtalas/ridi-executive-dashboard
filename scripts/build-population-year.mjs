// One year's people on the population grid's cells, for the yearly access series
// (build-sector-series.mjs). The cells, their regions and their order stay those of
// public/infra/population.json (Kontur, 2023); only the people change, from WorldPop.
//
// Source: WorldPop Global2, constrained population counts, 100 m, R2025A v1 (CC BY 4.0):
//   https://data.worldpop.org/GIS/Population/Global_2015_2030/R2025A/<year>/PHL/v1/100m/constrained/
//   phl_pop_<year>_CN_100m_R2025A_v1.tif
// Bondarenko et al. (2025), WorldPop, University of Southampton.
//
// Usage: INFRA_DIR=<year dir> node scripts/build-population-year.mjs <worldpop.tif> <year>
// Sums the 100 m pixels onto a 0.0025° grid with gdalwarp (-ovr NONE, so the pixels are summed and
// not the overviews), assigns each grid pixel to the H3 cell of its centre, and writes
// $INFRA_DIR/population.json, keeping the summed grid as $INFRA_DIR/wp_sum.bin for the night lights
// (build-sector-extra.mjs). People whose pixel falls outside the grid's cells are reported.

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { latLngToCell } from 'h3-js'
const INFRA = process.env.INFRA_DIR

const [tif, year] = process.argv.slice(2)
if (!tif || !year || !INFRA) throw new Error('usage: INFRA_DIR=dir node scripts/build-population-year.mjs worldpop.tif year')
const BASE = JSON.parse(readFileSync('public/infra/population.json', 'utf8'))
const idx = new Map(BASE.h3.map((h, i) => [h, i]))

const W = 5200
const H = 7200
const C = 0.0025
const bin = `${INFRA}/wp_sum.bin`
execFileSync('gdalwarp', ['-q', '-ovr', 'NONE', '-tr', `${C}`, `${C}`, '-te', '114', '4', '127', '22', '-r', 'sum', '-ot', 'Float32', '-dstnodata', '-1', '-of', 'ENVI', tif, bin])
const b = readFileSync(bin)
const sum = new Float32Array(b.buffer, b.byteOffset, b.length / 4)

const pop = new Float64Array(BASE.h3.length)
let total = 0
let outside = 0
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const v = sum[y * W + x]
    if (!(v > 0)) continue
    total += v
    const i = idx.get(latLngToCell(22 - (y + 0.5) * C, 114 + (x + 0.5) * C, BASE.res))
    if (i === undefined) outside += v
    else pop[i] += v
  }
writeFileSync(`${INFRA}/population.json`, JSON.stringify({ res: BASE.res, year: Number(year), source: 'WorldPop Global2 R2025A, constrained, 100 m', regions: BASE.regions, h3: BASE.h3, pop: Array.from(pop, (p) => Math.round(p * 10) / 10), r: BASE.r }))
console.log(`${year}: ${(total / 1e6).toFixed(2)} M people in WorldPop; ${((outside / total) * 100).toFixed(2)}% outside the grid's cells`)
