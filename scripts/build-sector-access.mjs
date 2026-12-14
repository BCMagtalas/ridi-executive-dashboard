// Access by sector: the Access dimension of each RIDI sector, measured from the map instead of
// assumed. For every populated H3 cell it scores two or more indicators per sector (transport and
// education by subsector), then sums them over
// provinces and regions, weighted by people. Method and sources: docs/access-methods.md.
//
//   Health      reach         DOH standard (AO 2020-0019): a hospital or clinic within 30 min and a
//                             hospital within 1 hour, by road and ferry
//               availability  enhanced two-step floating catchment area (E2SFCA, Luo and Qi 2009):
//                             hospitals and clinics per 10,000 people within 60 min, Gaussian decay,
//                             each facility shared among the people who can reach it
//   Education   reach         a school within 30 min on foot (build-travel-walk.mjs)
//               university    a university or college within 60 min (higher education)
//               availability  E2SFCA, schools per 10,000 people within 30 min
//   Transport   rural access  Rural Access Index (SDG 9.1.1): rural people within 2 km of an
//                             all-season road
//               bus           a bus terminal within 30 min by road
//               seaport       a port or ferry terminal within 60 min
//               airport       an airport with scheduled flights within 2 hours (scheduled-airports.mjs)
//   Energy      grid          within 5 km of the gridfinder grid, or 10 km of a 69 kV+ line or substation
//               household     the HREA night-light probability of electrification of the cell's settlements
//   Water       on premises   modelled share with water accessible on premises, by province (Greenwood 2024)
//               safely managed modelled share using safely managed drinking water, by province (Greenwood 2024)
//   ICT         mobile        mobile speed tests in or around the cell, or a mapped tower within 5 km
//               internet      speed tests in or around the cell averaging 25 Mbps or more
//   Solid waste collection    a materials recovery facility or transfer station within 30 min
//               disposal      a landfill within 60 min by road
//
// A reach indicator scores a cell 1 if it meets the standard and 0 if not, so the region figure is
// the share of people who meet it. An E2SFCA indicator scores min(1, ratio / benchmark).
//
// Usage:
//   node --max-old-space-size=16000 scripts/build-sector-access.mjs <roads.geojsonl>
//
// Reads public/infra/{population,travel,access,sector-extra}.json (build-sector-extra.mjs first), the facility layers in public/infra/ and the
// province cells in public/network/*/cells.geojson. Writes:
//   public/infra/sector-access.json        per cell: each indicator's score 0-100 (Uint8, base64),
//                                          and the E2SFCA ratios (per 10,000 people x 100, Uint16)
//   src/data/sector-access-summary.json    national, regional and provincial figures and the meta

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cellToLatLng, latLngToCell } from 'h3-js'
import { CAP, Grid, WALK, km, loadGraph, makeDijkstra } from './road-graph.mjs'
const INFRA = process.env.INFRA_DIR ?? 'public/infra'

const path = process.argv[2]
if (!path) throw new Error('usage: node scripts/build-sector-access.mjs roads.geojsonl')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const layer = (id) => json(`${INFRA}/${id}.geojson`).features
const pts = (ids, kinds) => ids.flatMap((id) => layer(id).filter((f) => !kinds || kinds.includes(f.properties.kind)).map((f) => f.geometry.coordinates))
const dec16 = (s) => {
  const b = Buffer.from(s, 'base64')
  return new Uint16Array(b.buffer, b.byteOffset, b.length / 2)
}

// ---------------------------------------------------------------------------------------------
// Cells, people, regions, provinces

const POP = json(`${INFRA}/population.json`)
const M = POP.h3.length
const cLon = new Float64Array(M)
const cLat = new Float64Array(M)
POP.h3.forEach((h, i) => {
  const [la, lo] = cellToLatLng(h)
  cLon[i] = lo
  cLat[i] = la
})
const idx = new Map(POP.h3.map((h, i) => [h, i]))
const CELL_KM2 = 5.16
const RURAL_DENSITY = 300
const rural = Uint8Array.from(POP.pop, (p) => (p / CELL_KM2 < RURAL_DENSITY ? 1 : 0))

