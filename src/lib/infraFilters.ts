import type { Feature, FeatureCollection } from 'geojson'
import { loadLayer } from './infraData'

/*
 * Attribute filters on the infrastructure layers. A filter keeps the features whose
 * attribute matches any chosen option (or meets a minimum); no choice means no filter.
 */

export interface FilterOption {
  id: string
  label: string
  /** attribute values this option stands for */
  values?: (string | number)[]
  /** for minimum filters */
  min?: number
}

export interface FilterDef {
  layer: string
  prop: string
  type: 'set' | 'min'
  label: string
  options: FilterOption[]
}

export const FILTERS: FilterDef[] = [
  {
    layer: 'roads',
    prop: 'kind',
    type: 'set',
    label: 'Class',
    options: [
      { id: 'motorway', label: 'Expressway', values: ['motorway'] },
      { id: 'trunk', label: 'Trunk', values: ['trunk'] },
      { id: 'primary', label: 'Primary', values: ['primary'] },
    ],
  },
  {
    layer: 'rail',
    prop: 'kind',
    type: 'set',
    label: 'Type',
    options: [
      { id: 'rail', label: 'Heavy rail', values: ['rail', 'narrow_gauge'] },
      { id: 'light', label: 'Light rail', values: ['light_rail'] },
      { id: 'metro', label: 'Metro', values: ['subway', 'monorail'] },
    ],
  },
  {
    layer: 'ports',
    prop: 'kind',
    type: 'set',
    label: 'Type',
    options: [
      { id: 'port', label: 'Port', values: ['Port'] },
      { id: 'ferry', label: 'Ferry terminal', values: ['Ferry terminal'] },
    ],
  },
  {
    layer: 'power_plants',
    prop: 'kind',
    type: 'set',
    label: 'Source',
    options: [
      { id: 'solar', label: 'Solar', values: ['solar'] },
      { id: 'hydro', label: 'Hydro', values: ['hydro', 'water'] },
      { id: 'wind', label: 'Wind', values: ['wind'] },
      { id: 'geothermal', label: 'Geothermal', values: ['geothermal'] },
      { id: 'coal', label: 'Coal', values: ['coal'] },
      { id: 'oil', label: 'Oil and diesel', values: ['diesel', 'oil', 'bunker_fuel'] },
      { id: 'gas', label: 'Gas', values: ['gas'] },
      { id: 'bio', label: 'Biomass', values: ['biomass', 'biogas', 'biofuel', 'waste'] },
    ],
  },
  {
    layer: 'power_lines',
    prop: 'kv',
    type: 'min',
    label: 'At least',
    options: [
      { id: '69', label: '69 kV', min: 69 },
      { id: '115', label: '115 kV', min: 115 },
      { id: '230', label: '230 kV', min: 230 },
      { id: '500', label: '500 kV', min: 500 },
    ],
  },
  {
    layer: 'universities',
    prop: 'kind',
    type: 'set',
    label: 'Type',
    options: [
      { id: 'university', label: 'University', values: ['university'] },
      { id: 'college', label: 'College', values: ['college'] },
    ],
  },
  {
    layer: 'water_works',
    prop: 'kind',
    type: 'set',
    label: 'Type',
    options: [
      { id: 'water', label: 'Water', values: ['Water treatment'] },
      { id: 'waste', label: 'Wastewater', values: ['Wastewater treatment'] },
    ],
  },
]

export const filterFor = (layer: string) => FILTERS.find((f) => f.layer === layer)

/** Chosen option ids per layer */
export type Filters = Record<string, string[]>

export const isActive = (f: Filters, layer: string) => (f[layer]?.length ?? 0) > 0

/** MapLibre filter expression, or null for no filter */
export function mapFilter(f: Filters, layer: string): unknown[] | null {
  const def = filterFor(layer)
  const chosen = f[layer]
  if (!def || !chosen?.length) return null
  const opts = def.options.filter((o) => chosen.includes(o.id))
  if (def.type === 'min') return ['>=', ['to-number', ['get', def.prop], 0], Math.min(...opts.map((o) => o.min ?? 0))]
  return ['in', ['get', def.prop], ['literal', opts.flatMap((o) => o.values ?? [])]]
}

/** Whether a feature passes the layer's filter */
export function passes(f: Filters, layer: string, props: Record<string, unknown>) {
  const def = filterFor(layer)
  const chosen = f[layer]
  if (!def || !chosen?.length) return true
  const opts = def.options.filter((o) => chosen.includes(o.id))
  const v = props[def.prop]
  if (def.type === 'min') return Number(v ?? 0) >= Math.min(...opts.map((o) => o.min ?? 0))
  return opts.some((o) => o.values?.includes(v as string))
}

/** Count (points) or km (lines) per region for a layer under its filter */
export async function filteredTotals(layer: string, geom: 'point' | 'line', f: Filters): Promise<Record<string, number>> {
  const fc = await loadLayer(layer)
  const out: Record<string, number> = {}
  for (const feat of fc.features) {
    const p = (feat.properties ?? {}) as Record<string, unknown>
    if (!passes(f, layer, p)) continue
    if (geom === 'point') {
      const r = String(p.r ?? '')
      if (r) out[r] = (out[r] ?? 0) + 1
    } else if (p.rk && typeof p.rk === 'object') {
      for (const [r, km] of Object.entries(p.rk as Record<string, number>)) out[r] = (out[r] ?? 0) + km
    } else if (p.r) out[String(p.r)] = (out[String(p.r)] ?? 0) + Number(p.km ?? 0)
  }
  return out
}

/** Visible, filtered features of the given layers in one region, as one GeoJSON with a layer property */
export async function regionGeoJSON(layers: string[], code: string, f: Filters): Promise<FeatureCollection> {
  const features: Feature[] = []
  for (const id of layers) {
    const fc = await loadLayer(id)
    for (const feat of fc.features) {
      const p = (feat.properties ?? {}) as Record<string, unknown>
      const inRegion = p.r === code || (p.rk && typeof p.rk === 'object' && code in (p.rk as object))
      if (inRegion && passes(f, id, p)) features.push({ ...feat, properties: { layer: id, ...p } })
    }
  }
  return { type: 'FeatureCollection', features }
}
