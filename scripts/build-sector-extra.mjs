// The access indicators that need data beyond OpenStreetMap, per populated H3 cell, for
// build-sector-access.mjs: household electrification from night lights (HREA), internet and mobile
// use from speed tests (Ookla), and the distance to the predicted distribution grid (gridfinder).
//
// Sources (downloaded, then cut to the Philippines as below; the raw files are not kept):
//   HREA v1.1, Philippines, 2020: set_lightscore, the probability that each settled 30 m pixel
//     (Meta's High Resolution Settlement Layer) is electrified, from VIIRS night lights.
//     s3://globalnightlight/HREAv1.1_COGs/PHL/PHL/set_lightscore/PHL_set_lightscore_2020.tif
//     University of Michigan, https://hrea.isr.umich.edu (GPLv3). Stewart and Sánchez-Andrade Nuño (2024), Joule.
//   Ookla Speedtest open data, fixed and mobile performance tiles, 2024 Q4 (zoom-16 tiles, ~600 m).
//     s3://ookla-open-data/parquet/performance/type={mobile,fixed}/year=2024/quarter=4/
//     Speedtest® by Ookla® Global Fixed and Mobile Network Performance Maps (CC BY-NC-SA 4.0).
//   gridfinder v1.1.1, grid.gpkg: predicted medium-voltage lines from night lights and roads, with the
//     OpenStreetMap lines of 2019. Arderne et al. (2020), Scientific Data; zenodo.org/records/3628142 (CC BY 4.0).
//
// Preparation (GDAL; Python with pyarrow):
//   gdal_translate -ot Float32 -scale 0 1 1 1 -a_nodata -999999 PHL_set_lightscore_2020.tif mask.tif
//   gdalwarp -ovr NONE -tr 0.0025 0.0025 -te 114 4 127 22 -r sum -ot Float32 -dstnodata -1 -of ENVI PHL_set_lightscore_2020.tif ls_sum.bin
//   gdalwarp -ovr NONE -tr 0.0025 0.0025 -te 114 4 127 22 -r sum -ot Float32 -dstnodata 0 -of ENVI mask.tif n_sum.bin
//   (the tiles of each Ookla file with 114 <= tile_x <= 127 and 4 <= tile_y <= 22, as ookla_{mobile,fixed}_ph.csv
//    with tile_x, tile_y, avg_d_kbps, avg_u_kbps, tests, devices)
//   ogr2ogr -f GeoJSONSeq -spat 114 4 127 22 -segmentize 0.0025 grid_ph.geojsonl grid.gpkg grid
// -ovr NONE matters: without it gdalwarp sums the file's overviews, not its pixels.
//
// Usage: node scripts/build-sector-extra.mjs <dir with the prepared files>
// Writes public/infra/sector-extra.json: per cell, base64
//   electrified  Uint8   mean HREA lightscore of the cell's settled pixels x 100 (from the ring
//                        around it where the cell has no settled pixel; 255 where none near)
//   internet     Uint16  speed-test download in the cell and the ring around it, Mbps x 10,
//                        weighted by tests (fixed and mobile together; 0 where no tests)
//   mobileTests  Uint16  mobile speed tests in the cell and the ring around it (capped)
//   gridKm       Uint16  km x 100 to the nearest gridfinder line (65535 beyond 100 km)

import { existsSync, readFileSync, writeFileSync, createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { cellToLatLng, gridDisk, latLngToCell } from 'h3-js'
import { Grid } from './road-graph.mjs'
const INFRA = process.env.INFRA_DIR ?? 'public/infra'

const dir = process.argv[2]
if (!dir) throw new Error('usage: node scripts/build-sector-extra.mjs <dir>')
const POP = JSON.parse(readFileSync(`${INFRA}/population.json`, 'utf8'))
const M = POP.h3.length
const idx = new Map(POP.h3.map((h, i) => [h, i]))
const RES = POP.res

// 1. Electrification: sum of lightscore and of settled pixels per cell
const W = 5200
const H = 7200
const C = 0.0025
const f32 = (p) => {
  const b = readFileSync(p)
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4)
}
// For the yearly series (build-sector-series.mjs) the dir holds lit_km.bin, from that year's VIIRS night
// lights on the same grid (prep-series.py viirs), and $INFRA_DIR/wp_sum.bin that year's people
// (build-population-year.mjs): a pixel's people count as electrified where it lies within LIT_KM of
// a lit pixel (lit_km.bin), the distance that makes the 2020 lights give the HREA 2020 national
// figure. Black Marble zeroes faint light, so a radiance threshold alone cannot reach it.
const VIIRS = existsSync(`${dir}/lit_km.bin`)
const LIT = Number(process.env.LIT_KM ?? 3)
const lsSum = VIIRS ? null : f32(`${dir}/ls_sum.bin`)
const nSum = VIIRS ? f32(`${INFRA}/wp_sum.bin`) : f32(`${dir}/n_sum.bin`)
const rad = VIIRS ? f32(`${dir}/lit_km.bin`) : null
const cellLs = new Float64Array(M)
const cellN = new Float64Array(M)
let pixels = 0
const LITS = [0, 0.5, 1, 2, 3, 4, 5]
const litPeople = new Float64Array(LITS.length)
let allPeople = 0
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const k = y * W + x
    const n = nSum[k]
    if (!(n > 0.01)) continue
    const i = idx.get(latLngToCell(22 - (y + 0.5) * C, 114 + (x + 0.5) * C, RES))
    if (i === undefined) continue
    cellN[i] += n
    if (VIIRS) {
      const r = rad[k]
      cellLs[i] += r <= LIT ? n : 0
      allPeople += n
      LITS.forEach((t, j) => (litPeople[j] += r <= t ? n : 0))
    } else cellLs[i] += Math.max(0, lsSum[k])
    pixels++
  }
