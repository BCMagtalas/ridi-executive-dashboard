import type { Feature, FeatureCollection, Geometry } from 'geojson'
import { infraUrl } from './infra'

/*
 * Data for the planning tools, loaded once and shared by the map and the analysis.
 * Distances are straight-line (great-circle) kilometres.
 */

const cache = new Map<string, Promise<FeatureCollection>>()

/** One infrastructure layer as GeoJSON, fetched once */
export function loadLayer(id: string): Promise<FeatureCollection> {
  let p = cache.get(id)
  if (!p) {
    p = fetch(infraUrl(id)).then((r) => {
      if (!r.ok) throw new Error(`${id}: ${r.status}`)
      return r.json()
    })
    cache.set(id, p)
  }
  return p
}

const R = 6371.0088
const RAD = Math.PI / 180

/** Great-circle distance in km */
export function km(lon1: number, lat1: number, lon2: number, lat2: number) {
  const dLat = (lat2 - lat1) * RAD
  const dLon = (lon2 - lon1) * RAD
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** Points in a uniform grid of 0.1° buckets, for nearest and within-radius queries */
export class PointIndex {
  readonly lon: Float64Array
  readonly lat: Float64Array
  private buckets = new Map<number, number[]>()
  private static CELL = 0.1
  constructor(lon: ArrayLike<number>, lat: ArrayLike<number>) {
    this.lon = Float64Array.from(lon)
    this.lat = Float64Array.from(lat)
    for (let i = 0; i < this.lon.length; i++) {
      const k = this.key(Math.floor(this.lon[i] / PointIndex.CELL), Math.floor(this.lat[i] / PointIndex.CELL))
      let b = this.buckets.get(k)
      if (!b) this.buckets.set(k, (b = []))
      b.push(i)
    }
  }
  get size() {
    return this.lon.length
  }
  private key(x: number, y: number) {
    return (x + 2000) * 4000 + (y + 1000)
  }
  /** Nearest point and its distance; searches outward ring by ring up to maxKm */
  nearest(lon: number, lat: number, maxKm = 400): { i: number; d: number } {
    const C = PointIndex.CELL
    const cx = Math.floor(lon / C)
    const cy = Math.floor(lat / C)
    let best = -1
    let bestD = Infinity
    const maxRing = Math.ceil(maxKm / (C * 111 * Math.max(0.2, Math.cos(lat * RAD)))) + 1
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let x = cx - ring; x <= cx + ring; x++)
        for (let y = cy - ring; y <= cy + ring; y++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== ring) continue
          const b = this.buckets.get(this.key(x, y))
          if (!b) continue
          for (const i of b) {
            const d = km(lon, lat, this.lon[i], this.lat[i])
            if (d < bestD) {
              bestD = d
              best = i
            }
          }
        }
      // Any point in a farther ring is at least ring * cell-width away
      if (best >= 0 && bestD < ring * C * 111 * Math.cos(lat * RAD)) break
    }
    return { i: best, d: bestD }
  }
  /** Indices of points within r km */
  within(lon: number, lat: number, r: number): number[] {
    const C = PointIndex.CELL
    const dy = Math.ceil(r / 111 / C)
    const dx = Math.ceil(r / (111 * Math.max(0.2, Math.cos(lat * RAD))) / C)
    const cx = Math.floor(lon / C)
    const cy = Math.floor(lat / C)
    const out: number[] = []
    for (let x = cx - dx; x <= cx + dx; x++)
      for (let y = cy - dy; y <= cy + dy; y++) {
        const b = this.buckets.get(this.key(x, y))
        if (b) for (const i of b) if (km(lon, lat, this.lon[i], this.lat[i]) <= r) out.push(i)
      }
    return out
  }
}

export interface PointLayer {
  id: string
  features: Feature<Geometry, Record<string, unknown>>[]
  index: PointIndex
}

const pointCache = new Map<string, Promise<PointLayer>>()

