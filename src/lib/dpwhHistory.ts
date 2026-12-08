import data from '../data/dpwh-history.json'
import { conditionPoor, conditionRegion } from './roadRoughness'
import { roadsIn } from './dpwhAssets'

/*
 * National roads and bridges per region over four decades (DPWH's historical archive; scripts/prep-dpwh-history.mjs):
 * length and paved share 1982 to 2022, condition 2016 to 2022, bridges 2006 to 2024, with 2023 roads and condition
 * from the Atlas write-up. Regions as each year had them, so a region's first years can include land it later lost.
 */

interface Road {
  km: number
  paved: number
}
const D = data as unknown as {
  source: string
  notes: string
  roads: Record<string, Record<string, Road>>
  condition: Record<string, Record<string, { poor_bad: number; none: number }>>
  bridges: Record<string, Record<string, { number: number; km: number }>>
}
export const DPWH_HISTORY = D

export interface HistoryRow {
  year: number
  km: number | null
  paved: number | null
  poorBad: number | null
  bridges: number | null
}
/** Years shown: every fifth year before 2005, then every year from 2013 */
const SHOWN = [1982, 1985, 1990, 1995, 2000, 2005, 2006, 2010, ...Array.from({ length: 12 }, (_, i) => 2013 + i)]
/** A region's (or, code null, the country's) national roads and bridges over the years, years with no figure left out */
export function historyOf(code: string | null): HistoryRow[] {
  const c = code ?? 'PH'
  return SHOWN.map((y) => {
    let road: Road | null = D.roads[y]?.[c] ?? null
    if (y === 2023) {
      const r = roadsIn(code, 2023)
      road = r ? { km: r.total, paved: (r.concrete + r.asphalt) / r.total } : null
    }
    const cond = y === 2023 ? conditionRegion(code) : null
    return {
      year: y,
      km: road?.km ?? null,
      paved: road?.paved ?? null,
      poorBad: y === 2023 ? (cond ? conditionPoor(cond) / 100 : null) : (D.condition[y]?.[c]?.poor_bad ?? null),
      bridges: D.bridges[y]?.[c]?.number ?? null,
    }
  }).filter((r) => r.km !== null || r.poorBad !== null || r.bridges !== null)
}
