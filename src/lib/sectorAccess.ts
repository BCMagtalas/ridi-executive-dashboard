import type { FeatureCollection } from 'geojson'
import summary from '../data/sector-access-summary.json'
import series from '../data/sector-access-series.json'
import type { SectorKey } from './data'
import { hexRings } from './access'
import { loadPopulation } from './infraData'

/*
 * Access by sector, measured from the map (scripts/build-sector-access.mjs, docs/access-methods.md):
 * two to four indicators per RIDI sector, scored per populated cell and summed over provinces and regions
 * weighted by people. Electrification uses night lights (HREA), ICT speed tests (Ookla) and the grid gridfinder's
 * predicted lines; water is modelled by province (Greenwood et al. 2024).
 */

export interface SectorAccessArea {
  people: number
  rural: number
  indicators: Record<string, number | null>
  ratios: { hlt_avail: number; edu_avail: number }
  sectors: Record<SectorKey, number | null>
  overall: number
}
export interface SectorAccessProvince extends SectorAccessArea {
  slug: string
  name: string
  region: string
}
export interface SectorIndicator {
  sector: SectorKey
  id: string
  /** transport and education indicators name their subsector */
  subsector?: string
  name: string
  kind: 'reach' | 'ratio' | 'gap'
  what: string
  ruralOnly?: boolean
  bench?: number
}

/** How the figures move with the choices the literature leaves open (build-sector-access.mjs) */
export interface SectorSensitivity {
  catchment: Record<string, { national: number; regions: Record<string, number>; maxRankShift: number }>
  weights: { draws: number; regions: Record<string, { rank: number; p5: number; median: number; p95: number; byIndicator: number }> }
}

const S = summary as unknown as {
  meta: { built: string; benchmarks: Record<string, number>; facilities: Record<string, number>; indicators: SectorIndicator[]; sectorScore: string; ruralDensity: number; sensitivity?: SectorSensitivity }
  national: SectorAccessArea
  regions: Record<string, SectorAccessArea>
  provinces: SectorAccessProvince[]
}

export const SECTOR_ACCESS = S
export const SECTOR_INDICATORS = S.meta.indicators
export const SECTOR_SENSITIVITY = S.meta.sensitivity ?? null
export const sectorAccessRegion = (code: string | null) => (code ? S.regions[code] : S.national)
export const sectorAccessProvinces = (region?: string | null) => S.provinces.filter((p) => !region || p.region === region)
/** A sector's indicators, those of one subsector together in the order the subsectors first appear */
export const indicatorsOf = (sector: SectorKey) => {
  const xs = SECTOR_INDICATORS.filter((x) => x.sector === sector)
  const order = [...new Set(xs.map((x) => x.subsector ?? ''))]
  return xs.map((x, i) => ({ x, i })).sort((a, b) => order.indexOf(a.x.subsector ?? '') - order.indexOf(b.x.subsector ?? '') || a.i - b.i).map(({ x }) => x)
}

// ---- Per cell: each measured indicator's score, 0-100 (public/infra/sector-access.json)

interface SectorCellsFile {
  indicators: string[]
  scores: Record<string, string>
  ratios: Record<string, string>
}
let cellsPromise: Promise<Record<string, Uint8Array>> | null = null
/** The per-cell indicator scores, fetched once */
export function loadSectorCells(): Promise<Record<string, Uint8Array>> {
  cellsPromise ??= fetch(`${import.meta.env.BASE_URL}infra/sector-access.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`sector access: ${r.status}`)
      return r.json() as Promise<SectorCellsFile>
    })
    .then((f) => Object.fromEntries(f.indicators.map((id) => [id, Uint8Array.from(atob(f.scores[id]), (c) => c.charCodeAt(0))])))
  return cellsPromise
}

export type SectorChoice = SectorKey | 'overall'
const SECTOR_KEYS: SectorKey[] = ['ENR', 'WTR', 'ICT', 'TRN', 'EDU', 'HLT', 'SWM']
/** One cell's score for a sector (the mean of its measured indicators), or the mean of the seven */
export function cellScore(scores: Record<string, Uint8Array>, i: number, s: SectorChoice): number {
  const one = (k: SectorKey) => {
    const xs = SECTOR_INDICATORS.filter((x) => x.sector === k && x.kind !== 'gap')
    return xs.reduce((a, x) => a + scores[x.id][i], 0) / xs.length
  }
  return s === 'overall' ? SECTOR_KEYS.reduce((a, k) => a + one(k), 0) / SECTOR_KEYS.length : one(s)
}

/** Score classes, dark (low) to light (high), matching the access map's dark-is-worse */
export const SCORE_CLASSES = [
  { min: 0, color: '#5a2257', label: 'Under 20' },
  { min: 20, color: '#8c4f8a', label: '20 to 40' },
  { min: 40, color: '#b58fb8', label: '40 to 60' },
  { min: 60, color: '#d9cfe2', label: '60 to 80' },
  { min: 80, color: '#f1eef4', label: '80 or more' },
]
export const scorePaint = () => ({
  'fill-color': ['step', ['get', 's'], SCORE_CLASSES[0].color, ...SCORE_CLASSES.slice(1).flatMap((c) => [c.min, c.color])],
  'fill-opacity': 0.82,
})

/** The grid as hexagons carrying the chosen sector's score (s), people (p) and region (r) */
export async function sectorGeoJSON(s: SectorChoice): Promise<FeatureCollection> {
  const [pop, scores] = await Promise.all([loadPopulation(), loadSectorCells()])
  const rings = await hexRings(pop)
  return {
    type: 'FeatureCollection',
    features: rings.map((ring, i) => ({
      type: 'Feature',
      properties: { s: Math.round(cellScore(scores, i, s)), p: Math.round(pop.pop[i]), r: pop.regions[pop.region[i]] },
      geometry: { type: 'Polygon', coordinates: [ring] },
    })),
  }
}

// ---- Five years: the same measures for the end of 2021 to 2025 (scripts/build-sector-series.mjs)

interface SeriesArea {
  people: number
  overall: number
  sectors: Record<SectorKey, number | null>
  indicators?: Record<string, number | null>
}
interface SeriesYear {
  osm: string
  electrification: string
  facilities: Record<string, number>
  national: SeriesArea
  regions: Record<string, SeriesArea>
  provinces: Record<string, { overall: number; sectors: Record<SectorKey, number | null> }>
}
const SERIES = series as unknown as { built: string; method: string; years: Record<string, SeriesYear> }
export const SERIES_YEARS = Object.keys(SERIES.years).map(Number).sort((a, b) => a - b)
export const seriesYear = (y: number) => SERIES.years[y]
const valueIn = (a: { overall: number; sectors: Record<SectorKey, number | null> } | undefined, s: SectorChoice) => (a ? (s === 'overall' ? a.overall : a.sectors[s]) : null)
/** The chosen score of the country (code null) or a region for each year */
export const seriesOf = (code: string | null, s: SectorChoice) => SERIES_YEARS.map((y) => ({ year: y, v: valueIn(code ? SERIES.years[y].regions[code] : SERIES.years[y].national, s) }))
/** A province's chosen score in the first and last years of the series */
export const provinceSeries = (slug: string, s: SectorChoice) => SERIES_YEARS.map((y) => valueIn(SERIES.years[y].provinces[slug], s))
/** Whether every year's electrification comes from that year's night lights */
export const SERIES_LIGHTS = SERIES_YEARS.every((y) => SERIES.years[y].electrification?.startsWith('night lights'))
