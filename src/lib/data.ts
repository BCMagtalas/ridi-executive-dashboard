// Index framework and the synthetic 2020–2025 regional panel.
//
// The panel is generated deterministically, so every build shows the same figures.
// To use real data, replace `PANEL` with rows of the same shape (see `RegionYear`).

export const YEARS = [2020, 2021, 2022, 2023, 2024, 2025] as const
export type Year = (typeof YEARS)[number]
export const LATEST_YEAR: Year = 2025

export const ISLAND_GROUPS = ['Luzon', 'Visayas', 'Mindanao'] as const
export type IslandGroup = (typeof ISLAND_GROUPS)[number]
export type ComparisonSet = 'National' | IslandGroup
export const COMPARISON_SETS: ComparisonSet[] = ['National', ...ISLAND_GROUPS]

export const DIMENSIONS = ['Access', 'Quality', 'Utilization', 'Affordability', 'Sustainability'] as const
export type Dimension = (typeof DIMENSIONS)[number]

export type SectorKey = 'ENR' | 'WTR' | 'ICT' | 'TRN' | 'EDU' | 'HLT' | 'SWM'
export type Pillar = 'Economic' | 'Social'
export interface Sector {
  key: SectorKey
  name: string
  pillar: Pillar
}

export const SECTORS: Sector[] = [
  { key: 'ENR', name: 'Energy', pillar: 'Economic' },
  { key: 'WTR', name: 'Water', pillar: 'Economic' },
  { key: 'ICT', name: 'ICT', pillar: 'Economic' },
  { key: 'TRN', name: 'Transport', pillar: 'Economic' },
  { key: 'EDU', name: 'Education', pillar: 'Social' },
  { key: 'HLT', name: 'Health', pillar: 'Social' },
  { key: 'SWM', name: 'Solid waste', pillar: 'Social' },
]
export const sectorByKey = Object.fromEntries(SECTORS.map((s) => [s.key, s])) as Record<SectorKey, Sector>

export const INDEXES = ['RIDI', 'EIDI', 'SIDI'] as const
export type IndexKey = (typeof INDEXES)[number]
export const INDEX_NAMES: Record<IndexKey, string> = {
  RIDI: 'Regional Infrastructure Development Index',
  EIDI: 'Economic Infrastructure Development Index',
  SIDI: 'Social Infrastructure Development Index',
}

export interface Region {
  code: string
  name: string
  island: IslandGroup
}

// Order matters: the generator uses each region's position as a seed.
const REGION_SEEDS: [string, string, IslandGroup, number][] = [
  ['NCR', 'National Capital Region', 'Luzon', 0.84],
  ['R04A', 'CALABARZON', 'Luzon', 0.67],
  ['R03', 'Central Luzon', 'Luzon', 0.62],
  ['R07', 'Central Visayas', 'Visayas', 0.58],
  ['R11', 'Davao Region', 'Mindanao', 0.55],
  ['R01', 'Ilocos Region', 'Luzon', 0.5],
  ['R06', 'Western Visayas', 'Visayas', 0.49],
  ['CAR', 'Cordillera Administrative Region', 'Luzon', 0.46],
  ['R10', 'Northern Mindanao', 'Mindanao', 0.46],
  ['NIR', 'Negros Island Region', 'Visayas', 0.44],
  ['R02', 'Cagayan Valley', 'Luzon', 0.42],
  ['R12', 'SOCCSKSARGEN', 'Mindanao', 0.4],
  ['R05', 'Bicol Region', 'Luzon', 0.4],
  ['R08', 'Eastern Visayas', 'Visayas', 0.37],
  ['MIM', 'MIMAROPA Region', 'Luzon', 0.35],
  ['R13', 'Caraga', 'Mindanao', 0.32],
  ['R09', 'Zamboanga Peninsula', 'Mindanao', 0.3],
  ['BARMM', 'Bangsamoro Autonomous Region in Muslim Mindanao', 'Mindanao', 0.2],
]

export const REGIONS: Region[] = REGION_SEEDS.map(([code, name, island]) => ({ code, name, island }))
export const regionByCode = Object.fromEntries(REGIONS.map((r) => [r.code, r])) as Record<string, Region>

/** Short label used on the map, where space is tight */
export const mapLabel = (code: string) => code.replace(/^R(?=\d)/, '')

export interface RegionYear extends Record<SectorKey, number> {
  year: Year
  code: string
  name: string
  island: IslandGroup
  RIDI: number
  EIDI: number
  SIDI: number
  /** Rank by RIDI among all 18 regions in that year */
  nationalRank: number
}

const clamp = (v: number) => Math.max(0, Math.min(1, v))
const round6 = (v: number) => +v.toFixed(6)

export const PANEL: RegionYear[] = YEARS.flatMap((year, t) => {
  const n = t / 5
  return REGION_SEEDS.map(([code, name, island, base], s) => {
    const c = clamp(base + 0.16 * n + 0.01 * Math.sin(s + t))
    const eidi = clamp(c + 0.015 + 0.025 * Math.sin(s * 0.7 + n))
    const sidi = clamp(c - 0.012 + 0.025 * Math.cos(s * 0.5 + n))
    const sector = (offset: number, k: number) =>
      round6(clamp(c + offset + 0.045 * Math.sin(s * k + t * 0.65) + 0.022 * Math.cos(s * (k + 0.35) - t * 0.3)))
    return {
      year,
      code,
      name,
      island,
      RIDI: round6((eidi + sidi) / 2),
      EIDI: round6(eidi),
      SIDI: round6(sidi),
      ENR: sector(0.025, 0.63),
      WTR: sector(0.005, 1.07),
      ICT: sector(0, 1.61),
      TRN: sector(0.012, 2.03),
      EDU: sector(0.015, 2.47),
      HLT: sector(0.003, 2.91),
      SWM: sector(-0.004, 3.43),
      nationalRank: 0,
    }
  })
    .sort((a, b) => b.RIDI - a.RIDI)
    .map((row, i) => ({ ...row, nationalRank: i + 1 }))
})

