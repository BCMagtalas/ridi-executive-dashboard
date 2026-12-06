import summary from '../data/power-summary.json'
import resources from '../data/resource-summary.json'
import { NATIONAL_POP, regionPop } from './infra'

/*
 * Generating capacity from the Department of Energy's lists: existing plants (grid-connected and
 * off-grid) and private sector-initiated projects, committed and indicative, per region.
 */

type MW = Record<string, number>
interface Pipeline {
  fuel: MW
  year: MW
  n: number
}
interface RegionPower {
  mw: MW
  dep: number
  offgrid: MW
  stations: number
  committed: Pipeline
  indicative: Pipeline
}

export const POWER = summary as unknown as {
  existingAsOf: string
  offgridAsOf: string
  projectsAsOf: string
  national: { grid: number; offgrid: number; committed: number; indicative: number }
  matched: { points: number; mappedPlants: number; stations: number; allStations: number; mw: number }
  regions: Record<string, RegionPower>
}

/** Fuels in three groups, coloured for the stacked bars (validated for colour-vision deficiency) */
export const FUEL_GROUPS = [
  { id: 'fossil', label: 'Fossil', color: '#a8501f', fuels: ['coal', 'oil', 'gas'] },
  { id: 'renewable', label: 'Renewable', color: '#2e7d4f', fuels: ['geothermal', 'hydro', 'solar', 'wind', 'bio'] },
  { id: 'storage', label: 'Storage', color: '#6a5aa8', fuels: ['battery'] },
] as const

export const FUEL_LABEL: Record<string, string> = {
  coal: 'Coal',
  oil: 'Oil',
  gas: 'Natural gas',
  geothermal: 'Geothermal',
  hydro: 'Hydro',
  solar: 'Solar',
  wind: 'Wind',
  bio: 'Biomass',
  battery: 'Battery',
  other: 'Other',
  nuclear: 'Nuclear',
}

const EMPTY: RegionPower = { mw: {}, dep: 0, offgrid: {}, stations: 0, committed: { fuel: {}, year: {}, n: 0 }, indicative: { fuel: {}, year: {}, n: 0 } }
export const regionPower = (code: string): RegionPower => POWER.regions[code] ?? EMPTY

const sum = (m: MW) => Object.values(m).reduce((s, v) => s + v, 0)
const add = (a: MW, b: MW) => {
  const out = { ...a }
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + v
  return out
}

/** Installed MW by fuel, grid and off-grid together */
export const installed = (code: string) => add(regionPower(code).mw, regionPower(code).offgrid)
export const installedTotal = (code: string) => sum(installed(code))

/** Megawatts per 100,000 people */
export const mwPer100k = (code: string | null) => (code ? installedTotal(code) / (regionPop(code) / 1e5) : (POWER.national.grid + POWER.national.offgrid) / (NATIONAL_POP / 1e5))

/** Share of generating capacity (storage left out) that is renewable */
export function renewableShare(fuel: MW) {
  const gen = sum(fuel) - (fuel.battery ?? 0)
  const re = FUEL_GROUPS[1].fuels.reduce((s, f) => s + (fuel[f] ?? 0), 0)
  return gen ? re / gen : 0
}
export const nationalInstalled = () => Object.keys(POWER.regions).reduce((acc, c) => add(acc, installed(c)), {} as MW)

/** MW by fuel group, for a stacked bar */
export const byGroup = (fuel: MW) => FUEL_GROUPS.map((g) => ({ ...g, mw: g.fuels.reduce((s, f) => s + (fuel[f] ?? 0), 0) }))

/** Committed or indicative MW with a target commercial operation year up to and including `year` */
export const pipelineBy = (p: Pipeline, year: number) => Object.entries(p.year).reduce((s, [y, v]) => s + (y !== 'tbd' && Number(y) <= year ? v : 0), 0)

export const fmtMW = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} GW` : `${Math.round(v).toLocaleString('en-US')} MW`)

/** "October 2026" from "2026-10-31" */
export const monthLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

interface ResourceStats {
  mean: number
  p90: number
  good: number
  cells: number
}
interface Resource {
  unit: string
  good: number
  source: string
  national: ResourceStats
  regions: Record<string, ResourceStats | null>
}
/** Solar PV output (kWh/kWp a year) and wind speed at 100 m (m/s) over each region's land */
export const RESOURCE = resources as unknown as { solar: Resource; wind: Resource }