// Province of each cell, from the province labs (build-network-provinces.mjs)
const provinces = []
const prov = new Int16Array(M).fill(-1)
for (const slug of readdirSync('public/network').sort()) {
  const p = `public/network/${slug}/cells.geojson`
  if (!existsSync(p)) continue
  const s = json(`public/network/${slug}/summary.json`)
  const k = provinces.length
  provinces.push({ slug, name: s.name, region: s.region })
  for (const f of json(p).features) {
    const r = f.geometry.coordinates[0].slice(0, -1)
    const lo = r.reduce((a, c) => a + c[0], 0) / r.length
    const la = r.reduce((a, c) => a + c[1], 0) / r.length
    const i = idx.get(latLngToCell(la, lo, 7))
    if (i !== undefined && prov[i] < 0) prov[i] = k
  }
}
console.log(`${provinces.length} provinces; ${prov.filter((x) => x < 0).length} cells in none`)

// Water, modelled by province for 2020 (Greenwood et al. 2024, Science; scripts/prep-water.mjs). A cell
// takes its province's shares; a cell in no province takes its region's, weighted by people.
const WATER = json('scripts/data/water-greenwood-2020.json').provinces
function waterShare(key) {
  const v = new Float64Array(M)
  const rs = new Float64Array(POP.regions.length)
  const rp = new Float64Array(POP.regions.length)
  for (let i = 0; i < M; i++) {
    if (prov[i] < 0) continue
    v[i] = WATER[provinces[prov[i]].slug][key]
    rs[POP.r[i]] += v[i] * POP.pop[i]
    rp[POP.r[i]] += POP.pop[i]
  }
  for (let i = 0; i < M; i++) if (prov[i] < 0) v[i] = rs[POP.r[i]] / rp[POP.r[i]]
  return v
}
const waterPremises = waterShare('premises')
const waterSafe = waterShare('safe')

// ---------------------------------------------------------------------------------------------
// Travel times already built (build-travel.mjs) and straight-line distances (build-access.mjs)

const TRAVEL = json(`${INFRA}/travel.json`)
const ACCESS = json(`${INFRA}/access.json`)
const tmin = (id) => dec16(TRAVEL.targets[id])
const akm = (id) => Float64Array.from(dec16(ACCESS.targets[id]), (v) => (v === 65535 ? Infinity : v / 100))
// Night lights, speed tests and the predicted grid (build-sector-extra.mjs)
const EXTRA = json(`${INFRA}/sector-extra.json`)
const u8 = (s) => new Uint8Array(Buffer.from(s, 'base64'))
const electrified = u8(EXTRA.electrified)
const internetMbps = Float64Array.from(dec16(EXTRA.internet), (v) => v / 10)
const mobileTests = dec16(EXTRA.mobileTests)
const gridfinderKm = Float64Array.from(dec16(EXTRA.gridKm), (v) => (v === 65535 ? Infinity : v / 100))
const INTERNET_MBPS = 25
const roadKm = (() => {
  const r = dec16(TRAVEL.road)
  return Float64Array.from(r, (v) => (v === 65535 ? Infinity : v / 10))
})()

// Straight-line km from each cell to the nearest of these points
function nearestKm(points, maxKm = 100) {
  const g = new Grid(Float64Array.from(points, (p) => p[0]), Float64Array.from(points, (p) => p[1]))
  return Float64Array.from({ length: M }, (_, i) => g.nearest(cLon[i], cLat[i], maxKm).d)
}

// ---------------------------------------------------------------------------------------------
// The road graph, for the new travel times and the floating catchments

const g = await loadGraph(path)
const { snaps } = g
const cSnap = Array.from({ length: M }, (_, i) => snaps(cLon[i], cLat[i]))

