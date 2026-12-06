// Builds the population grid for the planning tools.
//
// Usage:
//   node scripts/build-population.mjs <kontur_population_PH.gpkg> <adm1_2022.csv> <adm1_2025.csv>
//
// Sources:
//   Kontur Population, Philippines, 1 November 2023 (CC BY 4.0), H3 resolution 8:
//     https://data.humdata.org/dataset/kontur-population-philippines
//   OCHA subnational population estimates, ADM1, 2022 and 2025 (CC BY-IGO):
//     https://data.humdata.org/dataset/cod-ps-phl
//
// Writes:
//   public/infra/population.json        H3 resolution-7 cells: index, people, region
//   src/data/population-summary.json    people per region and the annual growth used for projections

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { cellToLatLng, cellToParent, getHexagonAreaAvg, UNITS } from 'h3-js'
import { regions, regionOf } from './regions.mjs'

const [gpkg, csv2022, csv2025] = process.argv.slice(2)
if (!gpkg || !csv2022 || !csv2025) {
  console.error('Usage: node scripts/build-population.mjs <kontur gpkg> <adm1_2022.csv> <adm1_2025.csv>')
  process.exit(1)
}

const RES = 7
const CODES = regions.map((r) => r.code)

// Kontur cells at resolution 8, summed into resolution-7 parents
const rows = execFileSync('ogr2ogr', ['-f', 'CSV', '/vsistdout/', gpkg, '-sql', 'SELECT h3, population FROM population'], { maxBuffer: 1 << 30 })
  .toString()
  .trim()
  .split('\n')
  .slice(1)
const cells = new Map()
for (const line of rows) {
  const [h, p] = line.split(',')
  const parent = cellToParent(h, RES)
  cells.set(parent, (cells.get(parent) ?? 0) + Number(p))
}

const h3 = []
const pop = []
const reg = []
const perRegion = Object.fromEntries(CODES.map((c) => [c, 0]))
let unassigned = 0
for (const [h, p] of cells) {
  const [lat, lng] = cellToLatLng(h)
  const code = regionOf([lng, lat])
  if (!code) {
    unassigned += p
    continue
  }
  h3.push(h)
  pop.push(Math.round(p))
  reg.push(CODES.indexOf(code))
  perRegion[code] += p
}

// Annual growth per region from the OCHA estimates, 2022 to 2025
const PCODE = {
  PH010000000: 'R01', PH020000000: 'R02', PH030000000: 'R03', PH040000000: 'R04A', PH050000000: 'R05',
  PH060000000: 'R06', PH070000000: 'R07', PH080000000: 'R08', PH090000000: 'R09', PH100000000: 'R10',
  PH110000000: 'R11', PH120000000: 'R12', PH130000000: 'NCR', PH140000000: 'CAR', PH150000000: 'BARMM',
  PH160000000: 'R13', PH170000000: 'MIM',
}
const readCsv = (f) => {
  const [head, ...lines] = readFileSync(f, 'utf8').replace(/^﻿/, '').trim().split('\n')
  const cols = head.split(',')
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [cols[i], v])))
}
const t22 = Object.fromEntries(readCsv(csv2022).map((r) => [PCODE[r.ADM1_PCODE], Number(r.T_TL)]))
const t25 = Object.fromEntries(readCsv(csv2025).map((r) => [PCODE[r.ADM1_PCODE], Number(r.T_TL)]))
const growth = {}
for (const c of CODES) if (t22[c]) growth[c] = (t25[c] / t22[c]) ** (1 / 3) - 1
// The Negros Island Region was formed in 2024 from parts of Western and Central Visayas
growth.NIR = (growth.R06 + growth.R07) / 2

const round4 = (n) => Math.round(n * 1e4) / 1e4
const summary = {
  source: 'Kontur Population, 1 November 2023 (CC BY 4.0); growth from OCHA subnational estimates 2022–2025 (CC BY-IGO)',
  year: 2023,
  cellKm2: Math.round(getHexagonAreaAvg(RES, UNITS.km2) * 100) / 100,
  national: Math.round(Object.values(perRegion).reduce((a, b) => a + b, 0)),
  nationalGrowth: round4((Object.values(t25).reduce((a, b) => a + b, 0) / Object.values(t22).reduce((a, b) => a + b, 0)) ** (1 / 3) - 1),
  regions: Object.fromEntries(CODES.map((c) => [c, { pop: Math.round(perRegion[c]), growth: round4(growth[c]) }])),
}

writeFileSync('public/infra/population.json', JSON.stringify({ res: RES, year: 2023, regions: CODES, h3, pop, r: reg }))
writeFileSync('src/data/population-summary.json', JSON.stringify(summary, null, 1))
console.log(`${h3.length} cells at resolution ${RES}; ${summary.national.toLocaleString()} people; ${Math.round(unassigned).toLocaleString()} offshore or unassigned`)
for (const c of CODES) console.log(c.padEnd(6), String(summary.regions[c].pop).padStart(10), `${(growth[c] * 100).toFixed(2)}%`)
