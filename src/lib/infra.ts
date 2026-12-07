import popSummary from '../data/population-summary.json'
import defs from '../data/infra-layers.json'
import summary from '../data/infra-summary.json'
import PROVINCE_LABS from '../data/network-province-index.json'

export interface InfraGroup {
  id: string
  name: string
  color: string
}

export interface InfraLayer {
  id: string
  group: string
  name: string
  /** Lower-case name for running text */
  short: string
  /** What the layer holds, for tooltips */
  desc: string
  color: string
  geom: 'point' | 'line'
  unit?: string
  width?: number
  size?: number
  dash?: boolean
  on: boolean
}

export const INFRA_GROUPS: InfraGroup[] = defs.groups
export const INFRA_LAYERS: InfraLayer[] = defs.layers.map((l) => ({
  ...l,
  geom: (summary.layers.find((m) => m.id === l.id)?.geom ?? 'point') as 'point' | 'line',
}))

export const INFRA_EXTRACT = summary.extract
export const infraTotal = (id: string) => (summary.totals as Record<string, number>)[id] ?? 0
export const infraRegion = (code: string) => (summary.regions as Record<string, Record<string, number>>)[code]
export const infraArea = (code: string) => infraRegion(code)?.areaKm2 ?? 0

/** Count or length per 1,000 km² of land */
export const infraDensity = (code: string, id: string) => {
  const r = infraRegion(code)
  return r && r.areaKm2 ? ((r[id] ?? 0) / r.areaKm2) * 1000 : 0
}

export const infraUrl = (id: string) => `${import.meta.env.BASE_URL}infra/${id}.geojson`

/** The analyses as a GeoLibre project (scripts/build-geolibre.mjs); the project file only resolves on the deployed site */
export const GEOLIBRE_URL = `https://web.geolibre.app/?url=${encodeURIComponent('https://bcmagtalas.github.io/ridi-executive-dashboard/infra/ridi-infrastructure.geolibre.json')}`
/** The same project with a story map, which GeoLibre opens as a presentation */
export const GEOLIBRE_STORY_URL = `https://web.geolibre.app/?url=${encodeURIComponent('https://bcmagtalas.github.io/ridi-executive-dashboard/infra/ridi-story.geolibre.json')}`
/** One GeoLibre project per province: the Whitebox network lab (scripts/build-network-provinces.mjs) */
export const provinceLabUrl = (slug: string) => `https://web.geolibre.app/?url=${encodeURIComponent(`https://bcmagtalas.github.io/ridi-executive-dashboard/network/${slug}.geolibre.json`)}`
export const provinceLabs = (region: string) => PROVINCE_LABS.filter((p) => p.region === region)

const nf = new Intl.NumberFormat('en-US')
export const infraFmt = (layer: InfraLayer, v: number) => (layer.unit === 'km' ? `${nf.format(Math.round(v))} km` : nf.format(v))
export const densityFmt = (v: number) => (v >= 100 ? Math.round(v).toString() : v >= 10 ? v.toFixed(1) : v.toFixed(2))

/** Human date of the extract, e.g. "5 December 2026" */
export const extractLabel = () =>
  new Date(`${INFRA_EXTRACT}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })


export const POP_YEAR = popSummary.year
export const POP_SOURCE = popSummary.source
export const POP_CELL_KM2 = popSummary.cellKm2
export const NATIONAL_POP = popSummary.national
export const NATIONAL_GROWTH = popSummary.nationalGrowth
export const regionPop = (code: string) => (popSummary.regions as Record<string, { pop: number; growth: number }>)[code]?.pop ?? 0
export const regionGrowth = (code: string) => (popSummary.regions as Record<string, { pop: number; growth: number }>)[code]?.growth ?? 0

/** Count or length per 100,000 people */
export const perCapita = (code: string, id: string) => {
  const p = regionPop(code)
  return p ? ((infraRegion(code)?.[id] ?? 0) / p) * 1e5 : 0
}
