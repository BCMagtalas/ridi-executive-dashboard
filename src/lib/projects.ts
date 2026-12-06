import type { Feature, FeatureCollection } from 'geojson'
import { computeAccess, accessTarget } from './access'
import { km, loadLineIndex, loadPoints, loadPopulation, regionAt, type Population } from './infraData'

/*
 * Proposed projects: drawn on the map, measured against the population grid and
 * the mapped network, and kept in the browser as a pipeline.
 */

export interface ProjectKind {
  id: string
  label: string
  geom: 'point' | 'line'
  /** access target a new facility improves */
  target?: string
  /** corridor half-width for lines, km */
  corridor?: number
  /** existing layer the line extends */
  network?: string
}

export const PROJECT_KINDS: ProjectKind[] = [
  { id: 'hospitals', label: 'Hospital', geom: 'point', target: 'hospitals' },
  { id: 'health_centres', label: 'Clinic or health centre', geom: 'point', target: 'health' },
  { id: 'schools', label: 'School', geom: 'point', target: 'schools' },
  { id: 'universities', label: 'University or college', geom: 'point', target: 'universities' },
  { id: 'ports', label: 'Port or ferry terminal', geom: 'point', target: 'ports' },
  { id: 'airports', label: 'Airport', geom: 'point', target: 'airports' },
  { id: 'power_plants', label: 'Power plant', geom: 'point' },
  { id: 'substations', label: 'Substation', geom: 'point', target: 'substations' },
  { id: 'water_works', label: 'Water treatment', geom: 'point', target: 'water_works' },
  { id: 'telecom', label: 'Telecom tower', geom: 'point', target: 'telecom' },
  { id: 'roads', label: 'Road', geom: 'line', corridor: 2, network: 'roads' },
  { id: 'rail', label: 'Railway', geom: 'line', corridor: 5, network: 'rail' },
  { id: 'power_lines', label: 'Transmission line', geom: 'line', corridor: 5, network: 'power_lines' },
]

export const projectKind = (id: string) => PROJECT_KINDS.find((k) => k.id === id) ?? PROJECT_KINDS[0]

export const STATUSES = ['Proposed', 'Approved', 'Under construction', 'Completed'] as const
export type Status = (typeof STATUSES)[number]

export interface Project {
  id: string
  name: string
  kind: string
  status: Status
  /** PHP million */
  cost: number | null
  /** year the project is expected to open */
  year: number | null
  coords: [number, number][]
}

const KEY = 'ridi-pipeline-v1'

export function loadPipeline(): Project[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.filter(isProject) : []
  } catch {
    return []
  }
}

export function savePipeline(ps: Project[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ps))
  } catch {
    /* storage full or blocked: the pipeline still works for this visit */
  }
}

function isProject(p: unknown): p is Project {
  const o = p as Project
  return !!o && typeof o.id === 'string' && typeof o.kind === 'string' && Array.isArray(o.coords) && o.coords.every((c) => Array.isArray(c) && c.length === 2 && c.every(Number.isFinite))
}

const nf = new Intl.NumberFormat('en-US')
/** PHP million as text: ₱850 million, ₱1.2 billion */
export const peso = (m: number) => (m >= 1000 ? `₱${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} billion` : `₱${nf.format(Math.round(m))} million`)

export const newId = () => Math.random().toString(36).slice(2, 10)

/** Line length in km */
export function lengthKm(coords: [number, number][]) {
  let s = 0
  for (let i = 1; i < coords.length; i++) s += km(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
  return s
}

/** Points every step km along a line, ends included */
function densify(coords: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < coords.length; i++) {
    out.push(coords[i])
    if (i + 1 < coords.length) {
      const [x, y] = coords[i]
      const [x2, y2] = coords[i + 1]
      const n = Math.floor(km(x, y, x2, y2) / step)
      for (let s = 1; s <= n; s++) out.push([x + ((x2 - x) * s) / (n + 1), y + ((y2 - y) * s) / (n + 1)])
    }
  }
  return out
}

