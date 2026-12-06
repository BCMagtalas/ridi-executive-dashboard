import type { FeatureCollection, MultiLineString } from 'geojson'
import defs from '../data/hazard-defs.json'
import summary from '../data/hazard-summary.json'
import { INFRA_LAYERS } from './infra'

/*
 * Natural hazards from open global datasets: river and coastal floods (Aqueduct), landslide
 * susceptibility (NASA), typhoon wind (STORM) and active faults (GEM). Built by
 * scripts/build-hazards.mjs; the same 1 km classes drive the map, the tallies and the site checks.
 */

export type HazardId = 'river' | 'coast' | 'landslide' | 'wind' | 'fault'
export interface Hazard {
  id: HazardId
  label: string
  short: string
  what: string
  exposed: string
  breaks: number[]
  classes: string[]
  colors: string[]
  /** First class counted as exposed (1-based) */
  from: number
}
export const HAZARDS = defs.hazards as Hazard[]
export const hazard = (id: HazardId) => HAZARDS.find((h) => h.id === id)!
export const FAULT_KM = defs.faultKm
export const HAZARD_LAYERS = defs.layers.map((id) => INFRA_LAYERS.find((l) => l.id === id)!).filter(Boolean)
export const HAZARD_SOURCES = summary.sources as Record<HazardId, string>
export const HAZARD_CORNERS = summary.corners as [number, number][]

type Tally = Record<string, number>
interface RegionHazards {
  total: Tally
  river: Tally
  coast: Tally
  landslide: Tally
  wind: Tally
  fault: Tally
  windMean: number
}
const REGIONS = summary.regions as unknown as Record<string, RegionHazards>
/** A region's tallies; 'PH' for the whole country */
export const regionHazards = (code: string) => REGIONS[code]
/** Share of people, or of a layer's count or length, exposed to a hazard */
export const exposedShare = (code: string, id: HazardId, key = 'pop') => {
  const r = REGIONS[code]
  return r && r.total[key] ? r[id][key] / r.total[key] : 0
}

export const hazardUrl = (id: HazardId) => `${import.meta.env.BASE_URL}hazards/${id === 'fault' ? 'faults.geojson' : `${id}.png`}`

// The class grids, decoded once from the palette images
const [W, H] = summary.size
const grids = new Map<HazardId, Promise<Uint8Array>>()
function grid(id: HazardId) {
  let p = grids.get(id)
  if (!p) {
    const h = hazard(id)
    const rgb = h.colors.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)))
    p = new Promise<Uint8Array>((resolve, reject) => {
      const img = new Image()
      img.onload = () => {
        const cv = document.createElement('canvas')
        cv.width = W
        cv.height = H
        const ctx = cv.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(img, 0, 0)
        const px = ctx.getImageData(0, 0, W, H).data
        const out = new Uint8Array(W * H)
        for (let i = 0; i < out.length; i++) {
          if (px[i * 4 + 3] < 128) continue
          // Nearest palette colour, in case the browser shifts colours slightly
          let best = 0
          let bestD = Infinity
          rgb.forEach(([r, g, b], k) => {
            const d = (px[i * 4] - r) ** 2 + (px[i * 4 + 1] - g) ** 2 + (px[i * 4 + 2] - b) ** 2
            if (d < bestD) {
              bestD = d
              best = k + 1
            }
          })
          out[i] = best
        }
        resolve(out)
      }
      img.onerror = () => reject(new Error(`${id}: could not load the hazard map`))
      img.src = hazardUrl(id)
    })
    grids.set(id, p)
  }
  return p
}

const MR = 6378137
const [[lonW, latN], , [lonE, latS]] = HAZARD_CORNERS
const merc = (lon: number, lat: number) => [(lon * Math.PI * MR) / 180, MR * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))]
const [mx0, my1] = merc(lonW, latN)
const [mx1, my0] = merc(lonE, latS)
function cellOf(lon: number, lat: number) {
  const [mx, my] = merc(lon, lat)
  const cx = Math.floor(((mx - mx0) / (mx1 - mx0)) * W)
  const cy = Math.floor(((my1 - my) / (my1 - my0)) * H)
  return cx < 0 || cy < 0 || cx >= W || cy >= H ? -1 : cy * W + cx
}