// Each sector is assessed on five common dimensions, two indicators each.
export const DIMENSION_WEIGHT: Record<Dimension, number> = {
  Access: 1.03,
  Quality: 0.99,
  Utilization: 0.96,
  Affordability: 0.94,
  Sustainability: 0.91,
}

export const INDICATORS: Record<SectorKey, Record<Dimension, [string, string]>> = {
  ENR: {
    Access: ['Household electrification', 'Grid and service area coverage'],
    Quality: ['Power reliability', 'Outage frequency'],
    Utilization: ['Electricity consumption', 'Productive energy use'],
    Affordability: ['Residential power cost', 'Connection affordability'],
    Sustainability: ['Renewable energy share', 'Energy efficiency readiness'],
  },
  WTR: {
    Access: ['Safely managed water access', 'Piped water coverage'],
    Quality: ['Potability compliance', 'Service continuity'],
    Utilization: ['Per-capita water use', 'Functional household connections'],
    Affordability: ['Water tariff burden', 'Connection cost burden'],
    Sustainability: ['Water source security', 'Non-revenue water control'],
  },
  ICT: {
    Access: ['Internet availability', 'Mobile broadband coverage'],
    Quality: ['Download speed', 'Network reliability'],
    Utilization: ['Internet subscription and use', 'Digital service adoption'],
    Affordability: ['Broadband price burden', 'Device affordability'],
    Sustainability: ['ICT infrastructure resilience', 'Digital inclusion readiness'],
  },
  TRN: {
    Access: ['Road density and access', 'Public transport availability'],
    Quality: ['Road condition', 'Transport service reliability'],
    Utilization: ['Passenger and vehicle flow', 'Freight movement'],
    Affordability: ['Transport fare burden', 'Travel cost burden'],
    Sustainability: ['Low-emission transport', 'Road safety and resilience'],
  },
  EDU: {
    Access: ['School facility availability', 'Classroom access'],
    Quality: ['Classroom condition', 'Learning facility adequacy'],
    Utilization: ['Enrollment capacity use', 'Student-classroom ratio'],
    Affordability: ['Education access cost', 'Public school availability'],
    Sustainability: ['Disaster-resilient schools', 'ICT-enabled learning facilities'],
  },
  HLT: {
    Access: ['Health facility availability', 'Hospital and clinic reach'],
    Quality: ['Facility service readiness', 'Bed and equipment adequacy'],
    Utilization: ['Facility utilization', 'Patient service volume'],
    Affordability: ['Out-of-pocket burden', 'Public health service access'],
    Sustainability: ['Emergency preparedness', 'Climate-resilient health facilities'],
  },
  SWM: {
    Access: ['Waste collection coverage', 'Disposal facility access'],
    Quality: ['Sanitary disposal quality', 'Collection reliability'],
    Utilization: ['Waste collection use', 'Material recovery use'],
    Affordability: ['Waste service fee burden', 'Collection cost efficiency'],
    Sustainability: ['Recycling and diversion rate', 'Residual waste reduction'],
  },
}

export const dimensionScore = (row: RegionYear, sector: SectorKey, dim: Dimension) =>
  clamp(row[sector] * DIMENSION_WEIGHT[dim])

export const indicatorScore = (row: RegionYear, sector: SectorKey, dim: Dimension, i: 0 | 1) =>
  clamp(dimensionScore(row, sector, dim) * (i ? 0.97 : 1.03))

// ---- Metric selection shared by map, trajectory and ranking ----

export type MetricLevel = 'index' | 'sector' | 'dimension'
export interface MetricChoice {
  level: MetricLevel
  index: IndexKey
  sector: SectorKey
  dim: Dimension
}
export const DEFAULT_METRIC: MetricChoice = { level: 'index', index: 'RIDI', sector: 'ENR', dim: 'Access' }

export function metricValue(row: RegionYear, m: MetricChoice): number {
  if (m.level === 'index') return row[m.index]
  if (m.level === 'sector') return row[m.sector]
  return dimensionScore(row, m.sector, m.dim)
}

export function metricLabel(m: MetricChoice): string {
  if (m.level === 'index') return m.index
  if (m.level === 'sector') return sectorByKey[m.sector].name
  return `${sectorByKey[m.sector].name} · ${m.dim}`
}

// ---- Selections ----

export const rowsFor = (year: Year, set: ComparisonSet) =>
  PANEL.filter((r) => r.year === year && (set === 'National' || r.island === set)).sort((a, b) => b.RIDI - a.RIDI)

export const seriesFor = (code: string) => PANEL.filter((r) => r.code === code).sort((a, b) => a.year - b.year)

export const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0)

export const scoreBand = (v: number) =>
  v >= 0.75 ? 'High' : v >= 0.6 ? 'Moderate-high' : v >= 0.45 ? 'Moderate-low' : 'Low'

export const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Pearson correlation of two equal-length series */
export function pearson(xs: number[], ys: number[]) {
  const mx = mean(xs)
  const my = mean(ys)
  let sxy = 0
  let sxx = 0
  let syy = 0
  xs.forEach((x, i) => {
    sxy += (x - mx) * (ys[i] - my)
    sxx += (x - mx) ** 2
    syy += (ys[i] - my) ** 2
  })
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0
}

/** Rank (1 = highest) of one region among rows, by any score */
export const rankOf = (rows: RegionYear[], code: string, score: (r: RegionYear) => number) =>
  [...rows].sort((a, b) => score(b) - score(a)).findIndex((r) => r.code === code) + 1
