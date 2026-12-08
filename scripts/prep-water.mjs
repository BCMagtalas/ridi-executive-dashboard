// Safely managed drinking water and water on premises by province, 2020, from Greenwood et al. 2024
// (Science 385, "Mapping safe drinking water use in low- and middle-income countries"; code and
// predictions: github.com/EawagPHH/mapping-safe-drinking-water-use-LMICs v1.0, Zenodo 10.5281/zenodo.10890028,
// MIT). Their model predicts, for each GADM 3.6 level-1 unit, the share of people using safely
// managed drinking water services (SDG 6.1.1: an improved source on premises, available when
// needed, free of E. coli) and the share of each component; this keeps the whole and the
// on-premises component, the published stand-in for a household connection.
//
// GADM 3.6 predates three splits; a new province takes its parent's value: Davao Occidental (from
// Davao del Sur, 2013) and Maguindanao del Norte and del Sur (from Maguindanao, 2022).
//
// Usage: node scripts/prep-water.mjs <SMDWPredictions_proportionAndNumberOfPeople.csv> <Fullprediction_Access_.csv>
// writes scripts/data/water-greenwood-2020.json, which build-sector-access.mjs reads.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const [smdwPath, accessPath] = process.argv.slice(2)
if (!accessPath) throw new Error('usage: node scripts/prep-water.mjs <SMDWPredictions_proportionAndNumberOfPeople.csv> <Fullprediction_Access_.csv>')

// A plain CSV reader: quoted fields, no embedded newlines; the files are Latin-1
function csv(path) {
  const lines = readFileSync(path, 'latin1').trim().split(/\r?\n/)
  const split = (l) => [...l.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].slice(0, -1).map((m) => m[2] ?? m[1])
  const head = split(lines[0])
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])))
}
const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')
const RENAME = { 'compostela-valley': ['davao-de-oro'], 'north-cotabato': ['cotabato'], 'metropolitan-manila': ['metro-manila'], 'davao-del-sur': ['davao-del-sur', 'davao-occidental'], maguindanao: ['maguindanao-del-norte', 'maguindanao-del-sur'] }

const premises = Object.fromEntries(csv(accessPath).filter((r) => r.GID_0 === 'PHL').map((r) => [r.GID_1, Number(r.predict)]))
const out = {}
for (const r of csv(smdwPath).filter((r) => r.GID_0 === 'PHL')) {
  const v = { gid: r.GID_1, safe: +Number(r['predict.x']).toFixed(4), p25: +Number(r.percentile25).toFixed(4), p75: +Number(r.percentile75).toFixed(4), premises: +premises[r.GID_1].toFixed(4) }
  for (const s of RENAME[slug(r.region)] ?? [slug(r.region)]) out[s] = v
}
mkdirSync('scripts/data', { recursive: true })
writeFileSync(
  'scripts/data/water-greenwood-2020.json',
  JSON.stringify({ source: 'Greenwood et al. 2024, Science; EawagPHH/mapping-safe-drinking-water-use-LMICs v1.0 (MIT), GADM 3.6 level 1, 2020', provinces: out }, null, 1),
)
console.log(`${Object.keys(out).length} provinces`)
