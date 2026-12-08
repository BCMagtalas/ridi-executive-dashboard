import data from '../data/road-roughness.json'

/*
 * Road roughness on national roads, 2023 (DPWH Atlas; scripts/prep-road-roughness.mjs). A reference
 * beside the transport indicators, not scored: one year, a 38% sample of national roads, no MIMAROPA.
 * Lengths are km by IRI class; iri is DPWH's average for the 2023 region (none for NIR). The 2019 round
 * sits beside it per 2019 region; it surveyed other roads, so the two are not a trend.
 */

export interface RoughnessKm {
  good: number
  fair: number
  poor: number
  bad: number
  total: number
}
export interface RoughnessRegion extends RoughnessKm {
  iri: number | null
  offices: number
}
export interface RoughnessOffice extends RoughnessKm {
  name: string
  region: string
}

export interface RoughnessYear {
  year: number
  source: string
  notes: string
  national: RoughnessKm & { iri: number }
  regions: Record<string, RoughnessKm & { iri: number }>
}

/** Visual road condition (VCI), % of the network's length by class; none is not assessed */
export interface ConditionShares {
  good: number
  fair: number
  poor: number
  bad: number
  none: number
}

const D = data as unknown as {
  source: string
  url: string
  year: number
  classes: string
  notes: string
  national: RoughnessKm & { iri: number }
  regions: Record<string, RoughnessRegion>
  offices: RoughnessOffice[]
  y2019: RoughnessYear
  condition: { source: string; classes: string; notes: string; years: Record<string, ConditionShares>; regions: Record<string, ConditionShares> }
}

export const ROAD_ROUGHNESS = D
/** Share of the surveyed length in poor or bad condition (IRI over 5) */
export const poorShare = (r: RoughnessKm) => (r.poor + r.bad) / r.total
export const roughnessRegion = (code: string | null) => (code ? (D.regions[code] ?? null) : D.national)
/** The 2019 round for a 2019 region (VI and VII include Negros; NIR, BARMM and MIMAROPA have none); a different set of roads from 2023 */
export const ROUGHNESS_2019 = D.y2019
export const roughness2019 = (code: string | null) => (code ? (D.y2019.regions[code] ?? null) : D.y2019.national)
/** A region's surveyed offices, roughest first */
export const roughnessOffices = (code: string) => D.offices.filter((o) => o.region === code).sort((a, b) => poorShare(b) - poorShare(a))

/** DPWH's visual condition survey of the whole network each year: national 2019 to 2023, regions in 2023 (none for NIR) */
export const ROAD_CONDITION = D.condition
export const CONDITION_YEARS = Object.keys(D.condition.years).map(Number).sort((a, b) => a - b)
export const conditionRegion = (code: string | null) => (code ? (D.condition.regions[code] ?? null) : D.condition.years[CONDITION_YEARS[CONDITION_YEARS.length - 1]])
/** Poor or bad, in percent of the network */
export const conditionPoor = (c: ConditionShares) => c.poor + c.bad
