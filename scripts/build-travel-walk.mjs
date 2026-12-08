// Walking time from every populated grid cell to the nearest school, added to travel.json as the
// target schools_walk.
//
// The studies that tie distance to school attendance and learning measure the walk (Kent et al. 2026,
// Transport Reviews, a systematic review: 14 minutes on average; Kenya's government standard of 24
// minutes; poorer learning beyond 30 minutes in Ghana; lower participation beyond 45 in Tanzania; see
// docs/access-literature-review.md), so school reach is scored on foot rather than at vehicle speeds.
// The network is build-travel.mjs's, every road at 5 km/h and no ferries (road-graph.mjs, walk).
//
// Usage: node --max-old-space-size=16000 scripts/build-travel-walk.mjs <roads.geojsonl>
// Run after build-travel.mjs; INFRA_DIR as there.

import { readFileSync, writeFileSync } from 'node:fs'
import { cellToLatLng } from 'h3-js'
import { CAP, Grid, WALK, loadGraph, makeDijkstra } from './road-graph.mjs'
const INFRA = process.env.INFRA_DIR ?? 'public/infra'

const path = process.argv[2]
if (!path) throw new Error('usage: node scripts/build-travel-walk.mjs roads.geojsonl')
const travelPath = `${INFRA}/travel.json`
const travel = JSON.parse(readFileSync(travelPath, 'utf8'))

const g = await loadGraph(path, { walk: true })
const POP = JSON.parse(readFileSync(`${INFRA}/population.json`, 'utf8'))
const M = POP.h3.length
const pts = JSON.parse(readFileSync(`${INFRA}/schools.geojson`, 'utf8')).features.map((f) => f.geometry.coordinates)
const sources = []
for (const [x, y] of pts) sources.push(...g.snaps(x, y))
const { dist, run } = makeDijkstra(g)
run(sources)
const fac = new Grid(Float64Array.from(pts, (p) => p[0]), Float64Array.from(pts, (p) => p[1]))
const minutes = new Uint16Array(M)
let within30 = 0
let people = 0
let all = 0
for (let i = 0; i < M; i++) {
  const [la, lo] = cellToLatLng(POP.h3[i])
  let v = Infinity
  for (const [n, w] of g.snaps(lo, la)) v = Math.min(v, w + dist[n])
  const s = fac.nearest(lo, la, WALK)
  if (s.i >= 0) v = Math.min(v, (s.d / WALK) * 60)
  minutes[i] = v <= CAP ? Math.round(v) : 65535
  all += POP.pop[i]
  if (v <= 30) {
    within30++
    people += POP.pop[i]
  }
}
travel.targets.schools_walk = Buffer.from(minutes.buffer).toString('base64')
travel.counts.schools_walk = pts.length
travel.walkTargets = ['schools_walk']
writeFileSync(travelPath, JSON.stringify(travel))
console.log(`schools on foot: ${within30} of ${M} cells, ${((people / all) * 100).toFixed(1)}% of people within 30 min; wrote ${travelPath}`)
