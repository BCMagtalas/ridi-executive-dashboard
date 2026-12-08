// Household electrification for each year of the access series, from NASA Black Marble's yearly
// night lights (VNP46A4), once its tiles are in: it swaps the indicator into the years' summaries
// built by build-sector-series.mjs without rerunning the routing.
//
// 1. Calibration: a 0.0025° pixel's people count as electrified when it lies within a distance of
//    a lit pixel (any radiance: Black Marble zeroes the faint background, so no radiance threshold
//    reaches HREA's figure). The distance is the one at which the 2020 lights and WorldPop 2020 give
//    the national figure of the HREA 2020 indicator (src/data/sector-access-summary.json); it is
//    then held for every year, so the series moves with the lights, not with the rule.
// 2. For each year: prep-series.py viirs, build-sector-extra.mjs with that threshold, then the
//    indicator, the energy sector and the overall score of the country, each region and province.
//
// Usage: node scripts/electrify-series.mjs <dl> <work> [year ...]
//   <dl>/viirs holds VNP46A4.A<Y>001.h{29,30}v{06,07,08}.*.h5 for 2020 and the years;
//   <dl>/phl_pop_2020_CN_100m_R2025A_v1.tif is WorldPop 2020. Then run
//   build-sector-series.mjs <dl> <work> --merge to rewrite the series.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { latLngToCell } from 'h3-js'

const [dl, work, ...rest] = process.argv.slice(2).map((a, i) => (i < 2 ? resolve(a) : a))
if (!dl || !work) throw new Error('usage: node scripts/electrify-series.mjs <dl> <work> [year ...]')
const YEARS = (rest.length ? rest : ['2021', '2022', '2023', '2024', '2025']).map(Number)
const run = (cmd, argv, env = {}) => {
  console.log(`$ ${cmd} ${argv.join(' ')}`)
  execFileSync(cmd, argv, { stdio: 'inherit', env: { ...process.env, ...env } })
}
const tilesOf = (Y) => readdirSync(join(dl, 'viirs')).filter((f) => f.startsWith(`VNP46A4.A${Y}001.`) && f.endsWith('.h5')).map((f) => join(dl, 'viirs', f))
const f32 = (p) => {
  const b = readFileSync(p)
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4)
}

// 1. Calibration on 2020
const cal = join(work, '2020')
mkdirSync(cal, { recursive: true })
if (!existsSync(join(cal, 'wp_sum.bin'))) run('node', ['scripts/build-population-year.mjs', join(dl, 'phl_pop_2020_CN_100m_R2025A_v1.tif'), '2020'], { INFRA_DIR: cal })
if (!existsSync(join(cal, 'lit_km.bin'))) run('python3', ['scripts/prep-series.py', 'viirs', join(cal, 'rad.bin'), ...tilesOf(2020)])
const target = JSON.parse(readFileSync('src/data/sector-access-summary.json', 'utf8')).national.indicators.enr_household
const wp = f32(join(cal, 'wp_sum.bin'))
const km = f32(join(cal, 'lit_km.bin'))
const lit = (t) => {
  let a = 0
  let all = 0
  for (let k = 0; k < wp.length; k++) {
    const n = wp[k]
    if (!(n > 0.01)) continue
    all += n
    if (km[k] <= t) a += n
  }
  return a / all
}
// The share rises with the distance: bisect for the target
let lo = 0
let hi = 30
for (let k = 0; k < 30; k++) {
  const mid = (lo + hi) / 2
  if (lit(mid) < target) lo = mid
  else hi = mid
}
const LIT = Math.round(((lo + hi) / 2) * 100) / 100
console.log(`within ${LIT} km of light: 2020 lights give ${(lit(LIT) * 100).toFixed(1)}% against HREA 2020 ${(target * 100).toFixed(1)}%`)

// Province of each cell, as build-sector-access.mjs
const BASE = JSON.parse(readFileSync('public/infra/population.json', 'utf8'))
const idx = new Map(BASE.h3.map((h, i) => [h, i]))
const prov = new Int16Array(BASE.h3.length).fill(-1)
const slugs = []
for (const slug of readdirSync('public/network').sort()) {
  const p = `public/network/${slug}/cells.geojson`
  if (!existsSync(p)) continue
  const k = slugs.length
  slugs.push(slug)
  for (const f of JSON.parse(readFileSync(p, 'utf8')).features) {
    const r = f.geometry.coordinates[0].slice(0, -1)
    const i = idx.get(latLngToCell(r.reduce((a, c) => a + c[1], 0) / r.length, r.reduce((a, c) => a + c[0], 0) / r.length, 7))
    if (i !== undefined && prov[i] < 0) prov[i] = k
  }
}

// 2. Each year
const r3 = (v) => Math.round(v * 1000) / 1000
for (const Y of YEARS) {
  const dir = join(work, String(Y))
  const infra = join(dir, 'infra')
  const extra = join(dir, 'extra')
  if (!existsSync(join(extra, 'lit_km.bin'))) run('python3', ['scripts/prep-series.py', 'viirs', join(extra, 'rad.bin'), ...tilesOf(Y)])
  run('node', ['scripts/build-sector-extra.mjs', extra], { INFRA_DIR: infra, YEAR: String(Y), LIT_KM: String(LIT), GRID: process.env.GRID })
  const POP = JSON.parse(readFileSync(join(infra, 'population.json'), 'utf8'))
  const e = new Uint8Array(Buffer.from(JSON.parse(readFileSync(join(infra, 'sector-extra.json'), 'utf8')).electrified, 'base64'))
  const score = (i) => (e[i] === 255 ? 0 : e[i] / 100)
  const share = (test) => {
    let p = 0
    let s = 0
    for (let i = 0; i < POP.pop.length; i++)
      if (test(i)) {
        p += POP.pop[i]
        s += POP.pop[i] * score(i)
      }
    return p ? r3(s / p) : null
  }
  const patch = (a, v) => {
    a.indicators.enr_household = v
    a.sectors.ENR = r3((a.indicators.enr_grid + v) / 2)
    const vals = Object.values(a.sectors).filter((x) => x !== null)
    a.overall = r3(vals.reduce((x, y) => x + y, 0) / vals.length)
  }
  const sp = join(infra, 'sector-access-summary.json')
  const S = JSON.parse(readFileSync(sp, 'utf8'))
  patch(S.national, share(() => true))
  POP.regions.forEach((code, r) => patch(S.regions[code], share((i) => POP.r[i] === r)))
  for (const p of S.provinces) patch(p, share((i) => prov[i] === slugs.indexOf(p.slug)))
  S.meta.electrification = { source: 'NASA Black Marble VNP46A4 yearly night lights with WorldPop people', km: LIT }
  writeFileSync(sp, JSON.stringify(S, null, 1))
  console.log(`${Y}: electrification ${(S.national.indicators.enr_household * 100).toFixed(1)}%, energy ${(S.national.sectors.ENR * 100).toFixed(1)}, overall ${(S.national.overall * 100).toFixed(1)}`)
}