// Nearest facility by road and ferry, with the straight walk when quicker (as build-travel.mjs)
const { dist, run: dijkstra } = makeDijkstra(g)
function travelMinutes(points) {
  const sources = points.flatMap(([x, y]) => snaps(x, y))
  dijkstra(sources)
  const fac = new Grid(Float64Array.from(points, (p) => p[0]), Float64Array.from(points, (p) => p[1]))
  return Float64Array.from({ length: M }, (_, i) => {
    let v = Infinity
    for (const [n, w] of cSnap[i]) v = Math.min(v, w + dist[n])
    const d = fac.nearest(cLon[i], cLat[i], WALK)
    if (d.i >= 0) v = Math.min(v, (d.d / WALK) * 60)
    return v <= CAP ? v : Infinity
  })
}

// Cells by road node: the cells that walk on at each node, and the walk
const nodeStart = new Int32Array(g.N + 1)
for (const s of cSnap) for (const [n] of s) nodeStart[n + 1]++
for (let n = 0; n < g.N; n++) nodeStart[n + 1] += nodeStart[n]
const nodeCell = new Int32Array(nodeStart[g.N])
const nodeWalk = new Float32Array(nodeStart[g.N])
{
  const fill = nodeStart.slice(0, -1)
  cSnap.forEach((s, i) => {
    for (const [n, w] of s) {
      nodeCell[fill[n]] = i
      nodeWalk[fill[n]++] = w
    }
  })
}

/**
 * Enhanced two-step floating catchment area (Luo and Qi 2009) with Gaussian decay (Dai 2010).
 * For each facility, a Dijkstra bounded at d0 minutes finds the cells that reach it and how fast;
 * step 1 shares the facility among their people, step 2 sums each cell's shares.
 * Returns facilities per 10,000 people for each cell.
 */
