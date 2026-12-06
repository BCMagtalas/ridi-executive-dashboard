// Builds src/data/regions.geo.json from the province/district boundary files of
// faeldon/philippines-json-maps (MIT, https://github.com/faeldon/philippines-json-maps).
//
// Usage:
//   node scripts/build-geo.mjs <dir with provdists-region-*.0.001.json files>
//
// Each region file holds its provinces; they are merged into one shape per region
// so the map draws region borders only. Run it again when the source data changes.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { topology } from 'topojson-server'
import { merge } from 'topojson-client'

const PSGC_TO_CODE = {
  100000000: 'R01',
  200000000: 'R02',
  300000000: 'R03',
  400000000: 'R04A',
  500000000: 'R05',
  600000000: 'R06',
  700000000: 'R07',
  800000000: 'R08',
  900000000: 'R09',
  1000000000: 'R10',
  1100000000: 'R11',
  1200000000: 'R12',
  1300000000: 'NCR',
  1400000000: 'CAR',
  1600000000: 'R13',
  1700000000: 'MIM',
  1800000000: 'NIR',
  1900000000: 'BARMM',
}

const dir = process.argv[2]
if (!dir) {
  console.error('Usage: node scripts/build-geo.mjs <source dir>')
  process.exit(1)
}

const objects = {}
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const fc = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  for (const f of fc.features) {
    const code = PSGC_TO_CODE[f.properties.adm1_psgc]
    if (!code) throw new Error(`Unknown region PSGC ${f.properties.adm1_psgc} in ${file}`)
    ;(objects[code] ??= { type: 'FeatureCollection', features: [] }).features.push(f)
  }
}

const simplified = topology(objects, 1e5)

const round = (n) => Math.round(n * 1e4) / 1e4
const roundCoords = (c) => (typeof c[0] === 'number' ? c.map(round) : c.map(roundCoords))

const features = Object.keys(PSGC_TO_CODE)
  .map((k) => PSGC_TO_CODE[k])
  .map((code) => {
    const geom = merge(simplified, simplified.objects[code].geometries)
    return {
      type: 'Feature',
      properties: { code },
      geometry: { type: geom.type, coordinates: roundCoords(geom.coordinates) },
    }
  })

const out = { type: 'FeatureCollection', features }
writeFileSync('src/data/regions.geo.json', JSON.stringify(out))
console.log(`Wrote ${features.length} regions, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`)
