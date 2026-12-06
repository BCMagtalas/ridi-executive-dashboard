import type { FeatureCollection } from 'geojson'
import { loadLayer } from './infraData'

/*
 * Bridge criticality (scripts/build-bridges.mjs): for each bridge on the bridges layer, the people
 * whose fastest route to the nearest hospital or town centre crosses it, and the detour a trip
 * across it takes if it closes.
 */

export type BridgeTarget = 'hospitals' | 'town_centres'
export const BRIDGE_TARGETS: { value: BridgeTarget; label: string; noun: string }[] = [
  { value: 'hospitals', label: 'Hospital trips', noun: 'hospital' },
  { value: 'town_centres', label: 'Town centre trips', noun: 'town or city hall' },
]

export interface Bridge {
  i: number
  name: string | null
  kind: string
  /** Deck length, m */
  m: number
  r: string
  lon: number
  lat: number
  people: Record<BridgeTarget, number>
  /** Extra minutes across it if closed; -1 no other route within the cap; null not on the network */
  detour: number | null
}

export interface BridgeData {
  list: Bridge[]
  detourCap: number
}

let cached: Promise<BridgeData> | null = null
export function loadBridges(): Promise<BridgeData> {
  cached ??= Promise.all([
    loadLayer('bridges'),
    fetch(`${import.meta.env.BASE_URL}infra/bridges-critical.json`).then((r) => {
      if (!r.ok) throw new Error(`bridges-critical: ${r.status}`)
      return r.json() as Promise<{ detourCap: number; people: Record<BridgeTarget, number[]>; detour: (number | null)[] }>
    }),
  ]).then(([fc, c]) => ({
    detourCap: c.detourCap,
    list: fc.features.map((f, i) => {
      const p = f.properties ?? {}
      const [lon, lat] = f.geometry.type === 'Point' ? f.geometry.coordinates : [0, 0]
      return {
        i,
        name: (p.name as string | undefined) ?? null,
        kind: String(p.kind ?? ''),
        m: Number(p.m ?? 0),
        r: String(p.r ?? ''),
        lon,
        lat,
        people: { hospitals: c.people.hospitals[i] ?? 0, town_centres: c.people.town_centres[i] ?? 0 },
        detour: c.detour[i] ?? null,
      }
    }),
  }))
  return cached
}

/** The bridge at a point of the bridges layer */
export const bridgeAt = (data: BridgeData, lon: number, lat: number) =>
  data.list.find((b) => Math.abs(b.lon - lon) < 2e-5 && Math.abs(b.lat - lat) < 2e-5) ?? null

/** Detour minutes counted for a closed bridge with no other route: the cap */
export const detourOf = (b: Bridge, cap: number) => (b.detour === null ? 0 : b.detour < 0 ? cap : b.detour)

/** Person-minutes lost if the bridge closes, at most: people routed over it times its detour */
export const bridgeScore = (b: Bridge, t: BridgeTarget, cap: number) => b.people[t] * detourOf(b, cap)

export const fmtDetour = (d: number | null, cap: number) =>
  d === null ? 'Not on the network' : d < 0 ? `No other route within ${cap / 60} h` : d < 1 ? 'Under a minute' : d < 60 ? `${d} min` : `${Math.floor(d / 60)} h ${d % 60 ? `${d % 60} min` : ''}`.trim()

/** Detour classes for the map, shortest first */
export const DETOUR_CLASSES = [
  { max: 10, color: '#f2c9a9', label: 'Under 10 min' },
  { max: 30, color: '#e3916a', label: '10 to 30 min' },
  { max: 60, color: '#c75a3c', label: '30 min to 1 h' },
  { max: Infinity, color: '#952f25', label: 'Over 1 h' },
]
export const CUT_COLOR = '#2b2b33'

export function rankBridges(data: BridgeData, t: BridgeTarget, code: string | null, limit = 15) {
  return data.list
    .filter((b) => (!code || b.r === code) && b.people[t] > 0 && b.detour !== null)
    .map((b) => ({ b, score: bridgeScore(b, t, data.detourCap) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
}

export interface BridgeSummary {
  bridges: number
  /** Bridges on someone's fastest route */
  used: number
  /** Of those, with no other route within the cap */
  cuts: number
  /** Of those, with a detour of an hour or more */
  long: number
  /** Person-hours lost if every used bridge closed in turn, summed: a measure of exposure */
  personHours: number
}

export function summariseBridges(data: BridgeData, t: BridgeTarget, code: string | null): BridgeSummary {
  const s: BridgeSummary = { bridges: 0, used: 0, cuts: 0, long: 0, personHours: 0 }
  for (const b of data.list) {
    if (code && b.r !== code) continue
    s.bridges++
    if (!b.people[t] || b.detour === null) continue
    s.used++
    if (b.detour < 0) s.cuts++
    else if (b.detour >= 60) s.long++
    s.personHours += bridgeScore(b, t, data.detourCap) / 60
  }
  return s
}

/** Bridges carrying someone's route, as map points with people (p), detour (d, -1 none) and score */
export function bridgesGeoJSON(data: BridgeData, t: BridgeTarget): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: data.list
      .filter((b) => b.people[t] > 0 && b.detour !== null)
      .sort((x, y) => bridgeScore(x, t, data.detourCap) - bridgeScore(y, t, data.detourCap))
      .map((b) => ({
        type: 'Feature',
        properties: { name: b.name ?? '', r: b.r, m: b.m, p: b.people[t], d: b.detour },
        geometry: { type: 'Point', coordinates: [b.lon, b.lat] },
      })),
  }
}

/** Circles sized by the people routed over the bridge, coloured by its detour */
export function bridgesPaint() {
  const colour: unknown[] = ['step', ['get', 'd'], DETOUR_CLASSES[0].color]
  for (let k = 1; k < DETOUR_CLASSES.length; k++) colour.push(DETOUR_CLASSES[k - 1].max, DETOUR_CLASSES[k].color)
  return {
    'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'p']], 0, 2.5, 100, 4.5, 300, 8, 700, 13],
    'circle-color': ['case', ['<', ['get', 'd'], 0], CUT_COLOR, colour],
    'circle-stroke-color': '#ffffff',
    'circle-stroke-width': 1,
    'circle-opacity': 0.92,
  }
}