/** Distance in km from a point to a polyline, on a local flat projection */
function distToLine(lon: number, lat: number, coords: [number, number][]) {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180)
  const ky = 110.57
  let best = Infinity
  for (let i = 0; i < coords.length; i++) {
    const ax = (coords[i][0] - lon) * kx
    const ay = (coords[i][1] - lat) * ky
    if (i + 1 === coords.length) {
      best = Math.min(best, Math.hypot(ax, ay))
      break
    }
    const bx = (coords[i + 1][0] - lon) * kx
    const by = (coords[i + 1][1] - lat) * ky
    const dx = bx - ax
    const dy = by - ay
    const L = dx * dx + dy * dy
    const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy))
  }
  return best
}

/** Grid cells within r km of a point or line */
function cellsNear(pop: Population, coords: [number, number][], r: number): Map<number, number> {
  const out = new Map<number, number>()
  if (coords.length === 1) {
    const [x, y] = coords[0]
    for (const i of pop.index.within(x, y, r)) out.set(i, km(x, y, pop.index.lon[i], pop.index.lat[i]))
    return out
  }
  const seen = new Set<number>()
  for (const [x, y] of densify(coords, 1)) for (const i of pop.index.within(x, y, r + 1)) seen.add(i)
  for (const i of seen) {
    const d = distToLine(pop.index.lon[i], pop.index.lat[i], coords)
    if (d <= r) out.set(i, d)
  }
  return out
}

export interface Impact {
  region: string | null
  regions: string[]
  /** people within 2, 5 and 10 km (points) or within the corridor (lines) */
  near: number[]
  /** threshold used for "newly served", km */
  threshold: number
  /** grid cells that move inside the threshold */
  served: Map<number, number>
  servedPeople: number
  /** line projects */
  lengthKm?: number
  corridorPeople?: number
  facilities?: { id: string; label: string; n: number }[]
  /** power plants: distance to the grid */
  grid?: { line: number; substation: number }
}

/**
 * What a project changes. A facility serves the people now beyond the planning
 * threshold for its kind who would fall inside it. A line serves the people in its
 * corridor who are now farther than the corridor width from the existing network.
 */
export async function projectImpact(p: Project, thresholdFor?: (target: string) => number): Promise<Impact | null> {
  if (!p.coords.length) return null
  const kind = projectKind(p.kind)
  const pop = await loadPopulation()
  const [x, y] = p.coords[0]
  const regionsOf = (cells: Map<number, number>) => [...new Set([...cells.keys()].map((i) => pop.regions[pop.region[i]]))]
  const sum = (cells: Iterable<number>) => {
    let n = 0
    for (const i of cells) n += pop.pop[i]
    return n
  }

  if (kind.geom === 'point') {
    const near = [2, 5, 10].map((r) => sum(cellsNear(pop, [p.coords[0]], r).keys()))
    const base: Impact = { region: regionAt(pop, x, y), regions: [], near, threshold: 0, served: new Map(), servedPeople: 0 }
    if (kind.target) {
      const a = await computeAccess(kind.target)
      const T = thresholdFor?.(kind.target) ?? accessTarget(kind.target).km
      const served = new Map<number, number>()
      for (const [i, d] of cellsNear(pop, [p.coords[0]], T)) if (a.dist[i] > T) served.set(i, d)
      base.threshold = T
      base.served = served
      base.servedPeople = sum(served.keys())
    }
    if (kind.id === 'power_plants') {
      const [lines, subs] = await Promise.all([loadLineIndex('power_lines'), loadPoints('substations')])
      base.grid = { line: lines.nearest(x, y, 600).d, substation: subs.index.nearest(x, y, 600).d }
    }
    return base
  }

  if (p.coords.length < 2) return null
  const c = kind.corridor ?? 2
  const corridor = cellsNear(pop, p.coords, c)
  const net = await loadLineIndex(kind.network ?? kind.id)
  const served = new Map<number, number>()
  for (const [i, d] of corridor) if (net.nearest(pop.index.lon[i], pop.index.lat[i], c + 1).d > c) served.set(i, d)
  const facilities = await Promise.all(
    [
      ['hospitals', 'Hospitals'],
      ['schools', 'Schools'],
      ['ports', 'Ports'],
    ].map(async ([id, label]) => {
      const L = await loadPoints(id)
      const hit = new Set<number>()
      for (const [px, py] of densify(p.coords, 1)) for (const i of L.index.within(px, py, c + 1)) if (distToLine(L.index.lon[i], L.index.lat[i], p.coords) <= c) hit.add(i)
      return { id, label, n: hit.size }
    }),
  )
  const corridorPeople = sum(corridor.keys())
  return {
    region: regionAt(pop, x, y),
    regions: regionsOf(corridor),
    near: [corridorPeople],
    threshold: c,
    served,
    servedPeople: sum(served.keys()),
    lengthKm: lengthKm(p.coords),
    corridorPeople,
    facilities,
  }
}

