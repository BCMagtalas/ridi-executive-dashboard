import type { FeatureCollection } from 'geojson'
import { PointIndex, loadLineIndex, loadPoints, loadPopulation, type Population } from './infraData'

/*
 * Access analysis: straight-line distance, or travel time by road and ferry, from every
 * populated grid cell to the nearest facility of a kind, and who lives beyond a threshold.
 * Travel times are computed ahead by scripts/build-travel.mjs.
 */

/** How access is measured: straight-line km, or minutes by road and ferry */
export type Measure = 'km' | 'min'

export interface AccessTarget {
  id: string
  label: string
  /** lower-case, for running text */
  short: string
  layers: string[]
  /** default threshold in km */
  km: number
  /** default threshold in minutes, for targets with travel times */
  min?: number
  /** measured to the nearest point on these lines instead of to point facilities */
  line?: { layer: string; minKv: number }
  /** only features of these kinds count */
  kinds?: string[]
  /** distance to the nearest all-season road, from the travel build */
  road?: boolean
}

export const ACCESS_TARGETS: AccessTarget[] = [
  { id: 'hospitals', label: 'Hospital', short: 'a hospital', layers: ['hospitals'], km: 10, min: 30 },
  { id: 'health', label: 'Hospital or clinic', short: 'a hospital or clinic', layers: ['hospitals', 'health_centres'], km: 5, min: 20 },
  { id: 'schools', label: 'School', short: 'a school', layers: ['schools'], km: 3, min: 15 },
  { id: 'universities', label: 'University or college', short: 'a university or college', layers: ['universities'], km: 20, min: 60 },
  { id: 'ports', label: 'Port or ferry terminal', short: 'a port', layers: ['ports'], km: 20, min: 60 },
  { id: 'airports', label: 'Airport', short: 'an airport', layers: ['airports'], km: 50, min: 120 },
  { id: 'town_centres', label: 'Town or city hall', short: 'a town or city hall', layers: ['town_halls'], km: 10, min: 30, kinds: ['Municipal hall', 'City hall', 'Provincial capitol'] },
  { id: 'fire_stations', label: 'Fire station', short: 'a fire station', layers: ['fire_stations'], km: 10, min: 15 },
  { id: 'road', label: 'All-season road', short: 'an all-season road', layers: ['roads', 'secondary_roads', 'local_roads'], km: 2, road: true },
  { id: 'substations', label: 'Substation', short: 'a substation', layers: ['substations'], km: 20 },
  { id: 'grid', label: 'Power line, 69 kV+', short: 'a transmission line', layers: ['power_lines'], km: 10, line: { layer: 'power_lines', minKv: 69 } },
  { id: 'grid230', label: 'Power line, 230 kV+', short: 'a 230 kV or higher line', layers: ['power_lines'], km: 20, line: { layer: 'power_lines', minKv: 230 } },
  { id: 'grid500', label: 'Power line, 500 kV', short: 'a 500 kV line', layers: ['power_lines'], km: 50, line: { layer: 'power_lines', minKv: 500 } },
  { id: 'water_works', label: 'Water treatment', short: 'water treatment', layers: ['water_works'], km: 25 },
  { id: 'telecom', label: 'Telecom tower', short: 'a telecom tower', layers: ['telecom'], km: 10 },
]

export const THRESHOLDS = [1, 2, 3, 5, 10, 15, 20, 30, 50, 100]
export const MINUTES = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240]
export const thresholdsFor = (m: Measure) => (m === 'min' ? MINUTES : THRESHOLDS)
export const defaultThreshold = (t: AccessTarget, m: Measure) => (m === 'min' ? (t.min ?? 30) : t.km)
export const targetsFor = (m: Measure) => ACCESS_TARGETS.filter((t) => m === 'km' || t.min)
/** Farther than any travel time counted: no mapped road or ferry route reaches */
export const NO_ROUTE = 9999