function e2sfca(points, d0) {
  const N = g.N
  const { deg, adj, adjW } = g
  const D = new Float32Array(N).fill(Infinity)
  const touched = new Int32Array(N)
  const heapN = new Int32Array(adj.length + 64)
  const heapD = new Float32Array(adj.length + 64)
  const cellT = new Float32Array(M).fill(Infinity)
  const cellsHit = new Int32Array(M)
  const W0 = Math.exp(-0.5)
  const weight = (t) => (Math.exp(-0.5 * (t / d0) ** 2) - W0) / (1 - W0)
  // Pairs: facility j reaches cell i in t minutes
  const pairF = []
  const pairC = []
  const pairW = []
  let nPairs = 0
  const Fi = new Int32Array(1 << 24)
  const Ci = new Int32Array(1 << 24)
  const Wt = new Float32Array(1 << 24)
  const flush = () => {
    pairF.push(Fi.slice(0, nPairs))
    pairC.push(Ci.slice(0, nPairs))
    pairW.push(Wt.slice(0, nPairs))
    nPairs = 0
  }
  const t0 = Date.now()
  let settledAll = 0
  points.forEach(([x, y], j) => {
    let nt = 0
    let size = 0
    let nHit = 0
    const push = (n, d) => {
      let i = size++
      while (i > 0) {
        const p = (i - 1) >> 1
        if (heapD[p] <= d) break
        heapN[i] = heapN[p]
        heapD[i] = heapD[p]
        i = p
      }
      heapN[i] = n
      heapD[i] = d
    }
    const pop = () => {
      const top = heapN[0]
      const n = heapN[--size]
      const d = heapD[size]
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= size) break
        if (c + 1 < size && heapD[c + 1] < heapD[c]) c++
        if (heapD[c] >= d) break
        heapN[i] = heapN[c]
        heapD[i] = heapD[c]
        i = c
      }
      heapN[i] = n
      heapD[i] = d
      return top
    }
    const hit = (i, t) => {
      if (t > d0) return
      if (cellT[i] === Infinity) cellsHit[nHit++] = i
      if (t < cellT[i]) cellT[i] = t
    }
    for (const [n, d] of snaps(x, y))
      if (d < D[n]) {
        if (D[n] === Infinity) touched[nt++] = n
        D[n] = d
        push(n, d)
      }
    while (size) {
      const d0u = heapD[0]
      const u = pop()
      if (d0u > D[u]) continue
      if (d0u > d0) break
      settledAll++
      for (let k = nodeStart[u]; k < nodeStart[u + 1]; k++) hit(nodeCell[k], d0u + nodeWalk[k])
      for (let k = deg[u]; k < deg[u + 1]; k++) {
        const v = adj[k]
        const d = d0u + adjW[k]
        if (d < D[v]) {
          if (D[v] === Infinity) touched[nt++] = v
          D[v] = d
          push(v, d)
        }
      }
    }
    for (let k = 0; k < nt; k++) D[touched[k]] = Infinity
    // The straight walk counts when quicker, as in build-travel.mjs
    for (let k = 0; k < nHit; k++) {
      const i = cellsHit[k]
      const walk = (km(x, y, cLon[i], cLat[i]) / WALK) * 60
      const t = Math.min(cellT[i], walk)
      if (nPairs === Fi.length) flush()
      Fi[nPairs] = j
      Ci[nPairs] = i
      Wt[nPairs++] = weight(t)
      cellT[i] = Infinity
    }
    if ((j + 1) % 5000 === 0) console.log(`  ${j + 1} of ${points.length}, ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  })
  flush()
  // Step 1: each facility's supply over the weighted people who can reach it
  const demand = new Float64Array(points.length)
  for (let b = 0; b < pairF.length; b++) for (let k = 0; k < pairF[b].length; k++) demand[pairF[b][k]] += POP.pop[pairC[b][k]] * pairW[b][k]
  const R = Float64Array.from(demand, (d) => (d > 0 ? 1 / d : 0))
  // Step 2: each cell's sum of the ratios it can reach
  const A = new Float64Array(M)
  let pairs = 0
  for (let b = 0; b < pairF.length; b++) {
    pairs += pairF[b].length
    for (let k = 0; k < pairF[b].length; k++) A[pairC[b][k]] += R[pairF[b][k]] * pairW[b][k]
  }
  console.log(`  E2SFCA ${d0} min: ${points.length} facilities, ${pairs} facility-cell pairs, ${settledAll} nodes settled, ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  return A.map((a) => a * 1e4)
}

// ---------------------------------------------------------------------------------------------
// The indicators

const L = {
  hospitals: pts(['hospitals']),
  health: pts(['hospitals', 'health_centres']),
  schools: pts(['schools']),
  terminals: pts(['bus_terminals']),
  grid: pts(['substations']),
  water: [...pts(['water_works'], ['Water treatment']), ...pts(['water_storage'])],
  telecom: pts(['telecom']),
  collection: pts(['waste'], ['Materials recovery', 'Transfer station']),
  landfill: pts(['waste'], ['Landfill']),
}
const people = POP.pop.reduce((a, b) => a + b, 0)
const perTenK = (n) => (n / people) * 1e4

console.time('indicators')
const hosp = tmin('hospitals')
const health = tmin('health')
// School reach on foot: the studies that tie distance to attendance and learning measure the walk
if (!TRAVEL.targets.schools_walk) throw new Error('travel.json has no schools_walk: run scripts/build-travel-walk.mjs first')
const school = tmin('schools_walk')
const university = tmin('universities')
const port = tmin('ports')
const airport = tmin('airports_scheduled')
console.log('E2SFCA, health facilities')
const healthRatio = e2sfca(L.health, 60)
console.log('E2SFCA, schools')
const schoolRatio = e2sfca(L.schools, 30)
console.log('travel times: terminals, collection, landfill')
const terminals = travelMinutes(L.terminals)
const collection = travelMinutes(L.collection)
const landfill = travelMinutes(L.landfill)
const gridLine = akm('grid')
const substation = nearestKm(L.grid)
const telecom = nearestKm(L.telecom)
console.timeEnd('indicators')

// Benchmarks for the availability ratios: the DOH target of a primary care facility per 20,000
// people (0.5 per 10,000), and the national ratio of mapped schools to people
const HEALTH_BENCH = 0.5
const SCHOOL_BENCH = perTenK(L.schools.length)
const ok = (v, max) => (v <= max ? 1 : 0)
const u16 = (v) => (v === 65535 || v > 720 ? Infinity : v)

const INDICATORS = [
  {
    sector: 'HLT', id: 'hlt_reach', name: 'Hospital and clinic reach', kind: 'reach',
    what: 'People with a hospital or clinic within 30 minutes and a hospital within 1 hour by road and ferry, the DOH access standard (AO 2020-0019)',
    score: (i) => ok(u16(health[i]), 30) * ok(u16(hosp[i]), 60),
  },
  {
    sector: 'HLT', id: 'hlt_avail', name: 'Health facility availability', kind: 'ratio',
    what: `Hospitals and clinics per 10,000 people within 60 minutes, each shared among the people who can reach it (E2SFCA, Gaussian decay), against the DOH target of one primary care facility per 20,000 people (${HEALTH_BENCH} per 10,000)`,
    ratio: healthRatio, bench: HEALTH_BENCH,
    score: (i) => Math.min(1, healthRatio[i] / HEALTH_BENCH),
  },
  {
    sector: 'EDU', id: 'edu_reach', subsector: 'Basic education', name: 'School reach', kind: 'reach',
    what: 'People with a school within a 30-minute walk along the roads at 5 km/h; distance to school lowers attendance and learning beyond about half an hour on foot (docs/access-literature-review.md)',
    score: (i) => ok(u16(school[i]), 30),
  },
  {
    sector: 'EDU', id: 'edu_university', subsector: 'Higher education', name: 'University or college reach', kind: 'reach',
    what: 'People with a university or college within 60 minutes by road and ferry',
    score: (i) => ok(u16(university[i]), 60),
  },
  {
    sector: 'EDU', id: 'edu_avail', subsector: 'Basic education', name: 'School facility availability', kind: 'ratio',
    what: `Schools per 10,000 people within 30 minutes (E2SFCA, Gaussian decay), against the national ratio of mapped schools to people (${SCHOOL_BENCH.toFixed(2)} per 10,000)`,
    ratio: schoolRatio, bench: SCHOOL_BENCH,
    score: (i) => Math.min(1, schoolRatio[i] / SCHOOL_BENCH),
  },
  {
    sector: 'TRN', id: 'trn_rai', subsector: 'Road', name: 'Rural Access Index', kind: 'reach', ruralOnly: true,
    what: 'Rural people within 2 km of an all-season road (SDG 9.1.1); rural cells have fewer than 300 people per km²',
    score: (i) => ok(roadKm[i], 2),
  },
  {
    sector: 'TRN', id: 'trn_terminal', subsector: 'Road', name: 'Bus terminal reach', kind: 'reach',
    what: 'People with a bus terminal within 30 minutes by road',
    score: (i) => ok(terminals[i], 30),
  },
  {
    sector: 'TRN', id: 'trn_port', subsector: 'Sea', name: 'Seaport reach', kind: 'reach',
    what: 'People with a port or ferry terminal within 60 minutes by road and ferry',
    score: (i) => ok(u16(port[i]), 60),
  },
  {
    sector: 'TRN', id: 'trn_airport', subsector: 'Air', name: 'Airport reach', kind: 'reach',
    what: 'People with an airport with scheduled passenger flights within 2 hours by road and ferry (45 of the 197 mapped aerodromes; scripts/scheduled-airports.mjs)',
    score: (i) => ok(u16(airport[i]), 120),
  },
  {
    sector: 'ENR', id: 'enr_grid', name: 'Grid and service area coverage', kind: 'reach',
    what: 'People within 5 km in a straight line of the distribution grid as gridfinder predicts it from night lights and roads (with the mapped lines), or within 10 km of a 69 kV or higher line or a substation',
    score: (i) => (gridfinderKm[i] <= 5 || Math.min(gridLine[i], substation[i]) <= 10 ? 1 : 0),
  },
  {
    sector: 'ENR', id: 'enr_household', name: 'Household electrification', kind: 'reach',
    what: 'Estimated share of people electrified: the mean, over the settled 30 m pixels of each cell, of the probability that a settlement is electrified given its night lights (High Resolution Electricity Access, 2020); dim or intermittent light reads as unlit, so it understates use of small solar systems',
    score: (i) => (electrified[i] === 255 ? 0 : electrified[i] / 100),
  },
  {
    sector: 'WTR', id: 'wtr_premises', name: 'Water on premises', kind: 'reach',
    what: "Modelled share of people whose drinking water is accessible on their premises, the nearest published measure of a household connection; by province, 2020, from household surveys and geospatial covariates (Greenwood et al. 2024, Science)",
    score: (i) => waterPremises[i],
  },
  {
    sector: 'WTR', id: 'wtr_safe', name: 'Safely managed drinking water', kind: 'reach',
    what: 'Modelled share of people using safely managed drinking water (SDG 6.1.1: an improved source on premises, available when needed and free of E. coli); by province, 2020 (Greenwood et al. 2024, Science)',
    score: (i) => waterSafe[i],
  },
  {
    sector: 'ICT', id: 'ict_mobile', name: 'Mobile coverage', kind: 'reach',
    what: 'People in a cell where mobile speed tests were run, in it or the cells around it (Ookla, 2024 Q4), or within 5 km of a mapped telecom tower',
    score: (i) => (mobileTests[i] > 0 || telecom[i] <= 5 ? 1 : 0),
  },
  {
    sector: 'ICT', id: 'ict_internet', name: 'Internet availability', kind: 'reach',
    what: `People where fixed and mobile speed tests in the cell and the cells around it average ${INTERNET_MBPS} Mbps download or more (Ookla, 2024 Q4); no tests counts as no service, which understates thinly peopled places`,
    score: (i) => (internetMbps[i] >= INTERNET_MBPS ? 1 : 0),
  },
  {
    sector: 'SWM', id: 'swm_collection', name: 'Waste collection reach', kind: 'reach',
    what: 'People with a materials recovery facility or transfer station within 30 minutes by road (RA 9003 asks for one per barangay or cluster)',
    score: (i) => ok(collection[i], 30),
  },
  {
    sector: 'SWM', id: 'swm_disposal', name: 'Disposal facility access', kind: 'reach',
    what: 'People with a landfill within 60 minutes by road',
    score: (i) => ok(landfill[i], 60),
  },
]
const MEASURED = INDICATORS.filter((x) => x.kind !== 'gap')
const SECTOR_KEYS = ['ENR', 'WTR', 'ICT', 'TRN', 'EDU', 'HLT', 'SWM']

// Per cell scores, 0-100
const scores = Object.fromEntries(MEASURED.map((x) => [x.id, Uint8Array.from({ length: M }, (_, i) => Math.round(x.score(i) * 100))]))

// ---------------------------------------------------------------------------------------------
// Sums over areas, weighted by people (the RAI over rural people only)

function summarise(test) {
  let P = 0
  let PR = 0
  const sum = Object.fromEntries(MEASURED.map((x) => [x.id, 0]))
  const ratio = { hlt_avail: 0, edu_avail: 0 }
  for (let i = 0; i < M; i++) {
    if (!test(i)) continue
    const p = POP.pop[i]
    P += p
    if (rural[i]) PR += p
    for (const x of MEASURED) if (!x.ruralOnly || rural[i]) sum[x.id] += (p * scores[x.id][i]) / 100
    ratio.hlt_avail += p * healthRatio[i]
    ratio.edu_avail += p * schoolRatio[i]
  }
  const ind = Object.fromEntries(MEASURED.map((x) => [x.id, (x.ruralOnly ? PR : P) ? Math.round((sum[x.id] / (x.ruralOnly ? PR : P)) * 1000) / 1000 : null]))
  const sectors = Object.fromEntries(
    SECTOR_KEYS.map((s) => {
      const v = MEASURED.filter((x) => x.sector === s).map((x) => ind[x.id]).filter((v) => v !== null)
      return [s, v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1000) / 1000 : null]
    }),
  )
  const vals = Object.values(sectors).filter((v) => v !== null)
  return {
    people: Math.round(P),
    rural: Math.round(PR),
    indicators: ind,
    ratios: { hlt_avail: P ? Math.round((ratio.hlt_avail / P) * 100) / 100 : 0, edu_avail: P ? Math.round((ratio.edu_avail / P) * 100) / 100 : 0 },
    sectors,
    overall: Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 1000) / 1000,
  }
}

