import data from '../data/dpwh-assets.json'

/*
 * National roads and bridges per region over the years (DPWH Atlas write-ups; scripts/prep-dpwh-assets.mjs):
 * road length by surface type for 2020 to 2023, bridges by type for 2007, 2022 and 2023. Per region as each year
 * had them: BARMM from 2022, Negros inside VI and VII. A reference beside transport, not scored.
 */

export interface RoadSurface {
  concrete: number
  asphalt: number
  gravel: number
  earth: number
  total: number
}
export interface BridgeStock {
  number: number
  metres: number
  temporary: number
  concrete: number
  steel: number
  bailey: number
  timber: number
}
interface Years<T> {
  what: string
  notes: string
  years: Record<string, { national: T; regions: Record<string, T> }>
}

const D = data as unknown as { source: string; roads: Years<RoadSurface>; bridges: Years<BridgeStock> }
export const DPWH_ASSETS = D
export const ROAD_YEARS = Object.keys(D.roads.years).map(Number).sort((a, b) => a - b)
export const BRIDGE_YEARS = Object.keys(D.bridges.years).map(Number).sort((a, b) => a - b)
/** A region's (or, code null, the country's) roads in a year; null where the region had no row */
export const roadsIn = (code: string | null, y: number) => (code ? (D.roads.years[y].regions[code] ?? null) : { ...D.roads.years[y].national, total: Object.values(D.roads.years[y].regions).reduce((a, r) => a + r.total, 0) })
export const bridgesIn = (code: string | null, y: number) => (code ? (D.bridges.years[y].regions[code] ?? null) : D.bridges.years[y].national)
/** Paved share: concrete and asphalt over all surfaces */
export const pavedShare = (r: Pick<RoadSurface, 'concrete' | 'asphalt' | 'total'>) => (r.concrete + r.asphalt) / r.total
/** Paved share to one decimal, never shown as 100% while any unpaved road is left */
export const pavedPct = (r: Pick<RoadSurface, 'concrete' | 'asphalt' | 'total'>) => {
  const v = Math.round(pavedShare(r) * 1000) / 10
  return `${(r.concrete + r.asphalt >= r.total ? 100 : Math.min(v, 99.9)).toFixed(1)}%`
}
