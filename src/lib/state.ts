import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  COMPARISON_SETS,
  LATEST_YEAR,
  PANEL,
  REGIONS,
  SECTORS,
  YEARS,
  mean,
  regionByCode,
  rowsFor,
  type ComparisonSet,
  type RegionYear,
  type Sector,
  type SectorKey,
  type Year,
} from './data'

export const VIEWS = [
  { id: 'overview', title: 'Executive summary', hint: 'Key figures and reading' },
  { id: 'map', title: 'Regional map', hint: 'Spatial distribution' },
  { id: 'infrastructure', title: 'Infrastructure planning', hint: 'Map, access, projects and outlook' },
  { id: 'trajectory', title: 'Trajectory', hint: 'Trend against benchmarks' },
  { id: 'radar', title: 'Sector diagnostic', hint: 'Strengths and constraints' },
  { id: 'ranking', title: 'Ranking', hint: 'Regions by score' },
  { id: 'positioning', title: 'Economic–social position', hint: 'EIDI against SIDI' },
  { id: 'sectors', title: 'Sector matrix', hint: 'All regions, all sectors' },
  { id: 'island', title: 'Island groups', hint: 'Luzon, Visayas, Mindanao' },
  { id: 'framework', title: 'Index framework', hint: 'Structure and indicators' },
  { id: 'methods', title: 'Methods', hint: 'How the figures are built' },
] as const
export type View = (typeof VIEWS)[number]['id']

/** Official PSA listing order, used in the region picker */
export const REGION_ORDER = [
  'NCR', 'CAR', 'R01', 'R02', 'R03', 'R04A', 'MIM', 'R05', 'R06', 'NIR', 'R07', 'R08', 'R09', 'R10', 'R11', 'R12', 'R13', 'BARMM',
]

export interface GlobalState {
  view: View
  year: Year
  region: string
  set: ComparisonSet
}

const DEFAULTS: GlobalState = { view: 'overview', year: LATEST_YEAR, region: 'NCR', set: 'National' }

function readUrl(): GlobalState {
  const q = new URLSearchParams(window.location.search)
  const view = VIEWS.find((v) => v.id === q.get('view'))?.id ?? DEFAULTS.view
  const yearNum = Number(q.get('year'))
  const year = (YEARS as readonly number[]).includes(yearNum) ? (yearNum as Year) : DEFAULTS.year
  const set = COMPARISON_SETS.find((s) => s.toLowerCase() === q.get('set')?.toLowerCase()) ?? DEFAULTS.set
  const code = q.get('region')?.toUpperCase() ?? ''
  let region = regionByCode[code] ? code : DEFAULTS.region
  if (set !== 'National' && regionByCode[region].island !== set) region = rowsFor(year, set)[0].code
  return { view, year, region, set }
}

function writeUrl(s: GlobalState) {
  const q = new URLSearchParams()
  if (s.view !== DEFAULTS.view) q.set('view', s.view)
  if (s.year !== DEFAULTS.year) q.set('year', String(s.year))
  if (s.region !== DEFAULTS.region) q.set('region', s.region)
  if (s.set !== DEFAULTS.set) q.set('set', s.set.toLowerCase())
  const search = q.toString()
  const url = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`
  window.history.replaceState(null, '', url)
}

/** Dashboard filters, kept in the URL so any view can be shared as a link */
export function useGlobalState() {
  const [state, setState] = useState<GlobalState>(readUrl)

  useEffect(() => writeUrl(state), [state])

  const update = useCallback((patch: Partial<GlobalState>) => {
    setState((prev) => {
      const next = { ...prev, ...patch }
      // Keep the selected region inside the comparison set
      if (next.set !== 'National' && regionByCode[next.region].island !== next.set) {
        next.region = rowsFor(next.year, next.set)[0].code
      }
      return next
    })
  }, [])

  return [state, update] as const
}

export interface SectorStanding extends Sector {
  score: number
  /** Score minus the comparison-set average for the sector */
  delta: number
}

export interface Dashboard {
  year: Year
  set: ComparisonSet
  setLabel: string
  rows: RegionYear[]
  /** All 18 regions for the year, by RIDI, whatever the comparison set */
  all: RegionYear[]
  selected: RegionYear
  setRank: number
  average: number
  top: RegionYear
  bottom: RegionYear
  prev: RegionYear | undefined
  yoy: number
  sectorAvgs: Record<SectorKey, number>
  /** Selected region's sectors, strongest first */
  sectors: SectorStanding[]
}

export function useDashboard({ year, region, set }: GlobalState): Dashboard {
  return useMemo(() => {
    const rows = rowsFor(year, set)
    const selected = rows.find((r) => r.code === region) ?? rows[0]
    const prev = PANEL.find((r) => r.code === selected.code && r.year === year - 1)
    const sectorAvgs = Object.fromEntries(SECTORS.map((s) => [s.key, mean(rows.map((r) => r[s.key]))])) as Record<
      SectorKey,
      number
    >
    const sectors = SECTORS.map((s) => ({ ...s, score: selected[s.key], delta: selected[s.key] - sectorAvgs[s.key] })).sort(
      (a, b) => b.score - a.score,
    )
    return {
      year,
      set,
      setLabel: set === 'National' ? 'all regions' : `${set} regions`,
      rows,
      all: set === 'National' ? rows : rowsFor(year, 'National'),
      selected,
      setRank: rows.indexOf(selected) + 1,
      average: mean(rows.map((r) => r.RIDI)),
      top: rows[0],
      bottom: rows[rows.length - 1],
      prev,
      yoy: prev ? selected.RIDI - prev.RIDI : 0,
      sectorAvgs,
      sectors,
    }
  }, [year, region, set])
}

export const regionsInSet = (set: ComparisonSet) =>
  REGION_ORDER.map((c) => REGIONS.find((r) => r.code === c)!).filter((r) => set === 'National' || r.island === set)