/** People newly served across a set of projects, counting overlaps once per kind */
export async function pipelineServed(items: { p: Project; impact: Impact | null }[]) {
  const pop = await loadPopulation()
  const byKind = new Map<string, Set<number>>()
  for (const { p, impact } of items) {
    if (!impact) continue
    const key = projectKind(p.kind).target ?? p.kind
    let s = byKind.get(key)
    if (!s) byKind.set(key, (s = new Set()))
    for (const i of impact.served.keys()) s.add(i)
  }
  const out = new Map<string, number>()
  for (const [k, cells] of byKind) {
    let n = 0
    for (const i of cells) n += pop.pop[i]
    out.set(k, n)
  }
  return out
}

/** A circle as a polygon, for a facility's service radius */
export function circle(lon: number, lat: number, r: number, n = 72): Feature {
  const ring: [number, number][] = []
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI
    ring.push([lon + (r / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a), lat + (r / 110.57) * Math.sin(a)])
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }
}

export function projectFeature(p: Project): Feature {
  const kind = projectKind(p.kind)
  return {
    type: 'Feature',
    properties: { id: p.id, name: p.name, kind: kind.label, status: p.status, cost: p.cost, year: p.year },
    geometry: kind.geom === 'point' ? { type: 'Point', coordinates: p.coords[0] } : { type: 'LineString', coordinates: p.coords },
  }
}

/** The pipeline as GeoJSON, for GIS or for loading back in */
export function pipelineGeoJSON(ps: Project[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: ps
      .filter((p) => p.coords.length >= (projectKind(p.kind).geom === 'point' ? 1 : 2))
      .map((p) => {
        const f = projectFeature(p)
        f.properties = { ...f.properties, kind: p.kind }
        return f
      }),
  }
}

/** Projects from a GeoJSON file written by pipelineGeoJSON (or any point and line features) */
export function projectsFromGeoJSON(fc: FeatureCollection): Project[] {
  const out: Project[] = []
  for (const f of fc.features ?? []) {
    const g = f.geometry
    const pr = (f.properties ?? {}) as Record<string, unknown>
    const kindId = PROJECT_KINDS.some((k) => k.id === pr.kind) ? String(pr.kind) : g?.type === 'Point' ? 'hospitals' : 'roads'
    let coords: [number, number][] = []
    if (g?.type === 'Point') coords = [[g.coordinates[0], g.coordinates[1]]]
    else if (g?.type === 'LineString') coords = g.coordinates.map((c) => [c[0], c[1]] as [number, number])
    else continue
    if (projectKind(kindId).geom === 'point' && g.type !== 'Point') continue
    if (projectKind(kindId).geom === 'line' && g.type !== 'LineString') continue
    out.push({
      id: newId(),
      name: typeof pr.name === 'string' && pr.name ? pr.name : `Imported ${projectKind(kindId).label.toLowerCase()}`,
      kind: kindId,
      status: STATUSES.includes(pr.status as Status) ? (pr.status as Status) : 'Proposed',
      cost: Number.isFinite(Number(pr.cost)) && pr.cost !== null && pr.cost !== '' ? Number(pr.cost) : null,
      year: Number.isFinite(Number(pr.year)) && pr.year !== null && pr.year !== '' ? Number(pr.year) : null,
      coords,
    })
  }
  return out.filter(isProject)
}