export function fmtMin(m: number) {
  if (!Number.isFinite(m) || m >= NO_ROUTE) return 'no route'
  if (m < 60) return `${Math.round(m)} min`
  const h = Math.floor(m / 60)
  const r = Math.round(m - h * 60)
  return r ? `${h} h ${r} min` : `${h} h`
}
/** A distance or time in its unit */
export const fmtDist = (v: number, m: Measure) => (m === 'min' ? fmtMin(v) : fmtKm(v))

/** The target's label for running text: lower case, keeping kV */
export const targetNoun = (t: AccessTarget) => t.label.toLowerCase().replace(/kv/g, 'kV')

export const accessTarget = (id: string) => ACCESS_TARGETS.find((t) => t.id === id) ?? ACCESS_TARGETS[0]

/** Distance classes as multiples of the threshold, light (close) to dark (far) */
export const ACCESS_CLASSES = [
  { max: 0.5, color: '#f1eef4', label: (t: number, m: Measure = 'km') => `Under ${fmtDist(t / 2, m)}` },
  { max: 1, color: '#d9cfe2', label: (t: number, m: Measure = 'km') => range(t / 2, t, m) },
  { max: 2, color: '#b58fb8', label: (t: number, m: Measure = 'km') => range(t, t * 2, m) },
  { max: 4, color: '#8c4f8a', label: (t: number, m: Measure = 'km') => range(t * 2, t * 4, m) },
  { max: Infinity, color: '#5a2257', label: (t: number, m: Measure = 'km') => `Over ${fmtDist(t * 4, m)}` },
]
/** Cells no mapped road or ferry route reaches, in travel-time mode */
export const NO_ROUTE_COLOR = '#2b2b33'

const range = (a: number, b: number, m: Measure) =>
  m === 'min' && a < 60 && b <= 60 ? `${Math.round(a)}–${Math.round(b)} min` : `${fmtDist(a, m).replace(/ km$/, '')}–${fmtDist(b, m)}`