const national = summarise(() => true)
const regions = Object.fromEntries(POP.regions.map((code, r) => [code, summarise((i) => POP.r[i] === r)]))
const provinceRows = provinces.map((p, k) => ({ ...p, ...summarise((i) => prov[i] === k) }))

// ---------------------------------------------------------------------------------------------
// Sensitivity (docs/access-literature-review.md): how the figures move with the choices the
// literature leaves open. Only for today's figures, not the yearly series.

const SENS = INFRA === 'public/infra' && process.env.SENSITIVITY !== '0'
const rankOf = (vals) => {
  const order = Object.keys(vals).sort((a, b) => vals[b] - vals[a])
  return Object.fromEntries(order.map((c, k) => [c, k + 1]))
}
const overallRank = rankOf(Object.fromEntries(Object.entries(regions).map(([c, r]) => [c, r.overall])))
let sensitivity = null
if (SENS) {
  // 1. The health catchment: E2SFCA at 30 and 90 minutes as well as 60
  const catchment = {}
  for (const d0 of [30, 60, 90]) {
    const R = d0 === 60 ? healthRatio : e2sfca(L.health, d0)
    const share = (test) => {
      let p = 0
      let s = 0
      for (let i = 0; i < M; i++)
        if (test(i)) {
          p += POP.pop[i]
          s += POP.pop[i] * Math.min(1, R[i] / HEALTH_BENCH)
        }
      return p ? Math.round((s / p) * 1000) / 1000 : null
    }
    const regionVals = Object.fromEntries(POP.regions.map((code, r) => [code, share((i) => POP.r[i] === r)]))
    // The overall score with this catchment: swap the indicator into each region's health sector
    const overall = Object.fromEntries(
      Object.entries(regions).map(([c, a]) => {
        const hlt = (a.indicators.hlt_reach + regionVals[c]) / 2
        const vals = Object.entries(a.sectors).filter(([k, v]) => v !== null).map(([k, v]) => (k === 'HLT' ? hlt : v))
        return [c, vals.reduce((x, y) => x + y, 0) / vals.length]
      }),
    )
    const rk = rankOf(overall)
    catchment[d0] = {
      national: share(() => true),
      regions: regionVals,
      maxRankShift: Math.max(...Object.keys(rk).map((c) => Math.abs(rk[c] - overallRank[c]))),
    }
  }
  // 2. The weights: the regions' overall rank under 5,000 random sets of sector weights (flat
  // Dirichlet, every set of weights equally likely), and with each indicator weighted equally
  // instead of each sector
  let seed = 12345
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  const codes = Object.keys(regions)
  const ranks = Object.fromEntries(codes.map((c) => [c, []]))
  for (let n = 0; n < 5000; n++) {
    const w = SECTOR_KEYS.map(() => -Math.log(1 - rand()))
    const sw = w.reduce((a, b) => a + b, 0)
    const score = Object.fromEntries(
      codes.map((c) => {
        let s = 0
        let ws = 0
        SECTOR_KEYS.forEach((k, j) => {
          const v = regions[c].sectors[k]
          if (v !== null) {
            s += (w[j] / sw) * v
            ws += w[j] / sw
          }
        })
        return [c, s / ws]
      }),
    )
    const rk = rankOf(score)
    for (const c of codes) ranks[c].push(rk[c])
  }
  const q = (a, f) => a.slice().sort((x, y) => x - y)[Math.floor(f * (a.length - 1))]
  const byIndicator = rankOf(
    Object.fromEntries(
      codes.map((c) => {
        const v = Object.values(regions[c].indicators).filter((x) => x !== null)
        return [c, v.reduce((a, b) => a + b, 0) / v.length]
      }),
    ),
  )
  sensitivity = {
    catchment,
    weights: {
      draws: 5000,
      regions: Object.fromEntries(codes.map((c) => [c, { rank: overallRank[c], p5: q(ranks[c], 0.05), median: q(ranks[c], 0.5), p95: q(ranks[c], 0.95), byIndicator: byIndicator[c] }])),
    },
  }
  console.log('\nhealth availability by catchment: ' + [30, 60, 90].map((d) => `${d} min ${(catchment[d].national * 100).toFixed(1)}% (rank shift up to ${catchment[d].maxRankShift})`).join(', '))
  console.log('rank under random sector weights (5th to 95th percentile):')
  for (const c of codes.sort((a, b) => overallRank[a] - overallRank[b])) {
    const r = sensitivity.weights.regions[c]
    console.log(`  ${c.padEnd(6)} ${String(r.rank).padStart(2)}  ${r.p5}–${r.p95}  by indicator ${r.byIndicator}`)
  }
}