if (VIIRS) console.log('people within km of light: ' + LITS.map((t, j) => `${t}: ${((litPeople[j] / allPeople) * 100).toFixed(1)}%`).join(', '))
const electrified = new Uint8Array(M).fill(255)
let fromRing = 0
let none = 0
for (let i = 0; i < M; i++) {
  if (cellN[i] > 0) {
    electrified[i] = Math.round(Math.min(1, cellLs[i] / cellN[i]) * 100)
    continue
  }
  let ls = 0
  let n = 0
  for (const h of gridDisk(POP.h3[i], 2)) {
    const j = idx.get(h)
    if (j !== undefined) {
      ls += cellLs[j]
      n += cellN[j]
    }
  }
  if (n > 0) {
    electrified[i] = Math.round(Math.min(1, ls / n) * 100)
    fromRing++
  } else none++
}
console.log(`${VIIRS ? `VIIRS (within ${LIT} km of light)` : 'HREA'}: ${pixels} coarse pixels; ${M - fromRing - none} cells with settled pixels, ${fromRing} from the cells around, ${none} with none near`)

// 2. Speed tests: per cell, tests and test-weighted download, fixed and mobile
const tests = { mobile: new Float64Array(M), fixed: new Float64Array(M) }
const kbps = new Float64Array(M)
const allTests = new Float64Array(M)
for (const t of ['mobile', 'fixed']) {
  const lines = readFileSync(`${dir}/ookla_${t}_ph.csv`, 'utf8').trim().split('\n')
  const head = lines.shift().replace(/"/g, '').split(',')
  const col = (n) => head.indexOf(n)
  const [cx, cy, cd, ct] = ['tile_x', 'tile_y', 'avg_d_kbps', 'tests'].map(col)
  let kept = 0
  for (const line of lines) {
    const v = line.split(',')
    const i = idx.get(latLngToCell(Number(v[cy]), Number(v[cx]), RES))
    if (i === undefined) continue
    const n = Number(v[ct])
    tests[t][i] += n
    allTests[i] += n
    kbps[i] += n * Number(v[cd])
    kept++
  }
  console.log(`Ookla ${t}: ${kept} tiles in populated cells`)
}
const internet = new Uint16Array(M)
const mobileTests = new Uint16Array(M)
for (let i = 0; i < M; i++) {
  let n = 0
  let k = 0
  let m = 0
  for (const h of gridDisk(POP.h3[i], 1)) {
    const j = idx.get(h)
    if (j === undefined) continue
    n += allTests[j]
    k += kbps[j]
    m += tests.mobile[j]
  }
  internet[i] = n ? Math.min(65535, Math.round((k / n / 1000) * 10)) : 0
  mobileTests[i] = Math.min(65535, Math.round(m))
}

// 3. The predicted grid: points along each line (segmentized to 0.0025°, about 275 m)
const gx = []
const gy = []
let lines = 0
for await (const line of createInterface({ input: createReadStream(process.env.GRID ?? `${dir}/grid_ph.geojsonl`) })) {
  if (!line.trim()) continue
  const g = JSON.parse(line).geometry
  const parts = g.type === 'LineString' ? [g.coordinates] : g.coordinates
  for (const p of parts)
    for (const [x, y] of p) {
      gx.push(x)
      gy.push(y)
    }
  lines++
}
const grid = new Grid(Float64Array.from(gx), Float64Array.from(gy))
const gridKm = new Uint16Array(M)
for (let i = 0; i < M; i++) {
  const [la, lo] = cellToLatLng(POP.h3[i])
  const d = grid.nearest(lo, la, 100).d
  gridKm[i] = Number.isFinite(d) ? Math.min(65534, Math.round(d * 100)) : 65535
}
console.log(`gridfinder: ${lines} lines, ${gx.length} points`)

const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
writeFileSync(
  `${INFRA}/sector-extra.json`,
  JSON.stringify({
    sources: {
      electrified: VIIRS ? `NASA Black Marble VNP46A4 yearly night lights, people within ${LIT} km of a lit pixel (WorldPop)` : 'HREA v1.1 set_lightscore 2020 (University of Michigan), mean over settled pixels',
      internet: `Ookla Speedtest open data, fixed and mobile, ${process.env.YEAR ?? 2024} Q4 (CC BY-NC-SA 4.0)`,
      gridKm: 'gridfinder v1.1.1 (Arderne et al. 2020, CC BY 4.0)',
    },
    electrified: b64(electrified),
    internet: b64(internet),
    mobileTests: b64(mobileTests),
    gridKm: b64(gridKm),
  }),
)
const P = POP.pop.reduce((a, b) => a + b, 0)
const w = (f) => (POP.pop.reduce((a, p, i) => a + p * f(i), 0) / P) * 100
console.log(`people-weighted electrification ${w((i) => (electrified[i] === 255 ? 0 : electrified[i] / 100)).toFixed(1)}%`)
console.log(`people in cells with tests at 10 Mbps or more ${w((i) => (internet[i] >= 100 ? 1 : 0)).toFixed(1)}%; any mobile tests ${w((i) => (mobileTests[i] > 0 ? 1 : 0)).toFixed(1)}%`)
console.log(`people within 5 km of the gridfinder network ${w((i) => (gridKm[i] <= 500 ? 1 : 0)).toFixed(1)}%`)
