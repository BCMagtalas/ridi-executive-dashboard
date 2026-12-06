import type { Access } from './access'
import { NATIONAL_POP, POP_YEAR, infraRegion, infraTotal, regionGrowth, regionPop } from './infra'
import { projectKind, type Impact, type Project } from './projects'

/*
 * Outlook: population carried forward at each region's recent growth rate, the
 * facilities that growth implies, a trend line for the index, and how access
 * changes as pipeline projects open. Simple, stated assumptions throughout.
 */

/** Region population in a year, compounding the 2022–2025 regional growth rate from the grid year */
export const popAt = (code: string, year: number) => regionPop(code) * (1 + regionGrowth(code)) ** (year - POP_YEAR)

export type PaceMode = 'hold' | 'national'

/**
 * Facilities a region would need in a year, beyond what is mapped now:
 * hold keeps today's people per facility; national reaches the national ratio.
 */
export function facilitiesNeeded(code: string, layer: string, year: number, mode: PaceMode) {
  const now = infraRegion(code)?.[layer] ?? 0
  const pop = popAt(code, year)
  const ratio = mode === 'hold' ? (now ? regionPop(code) / now : 0) : NATIONAL_POP / Math.max(1, infraTotal(layer))
  if (!ratio) return { now, need: 0 }
  return { now, need: Math.max(0, Math.ceil(pop / ratio - now)) }
}

/**
 * Ordinary least squares line through the years, extended to a later year with a
 * 90% prediction interval (Student t, n − 2 degrees of freedom).
 */
export function trend(years: number[], values: number[], to: number) {
  const n = years.length
  const xm = years.reduce((s, v) => s + v, 0) / n
  const ym = values.reduce((s, v) => s + v, 0) / n
  let sxx = 0
  let sxy = 0
  for (let i = 0; i < n; i++) {
    sxx += (years[i] - xm) ** 2
    sxy += (years[i] - xm) * (values[i] - ym)
  }
  const slope = sxx ? sxy / sxx : 0
  const icept = ym - slope * xm
  let sse = 0
  for (let i = 0; i < n; i++) sse += (values[i] - (icept + slope * years[i])) ** 2
  const s = n > 2 ? Math.sqrt(sse / (n - 2)) : 0
  const t = T90[n - 2] ?? 1.645
  const out: { year: number; fit: number; lo: number; hi: number }[] = []
  for (let y = years[n - 1]; y <= to; y++) {
    const fit = icept + slope * y
    const half = t * s * Math.sqrt(1 + 1 / n + (y - xm) ** 2 / (sxx || 1))
    out.push({ year: y, fit: clamp(fit), lo: clamp(fit - half), hi: clamp(fit + half) })
  }
  return { slope, path: out }
}

/** Two-sided 90% Student t critical values by degrees of freedom */
const T90: Record<number, number> = { 1: 6.314, 2: 2.92, 3: 2.353, 4: 2.132, 5: 2.015, 6: 1.943, 7: 1.895, 8: 1.86, 9: 1.833, 10: 1.812 }
const clamp = (v: number) => Math.max(0, Math.min(1, v))

export interface Milestone {
  /** null: projects with no opening year */
  year: number | null
  share: number
  beyond: number
  projects: number
}

/**
 * Share of a region's people beyond the threshold today and after each opening
 * year of pipeline projects of the matching kind (population held at the grid year).
 */
export function accessTimeline(a: Access, threshold: number, code: string, pipeline: Project[], impacts: Map<string, Impact | null>): { now: Milestone; steps: Milestone[] } {
  const { pop, dist } = a
  const r = pop.regions.indexOf(code)
  let people = 0
  let beyond = 0
  for (let i = 0; i < dist.length; i++)
    if (pop.region[i] === r) {
      people += pop.pop[i]
      if (dist[i] > threshold) beyond += pop.pop[i]
    }
  const mine = pipeline.filter((p) => projectKind(p.kind).target === a.target.id && impacts.get(p.id))
  const years = [...new Set(mine.map((p) => p.year))].sort((x, y) => (x ?? 9999) - (y ?? 9999))
  const now = { year: null, share: people ? beyond / people : 0, beyond, projects: 0 }
  const steps: Milestone[] = []
  const served = new Set<number>()
  let count = 0
  for (const y of years) {
    for (const p of mine.filter((q) => q.year === y)) {
      count++
      for (const i of impacts.get(p.id)!.served.keys()) if (pop.region[i] === r) served.add(i)
    }
    let gained = 0
    for (const i of served) gained += pop.pop[i]
    steps.push({ year: y, share: people ? (beyond - gained) / people : 0, beyond: beyond - gained, projects: count })
  }
  return { now, steps }
}
