import type { FeatureCollection } from 'geojson'
import regionsGeo from '../data/regions.geo.json'

export const regions = regionsGeo as FeatureCollection
// Plain longitude/latitude box; d3's spherical bounds misread the RFC 7946 ring order
const bbox = (c: unknown, b = [Infinity, Infinity, -Infinity, -Infinity]): number[] => {
  if (Array.isArray(c) && typeof c[0] === 'number') {
    b[0] = Math.min(b[0], c[0])
    b[1] = Math.min(b[1], c[1] as number)
    b[2] = Math.max(b[2], c[0])
    b[3] = Math.max(b[3], c[1] as number)
  } else if (Array.isArray(c)) for (const x of c) bbox(x, b)
  return b
}
export const REGION_BOUNDS = Object.fromEntries(
  regions.features.map((f) => {
    const [x0, y0, x1, y1] = bbox((f.geometry as { coordinates: unknown }).coordinates)
    return [f.properties!.code as string, [[x0, y0], [x1, y1]] as [[number, number], [number, number]]]
  }),
)
export const PH: [[number, number], [number, number]] = [
  [116.9, 4.6],
  [126.6, 21.1],
]
/** Population density classes, people per km² */
export const POP_CLASSES = [
  { min: 0, color: '#f4f2ef', label: 'Under 50' },
  { min: 50, color: '#e2ddd6', label: '50–199' },
  { min: 200, color: '#c9c1b6', label: '200–499' },
  { min: 500, color: '#a99e90', label: '500–1,499' },
  { min: 1500, color: '#857868', label: '1,500–4,999' },
  { min: 5000, color: '#5e5244', label: '5,000 or more' },
]