// Active faults as vertices every 200 m, bucketed for distance lookups
const KM = 111.32
const B = 0.02
let faultIndex: Promise<{ buckets: Map<number, number[]>; fc: FeatureCollection<MultiLineString> }> | null = null
export function loadFaults() {
  faultIndex ??= fetch(hazardUrl('fault'))
    .then((r) => r.json() as Promise<FeatureCollection<MultiLineString>>)
    .then((fc) => {
      const buckets = new Map<number, number[]>()
      fc.features.forEach((f, fi) => {
        for (const l of f.geometry.coordinates)
          for (let i = 1; i < l.length; i++) {
            const [ax, ay] = l[i - 1]
            const [bx, by] = l[i]
            const n = Math.max(1, Math.ceil(Math.hypot((bx - ax) * KM * Math.cos((ay * Math.PI) / 180), (by - ay) * KM) / 0.2))
            for (let k = 0; k <= n; k++) {
              const x = ax + ((bx - ax) * k) / n
              const y = ay + ((by - ay) * k) / n
              const key = Math.floor(x / B) * 10000 + Math.floor(y / B)
              let b = buckets.get(key)
              if (!b) buckets.set(key, (b = []))
              b.push(x, y, fi)
            }
          }
      })
      return { buckets, fc }
    })
  return faultIndex
}

/** Nearest mapped fault within `maxKm` (searched up to about 4 km) */
async function nearestFault(lon: number, lat: number) {
  const { buckets, fc } = await loadFaults()
  const bx = Math.floor(lon / B)
  const by = Math.floor(lat / B)
  const cos = Math.cos((lat * Math.PI) / 180)
  let best: { km: number; name: string } | null = null
  for (let dx = -2; dx <= 2; dx++)
    for (let dy = -2; dy <= 2; dy++) {
      const b = buckets.get((bx + dx) * 10000 + (by + dy))
      if (!b) continue
      for (let i = 0; i < b.length; i += 3) {
        const d = Math.hypot((b[i] - lon) * KM * cos, (b[i + 1] - lat) * KM)
        if (!best || d < best.km) best = { km: d, name: String(fc.features[b[i + 2]].properties?.name ?? '') }
      }
    }
  return best
}

export interface PointHazards {
  /** Class 0..3 of each gridded hazard at the point */
  cls: Record<Exclude<HazardId, 'fault'>, number>
  /** Nearest active fault, if one is within about 4 km */
  fault: { km: number; name: string } | null
}

const GRIDDED: Exclude<HazardId, 'fault'>[] = ['river', 'coast', 'landslide', 'wind']

/** Hazards at one point */
export async function hazardsAt(lon: number, lat: number): Promise<PointHazards> {
  const c = cellOf(lon, lat)
  const [vals, fault] = await Promise.all([Promise.all(GRIDDED.map((id) => grid(id).then((g) => (c >= 0 ? g[c] : 0)))), nearestFault(lon, lat)])
  return { cls: Object.fromEntries(GRIDDED.map((id, i) => [id, vals[i]])) as PointHazards['cls'], fault }
}

export const isExposed = (h: PointHazards, id: HazardId) => (id === 'fault' ? !!h.fault && h.fault.km <= FAULT_KM : h.cls[id] >= hazard(id).from)

/** One line per hazard that reaches the point, plain words for a card */
export function describeHazards(h: PointHazards) {
  const out: { id: HazardId; text: string; exposed: boolean }[] = []
  for (const id of GRIDDED) {
    const c = h.cls[id]
    if (!c) continue
    const d = hazard(id)
    const text =
      id === 'river' || id === 'coast'
        ? `${d.label}, 100-year: ${d.classes[c - 1]} deep`
        : id === 'landslide'
          ? `${d.classes[c - 1]} landslide susceptibility`
          : `100-year typhoon wind ${d.classes[c - 1]}`
    out.push({ id, text, exposed: c >= d.from })
  }
  if (h.fault && h.fault.km <= 4)
    out.push({ id: 'fault', text: `${h.fault.km < 1 ? h.fault.km.toFixed(1) : Math.round(h.fault.km)} km from ${h.fault.name ? `the ${h.fault.name}` : 'an active fault'}`, exposed: h.fault.km <= FAULT_KM })
  return out
}

/** Length of a line inside each hazard's exposed zone, in km */
export async function hazardsAlong(coords: number[][]) {
  const out = Object.fromEntries(HAZARDS.map((h) => [h.id, 0])) as Record<HazardId, number>
  let total = 0
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = coords[i - 1]
    const [bx, by] = coords[i]
    const len = Math.hypot((bx - ax) * KM * Math.cos((ay * Math.PI) / 180), (by - ay) * KM)
    const n = Math.max(1, Math.ceil(len / 0.25))
    for (let k = 0; k < n; k++) {
      const h = await hazardsAt(ax + ((bx - ax) * (k + 0.5)) / n, ay + ((by - ay) * (k + 0.5)) / n)
      for (const d of HAZARDS) if (isExposed(h, d.id)) out[d.id] += len / n
    }
    total += len
  }
  return { total, km: out }
}

/** HazardHunterPH, the government's site assessment (PHIVOLCS, MGB, PAGASA); it takes no coordinates in its address */
export const HAZARDHUNTER_URL = 'https://hazardhunter.georisk.gov.ph/map'
