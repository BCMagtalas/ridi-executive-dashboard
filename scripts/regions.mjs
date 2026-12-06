// Region lookup shared by the data scripts: which region a lon/lat point falls in.
import { readFileSync } from 'node:fs'
import { geoArea, geoBounds, geoContains } from 'd3-geo'

// d3 reads polygons on the sphere, where ring order matters: the boundary file winds the
// RFC 7946 way (counter-clockwise), which d3 takes as everything outside the region
const rewind = (f) => {
  if (geoArea(f) <= 2 * Math.PI) return f
  const rev = (rings) => rings.map((ring) => [...ring].reverse())
  const g = f.geometry
  const coordinates = g.type === 'Polygon' ? rev(g.coordinates) : g.coordinates.map(rev)
  return { ...f, geometry: { ...g, coordinates } }
}

export const regions = JSON.parse(readFileSync('src/data/regions.geo.json', 'utf8')).features.map(rewind).map((f) => ({
  code: f.properties.code,
  feature: f,
  bounds: geoBounds(f),
  areaKm2: geoArea(f) * 6371.0088 ** 2,
}))

const inBounds = ([x, y], [[x0, y0], [x1, y1]]) => x >= x0 && x <= x1 && y >= y0 && y <= y1

/** Region code for a point; points just off the simplified coast (about 11 km) go to the nearest region */
export function regionOf(p) {
  for (const r of regions) if (inBounds(p, r.bounds) && geoContains(r.feature, p)) return r.code
  let best = null
  let bestD = Infinity
  for (const r of regions) {
    const [[x0, y0], [x1, y1]] = r.bounds
    const dx = Math.max(x0 - p[0], 0, p[0] - x1)
    const dy = Math.max(y0 - p[1], 0, p[1] - y1)
    const d = dx * dx + dy * dy
    if (d < bestD) {
      bestD = d
      best = r.code
    }
  }
  return bestD < 0.1 * 0.1 ? best : null
}