const meta = {
  built: new Date().toISOString().slice(0, 10),
  method: 'docs/access-methods.md',
  cells: M,
  ruralDensity: RURAL_DENSITY,
  benchmarks: { hlt_avail: HEALTH_BENCH, edu_avail: Math.round(SCHOOL_BENCH * 100) / 100 },
  facilities: Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.length])),
  indicators: INDICATORS.map(({ sector, id, subsector, name, kind, what, ruralOnly, bench }) => ({ sector, id, ...(subsector ? { subsector } : {}), name, kind, what, ...(ruralOnly ? { ruralOnly } : {}), ...(bench ? { bench: Math.round(bench * 100) / 100 } : {}) })),
  sectorScore: 'The mean of the sector’s measured indicators; a sector with one indicator not measured rests on the other.',
  ...(sensitivity ? { sensitivity } : {}),
  // The yearly series' electrification (build-sector-extra.mjs on Black Marble lights within LIT_KM)
  ...(/^NASA Black Marble/.test(EXTRA.sources?.electrified ?? '') ? { electrification: { source: 'NASA Black Marble VNP46A4 yearly night lights with WorldPop people', km: Number(EXTRA.sources.electrified.match(/within ([\d.]+) km/)[1]) } } : {}),
}
writeFileSync(INFRA === 'public/infra' ? 'src/data/sector-access-summary.json' : `${INFRA}/sector-access-summary.json`, JSON.stringify({ meta, national, regions, provinces: provinceRows }, null, 1))