/** A point layer with its spatial index */
export function loadPoints(id: string): Promise<PointLayer> {
  let p = pointCache.get(id)
  if (!p) {
    p = loadLayer(id).then((fc) => {
      const features = fc.features as Feature<Geometry, Record<string, unknown>>[]
      const lon = features.map((f) => (f.geometry as { coordinates: number[] }).coordinates[0])
      const lat = features.map((f) => (f.geometry as { coordinates: number[] }).coordinates[1])
      return { id, features, index: new PointIndex(lon, lat) }
    })
    pointCache.set(id, p)
  }
  return p
}

export interface Population {
  year: number
  res: number
  regions: string[]
  h3: string[]
  pop: Float64Array
  region: Uint8Array
  index: PointIndex
}

let popPromise: Promise<Population> | null = null

/** The population grid: H3 cells with people and region, indexed by cell centre */
export function loadPopulation(): Promise<Population> {
  popPromise ??= Promise.all([fetch(`${import.meta.env.BASE_URL}infra/population.json`).then((r) => r.json()), import('h3-js')]).then(
    ([d, h3]: [{ year: number; res: number; regions: string[]; h3: string[]; pop: number[]; r: number[] }, typeof import('h3-js')]) => {
      const lon = new Float64Array(d.h3.length)
      const lat = new Float64Array(d.h3.length)
      d.h3.forEach((h, i) => {
        const [la, lo] = h3.cellToLatLng(h)
        lon[i] = lo
        lat[i] = la
      })
      return { year: d.year, res: d.res, regions: d.regions, h3: d.h3, pop: Float64Array.from(d.pop), region: Uint8Array.from(d.r), index: new PointIndex(lon, lat) }
    },
  )
  return popPromise
}

/** People within r km of a point, from the grid */
export function peopleWithin(p: Population, lon: number, lat: number, r: number) {
  let n = 0
  for (const i of p.index.within(lon, lat, r)) n += p.pop[i]
  return n
}

/** Hexagon polygons for the population grid, with people per km² */
export async function populationGeoJSON(p: Population): Promise<FeatureCollection> {
  const h3 = await import('h3-js')
  const area = h3.getHexagonAreaAvg(p.res, h3.UNITS.km2)
  return {
    type: 'FeatureCollection',
    features: p.h3.map((h, i) => {
      const ring = h3.cellToBoundary(h, true)
      ring.push(ring[0])
      return { type: 'Feature', properties: { d: p.pop[i] / area, p: p.pop[i] }, geometry: { type: 'Polygon', coordinates: [ring] } }
    }),
  }
}

const lineCache = new Map<string, Promise<PointIndex>>()

/**
 * A line layer as points every half kilometre along its lines, for distance-to-network queries.
 * minKv keeps only lines of at least that voltage; lines with no voltage tag count when minKv is 69 or less.
 */
export function loadLineIndex(id: string, minKv = 0): Promise<PointIndex> {
  const key = `${id}|${minKv}`
  let p = lineCache.get(key)
  if (!p) {
    p = loadLayer(id).then((fc) => {
      const lon: number[] = []
      const lat: number[] = []
      const add = (line: number[][]) => {
        for (let i = 0; i < line.length; i++) {
          const [x, y] = line[i]
          lon.push(x)
          lat.push(y)
          if (i + 1 < line.length) {
            const [x2, y2] = line[i + 1]
            const steps = Math.floor(km(x, y, x2, y2) / 0.5)
            for (let s = 1; s <= steps; s++) {
              lon.push(x + ((x2 - x) * s) / (steps + 1))
              lat.push(y + ((y2 - y) * s) / (steps + 1))
            }
          }
        }
      }
      for (const f of fc.features) {
        const kv = Number(f.properties?.kv)
        if (minKv && (kv ? kv < minKv : minKv > 69)) continue
        const g = f.geometry
        if (g.type === 'LineString') add(g.coordinates)
        else if (g.type === 'MultiLineString') g.coordinates.forEach(add)
      }
      return new PointIndex(lon, lat)
    })
    lineCache.set(key, p)
  }
  return p
}

/** The region a point falls in, from the nearest populated grid cell (null far out at sea) */
export function regionAt(p: Population, lon: number, lat: number): string | null {
  const r = p.index.nearest(lon, lat, 15)
  return r.i >= 0 ? p.regions[p.region[r.i]] : null
}