const nf = new Intl.NumberFormat('en-US')
/** People, rounded to the hundred above 10,000 and to two decimals of a million above that */
export const fmtPeople = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} million` : n >= 1e4 ? nf.format(Math.round(n / 100) * 100) : nf.format(Math.round(n)))

export function fmtKm(d: number) {
  if (!Number.isFinite(d)) return '—'
  if (d < 10) return `${Number(d.toFixed(1))} km`
  return `${Math.round(d)} km`
}

export interface Access {
  target: AccessTarget
  measure: Measure
  pop: Population
  /** km, or minutes, from each grid cell to the nearest facility; NO_ROUTE when none is reached */
  dist: Float32Array
  /** values above this are left out of averages (and count as beyond every threshold) */
  cap: number
  h3: typeof import('h3-js')
}

interface Travel {
  cap: number
  walk: number
  ferry: number
  ferryWait: number
  speeds: Record<string, number>
  counts: Record<string, number>
  targets: Record<string, string>
  road: string
}
let travelPromise: Promise<Travel> | null = null
/** The travel times from scripts/build-travel.mjs, fetched once */
export function loadTravel(): Promise<Travel> {
  travelPromise ??= fetch(`${import.meta.env.BASE_URL}infra/travel.json`).then((r) => {
    if (!r.ok) throw new Error(`travel: ${r.status}`)
    return r.json()
  })
  return travelPromise
}
const decode = (b64: string) => {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Uint16Array(bytes.buffer)
}

const distCache = new Map<string, Promise<Access>>()

/** Distances (or travel times) for one target, computed once and cached */
export function computeAccess(targetId: string, measure: Measure = 'km'): Promise<Access> {
  const target = accessTarget(targetId)
  if (measure === 'min' && !target.min) measure = 'km'
  const key = `${targetId}|${measure}`
  let p = distCache.get(key)
  if (!p && (measure === 'min' || target.road)) {
    p = Promise.all([loadPopulation(), loadTravel(), import('h3-js')]).then(([pop, travel, h3]) => {
      const raw = decode(measure === 'min' ? travel.targets[target.id] : travel.road)
      const dist = new Float32Array(raw.length)
      // Minutes as stored; road distance in tenths of a km; 65535 for none reached
      for (let i = 0; i < raw.length; i++) dist[i] = raw[i] === 65535 ? NO_ROUTE : measure === 'min' ? raw[i] : raw[i] / 10
      return { target, measure, pop, dist, cap: measure === 'min' ? travel.cap : 600, h3 }
    })
    distCache.set(key, p)
  }
  if (!p) {
    const points = (id: string) =>
      loadPoints(id).then((L) => {
        if (!target.kinds) return L
        const keep = L.features.map((f, i) => (target.kinds!.includes(String(f.properties?.kind)) ? i : -1)).filter((i) => i >= 0)
        return { ...L, index: new PointIndex(keep.map((i) => L.index.lon[i]), keep.map((i) => L.index.lat[i])) }
      })
    p = Promise.all([loadPopulation(), target.line ? loadLineIndex(target.line.layer, target.line.minKv).then((index) => [{ index }]) : Promise.all(target.layers.map(points)), import('h3-js')]).then(([pop, layers, h3]) => {
      const n = pop.pop.length
      const dist = new Float32Array(n)
      const { lon, lat } = pop.index
      for (let i = 0; i < n; i++) {
        let d = Infinity
        for (const L of layers) {
          if (!L.index.size) continue
          const r = L.index.nearest(lon[i], lat[i], 600)
          if (r.d < d) d = r.d
        }
        dist[i] = d
      }
      return { target, measure: 'km' as Measure, pop, dist, cap: 600, h3 }
    })
    distCache.set(key, p)
  }
  return p
}

export interface RegionAccess {
  code: string
  people: number
  beyond: number
  share: number
  /** population-weighted mean distance, over people a route reaches */
  mean: number
  /** people no mapped road or ferry route reaches (travel time only) */
  noRoute: number
}

/** People beyond the threshold, per region and nationally */
export function summarise(a: Access, threshold: number) {
  const { pop, dist } = a
  const k = pop.regions.length
  // Means leave out cells no route reaches; they count as beyond the threshold
  const reached = new Float64Array(k)
  const none = new Float64Array(k)
  const people = new Float64Array(k)
  const beyond = new Float64Array(k)
  const pd = new Float64Array(k)
  for (let i = 0; i < dist.length; i++) {
    const r = pop.region[i]
    const p = pop.pop[i]
    const d = dist[i]
    people[r] += p
    if (d <= a.cap) {
      pd[r] += p * d
      reached[r] += p
    }
    if (d > threshold) beyond[r] += p
    if (d >= NO_ROUTE) none[r] += p
  }
  const regions: RegionAccess[] = pop.regions.map((code, r) => ({
    code,
    people: people[r],
    beyond: beyond[r],
    share: people[r] ? beyond[r] / people[r] : 0,
    mean: reached[r] ? pd[r] / reached[r] : 0,
    noRoute: none[r],
  }))
  const P = people.reduce((s, v) => s + v, 0)
  const B = beyond.reduce((s, v) => s + v, 0)
  const RP = reached.reduce((s, v) => s + v, 0)
  const national = { people: P, beyond: B, share: P ? B / P : 0, mean: RP ? pd.reduce((s, v) => s + v, 0) / RP : 0, noRoute: none.reduce((s, v) => s + v, 0) }
  return { regions, national }
}

/**
 * Lorenz curve of distance over people in one region (or all when code is null):
 * people sorted nearest first, against their cumulative share of total person-km.
 * Gini 0 means everyone is equally far; near 1, a few people carry all the distance.
 */
export function equity(a: Access, code: string | null) {
  const { pop, dist } = a
  const r = code ? pop.regions.indexOf(code) : -1
  const idx: number[] = []
  for (let i = 0; i < dist.length; i++) if (r < 0 || pop.region[i] === r) idx.push(i)
  idx.sort((x, y) => dist[x] - dist[y])
  let P = 0
  let D = 0
  for (const i of idx) {
    P += pop.pop[i]
    D += pop.pop[i] * Math.min(dist[i], a.cap)
  }
  if (!P || !D) return { gini: 0, curve: [[0, 0], [1, 1]] as [number, number][], nearFifth: 0, farFifth: 0 }
  const curve: [number, number][] = [[0, 0]]
  let cp = 0
  let cd = 0
  let area = 0
  let nearD = 0
  let nearP = 0
  let farD = 0
  let farP = 0
  let nextMark = 0.01
  for (const i of idx) {
    const p = pop.pop[i]
    const d = Math.min(dist[i], a.cap)
    const x0 = cp / P
    const y0 = cd / D
    cp += p
    cd += p * d
    const x1 = cp / P
    const y1 = cd / D
    area += (x1 - x0) * (y0 + y1)
    if (x0 < 0.2) {
      nearD += p * d
      nearP += p
    }
    if (x1 > 0.8) {
      farD += p * d
      farP += p
    }
    if (x1 >= nextMark || x1 === 1) {
      curve.push([x1, y1])
      nextMark = x1 + 0.01
    }
  }
  return { gini: Math.max(0, 1 - area), curve, nearFifth: nearP ? nearD / nearP : 0, farFifth: farP ? farD / farP : 0 }
}

export interface Gap {
  key: string
  people: number
  lon: number
  lat: number
  /** farthest distance in the cluster */
  far: number
  /** population-weighted mean distance in the cluster */
  mean: number
  region: string
}

/** Underserved people grouped into H3 resolution-5 areas (about 250 km²), largest first */
export function gaps(a: Access, threshold: number, code: string | null, limit = 5): Gap[] {
  const { pop, dist, h3 } = a
  const r = code ? pop.regions.indexOf(code) : -1
  const groups = new Map<string, { people: number; lon: number; lat: number; far: number; pd: number; region: number }>()
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] <= threshold || (r >= 0 && pop.region[i] !== r)) continue
    const k = h3.cellToParent(pop.h3[i], 5)
    let g = groups.get(k)
    if (!g) groups.set(k, (g = { people: 0, lon: 0, lat: 0, far: 0, pd: 0, region: pop.region[i] }))
    const p = pop.pop[i]
    g.people += p
    g.lon += p * pop.index.lon[i]
    g.lat += p * pop.index.lat[i]
    g.pd += p * Math.min(dist[i], a.cap)
    g.far = Math.max(g.far, dist[i])
  }
  return [...groups.entries()]
    .filter(([, g]) => g.people > 0)
    .sort((x, y) => y[1].people - x[1].people)
    .slice(0, limit)
    .map(([key, g]) => ({
      key,
      people: g.people,
      lon: g.lon / g.people,
      lat: g.lat / g.people,
      far: g.far,
      mean: g.pd / g.people,
      region: pop.regions[g.region],
    }))
}

let hexCache: Promise<number[][][]> | null = null

/** Hexagon rings of the population grid, built once */
async function hexRings(pop: Population) {
  hexCache ??= import('h3-js').then((h3) =>
    pop.h3.map((h) => {
      const ring = h3.cellToBoundary(h, true)
      ring.push(ring[0])
      return ring
    }),
  )
  return hexCache
}

/** Some grid cells as hexagons, for highlighting */
export async function cellsGeoJSON(pop: Population, cells: Iterable<number>): Promise<FeatureCollection> {
  const rings = await hexRings(pop)
  const features: FeatureCollection['features'] = []
  for (const i of cells) features.push({ type: 'Feature', properties: { p: Math.round(pop.pop[i]) }, geometry: { type: 'Polygon', coordinates: [rings[i]] } })
  return { type: 'FeatureCollection', features }
}

/** The grid as polygons carrying distance (km) and people, for the map */
export async function accessGeoJSON(a: Access): Promise<FeatureCollection> {
  const rings = await hexRings(a.pop)
  return {
    type: 'FeatureCollection',
    features: rings.map((ring, i) => ({
      type: 'Feature',
      properties: { km: a.dist[i] >= NO_ROUTE ? NO_ROUTE : Math.round(Math.min(a.dist[i], a.cap) * 10) / 10, p: Math.round(a.pop.pop[i]), r: a.pop.regions[a.pop.region[i]] },
      geometry: { type: 'Polygon', coordinates: [ring] },
    })),
  }
}

/** MapLibre fill colour: distance classes scaled to the threshold */
export function accessPaint(threshold: number) {
  const stops: unknown[] = []
  ACCESS_CLASSES.slice(0, -1).forEach((c, i) => stops.push(c.max * threshold, ACCESS_CLASSES[i + 1].color))
  return {
    'fill-color': ['case', ['>=', ['get', 'km'], NO_ROUTE], NO_ROUTE_COLOR, ['step', ['get', 'km'], ACCESS_CLASSES[0].color, ...stops]],
    'fill-opacity': 0.82,
  }
}

export interface Site {
  lon: number
  lat: number
  /** people this site brings inside the threshold, after the sites before it */
  people: number
  region: string
}

/**
 * Where k new facilities would bring the most people inside the threshold:
 * greedy maximal coverage, the standard location-allocation heuristic (within
 * 1 − 1/e of the best possible set). Candidate sites are the populated cells now
 * beyond the threshold in the region, thinned to the most populous cell per H3
 * area when there are many. A site counts everyone it reaches, in any region.
 */
export function suggestSites(a: Access, threshold: number, code: string, k: number): { sites: Site[]; beyond: number } {
  const { pop, dist, h3 } = a
  const r = pop.regions.indexOf(code)
  let beyond = 0
  let cand: number[] = []
  for (let i = 0; i < dist.length; i++)
    if (pop.region[i] === r && dist[i] > threshold) {
      cand.push(i)
      beyond += pop.pop[i]
    }
  const thin = (res: number) => {
    const best = new Map<string, number>()
    for (const i of cand) {
      const key = h3.cellToParent(pop.h3[i], res)
      const j = best.get(key)
      if (j === undefined || pop.pop[i] > pop.pop[j]) best.set(key, i)
    }
    cand = [...best.values()]
  }
  if (cand.length > 2500) thin(6)
  if (cand.length > 2500) thin(5)

  const covered = new Uint8Array(dist.length)
  const reach = new Map<number, number[]>()
  const cover = (c: number) => {
    let list = reach.get(c)
    if (!list) {
      list = pop.index.within(pop.index.lon[c], pop.index.lat[c], threshold).filter((i) => dist[i] > threshold)
      reach.set(c, list)
    }
    return list
  }
  const gain = (c: number) => {
    let g = 0
    for (const i of cover(c)) if (!covered[i]) g += pop.pop[i]
    return g
  }
  // Lazy greedy: a site's gain only falls as others are chosen, so stale gains are upper bounds
  const heap = cand.map((c) => ({ c, g: gain(c), round: 0 })).sort((x, y) => y.g - x.g)
  const sites: Site[] = []
  for (let round = 1; round <= k && heap.length; round++) {
    for (;;) {
      const top = heap[0]
      if (top.round === round) break
      top.g = gain(top.c)
      top.round = round
      heap.sort((x, y) => y.g - x.g)
    }
    const best = heap.shift()!
    if (best.g <= 0) break
    for (const i of cover(best.c)) covered[i] = 1
    sites.push({ lon: pop.index.lon[best.c], lat: pop.index.lat[best.c], people: best.g, region: code })
  }
  return { sites, beyond }
}

/** Kontur grid cells are about 5.16 km² (H3 resolution 7 is 5.16 km² on average) */
const CELL_KM2 = 5.16
/** Rural for the Rural Access Index: fewer than 300 people per km², the urban-cluster floor of the Degree of Urbanisation */
export const RURAL_DENSITY = 300

/**
 * Rural Access Index (SDG 9.1.1): share of rural people within 2 km of an all-season road,
 * for a region (or all when code is null). Needs the all-season road access.
 */
export function ruralAccess(a: Access, code: string | null, km = 2) {
  const { pop, dist } = a
  const r = code ? pop.regions.indexOf(code) : -1
  let rural = 0
  let near = 0
  for (let i = 0; i < dist.length; i++) {
    if (r >= 0 && pop.region[i] !== r) continue
    const p = pop.pop[i]
    if (p / CELL_KM2 >= RURAL_DENSITY) continue
    rural += p
    if (dist[i] <= km) near += p
  }
  return { rural, near, index: rural ? near / rural : 0 }
}