const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
const ratio16 = (a) => Uint16Array.from(a, (v) => Math.min(65535, Math.round(v * 100)))
writeFileSync(
  `${INFRA}/sector-access.json`,
  JSON.stringify({
    unit: 'score 0-100 per cell; ratios per 10,000 people x 100',
    indicators: MEASURED.map((x) => x.id),
    scores: Object.fromEntries(MEASURED.map((x) => [x.id, b64(scores[x.id])])),
    ratios: { hlt_avail: b64(ratio16(healthRatio)), edu_avail: b64(ratio16(schoolRatio)) },
    province: b64(prov),
    provinces: provinces.map((p) => p.slug),
  }),
)

const pct = (v) => (v === null ? '  —  ' : `${(v * 100).toFixed(1).padStart(5)}%`)
console.log(`\nNational, ${(national.people / 1e6).toFixed(1)} M people`)
for (const x of MEASURED) console.log(`  ${x.name.padEnd(34)} ${pct(national.indicators[x.id])}`)
console.log(`  health ratio ${national.ratios.hlt_avail} per 10,000; school ratio ${national.ratios.edu_avail}`)
console.log('\nregion  ' + SECTOR_KEYS.map((s) => s.padStart(6)).join(' ') + '  overall')
for (const [code, r] of Object.entries(regions)) console.log(code.padEnd(7) + SECTOR_KEYS.map((s) => pct(r.sectors[s])).join(' ') + ' ' + pct(r.overall))
