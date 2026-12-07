// Bridge criticality: for every bridge on the bridges layer, how many people's fastest route to
// the nearest hospital or town centre crosses it, and how much longer a trip across it takes
// if it closes (the detour around it by road and ferry).
//
// Usage:
//   node --max-old-space-size=16000 scripts/build-bridges.mjs <roads.geojsonl> <bridge-lines.geojson> [--engine=dijkstra] [--out=path]
//
// roads.geojsonl is the network export described in build-travel.mjs. bridge-lines.geojson is
// the bridges layer as lines, before build-infra.mjs turns each into its middle point: the raw
// bridges.geojson that build-infra.mjs leaves in its work folder.
//
// Reads public/infra/bridges.geojson, population.json and the facility layers.
// Writes public/infra/bridges-critical.json, arrays in the order of bridges.geojson:
//   people.<target>: people (grid cells, Kontur) whose fastest route to the nearest facility
//     of that kind crosses the bridge
//   detour: extra minutes for a trip across the bridge if it is closed; -1 when no other route
//     within DETOUR_CAP minutes; null when the bridge's line did not match the network
//
// The detour is the bridge's own crossing replaced by the quickest way round, so it is the most a
// trip can lose: some people would turn to another facility instead.
//
// The routing is Whitebox's network service area tool (whitebox-network.mjs), the engine GeoLibre
// runs. --engine=dijkstra uses road-graph.mjs's own searches instead, which give the same figures:
// write it with --out=public/infra/bridges-dijkstra.json and run scripts/compare-bridges.mjs.

import { readFileSync, writeFileSync } from 'node:fs'
import { cellToLatLng } from 'h3-js'
import { CAP, Grid, Grow, WALK, km, loadGraph, makeDijkstra } from './road-graph.mjs'
import { bridgeDetours, bridgePeople, wbNetwork } from './whitebox-network.mjs'
import { ENGINE } from './travel-whitebox.mjs'

const DETOUR_CAP = 240
const TARGETS = [
  { id: 'hospitals', layers: ['hospitals'] },
  { id: 'town_centres', layers: ['town_halls'], kinds: ['Municipal hall', 'City hall', 'Provincial capitol'] },
]

const args = process.argv.slice(2)
const [path, linesPath] = args.filter((a) => !a.startsWith('--'))
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const engine = opt('engine', 'whitebox')
const outPath = opt('out', 'public/infra/bridges-critical.json')
if (!path || !linesPath || !['whitebox', 'dijkstra'].includes(engine))
  throw new Error('usage: node scripts/build-bridges.mjs roads.geojsonl bridge-lines.geojson [--engine=whitebox|dijkstra] [--out=path]')

const g = await loadGraph(path, { keepIds: true })
const { N, deg, adj, adjW, snaps } = g

// 1. Bridge lines onto the network: each matched segment's adjacency slots carry its bridge
const layer = JSON.parse(readFileSync('public/infra/bridges.geojson', 'utf8')).features
const F = layer.length
const pts = new Grid(
  Float64Array.from(layer, (f) => f.geometry.coordinates[0]),
  Float64Array.from(layer, (f) => f.geometry.coordinates[1]),
)
const adjF = new Int32Array(adj.length).fill(-1)
const slot = (a, b) => {
  for (let k = deg[a]; k < deg[a + 1]; k++) if (adj[k] === b) return k
  return -1
}
/** Per bridge, its lines as [first node, last node, minutes to cross] */
const spans = Array.from({ length: F }, () => [])
let lines = 0
let matched = 0
for (const f of JSON.parse(readFileSync(linesPath, 'utf8')).features) {
  if (!f.geometry) continue
  const parts = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates]
  for (const p of parts) {
    if (p.length < 2) continue
    lines++
    // Middle of the line, as build-infra.mjs places the bridge's point
    const seg = p.slice(1).map((b, i) => km(p[i][0], p[i][1], b[0], b[1]))
    let at = seg.reduce((a, b) => a + b, 0) / 2
    let i = 0
    while (i < seg.length - 1 && at > seg[i]) at -= seg[i++]
    const t = seg[i] ? at / seg[i] : 0
    const mx = p[i][0] + (p[i + 1][0] - p[i][0]) * t
    const my = p[i][1] + (p[i + 1][1] - p[i][1]) * t
    const near = pts.nearest(mx, my, 0.15)
    if (near.i < 0) continue // dropped from the layer (outside the country)
    const b = near.i
    const nodes = p.map(([x, y]) => g.nodeAt(x, y))
    let mins = 0
    let ok = true
    for (let j = 1; j < nodes.length; j++) {
      const k = nodes[j - 1] >= 0 && nodes[j] >= 0 ? slot(nodes[j - 1], nodes[j]) : -1
      const r = k >= 0 ? slot(nodes[j], nodes[j - 1]) : -1
      if (k < 0 || r < 0) {
        ok = false
        continue
      }
      adjF[k] = b
      adjF[r] = b
      mins += adjW[k]
    }
    if (ok && nodes[0] !== nodes[nodes.length - 1]) {
      spans[b].push([nodes[0], nodes[nodes.length - 1], mins])
      matched++
    }
  }
}
g.forget()
console.log(`${lines} bridge lines, ${matched} matched to the network; ${spans.filter((s) => s.length).length} of ${F} bridges`)

// 2. Grid cells: people and how they reach the network
const POP = JSON.parse(readFileSync('public/infra/population.json', 'utf8'))
const M = POP.h3.length
const cLon = new Float64Array(M)
const cLat = new Float64Array(M)
const cSnap = []
POP.h3.forEach((h, i) => {
  const [la, lo] = cellToLatLng(h)
  cLon[i] = lo
  cLat[i] = la
  cSnap.push(snaps(lo, la))
})

// The facilities of each kind
const facs = TARGETS.map((T) => {
  const pts = []
  for (const id of T.layers)
    for (const f of JSON.parse(readFileSync(`public/infra/${id}.geojson`, 'utf8')).features) {
      if (T.kinds && !T.kinds.includes(f.properties.kind)) continue
      pts.push(f.geometry.coordinates)
    }
  return pts
})

if (engine === 'whitebox') {
  const out = { detourCap: DETOUR_CAP, engine: ENGINE, people: {}, detour: null }
  const fac = facs.map((pts) => pts.map(([x, y]) => ({ x, y, s: snaps(x, y) })))
  const net = wbNetwork(g, adjF, [cSnap, ...fac.map((F_) => F_.map((f) => f.s))])
  const cells = { lon: cLon, lat: cLat, pop: POP.pop, snap: cSnap }
  for (let j = 0; j < TARGETS.length; j++) {
    console.time(TARGETS[j].id)
    const walk = new Grid(Float64Array.from(facs[j], (p) => p[0]), Float64Array.from(facs[j], (p) => p[1]))
    const people = await bridgePeople(net, F, cells, fac[j], walk, WALK, CAP)
    out.people[TARGETS[j].id] = Array.from(people, Math.round)
    console.timeEnd(TARGETS[j].id)
    console.log(`  ${people.filter((x) => x > 0).length} bridges carry someone's fastest route`)
  }
  console.time('detours')
  out.detour = await bridgeDetours(net, F, spans, DETOUR_CAP)
  console.timeEnd('detours')
  writeFileSync(outPath, JSON.stringify(out))
  console.log(`Wrote ${outPath} (${(JSON.stringify(out).length / 1e3).toFixed(0)} kB)`)
  process.exit(0)
}

// 3. People routed over each bridge: the shortest-path tree from every facility, loaded with
// each cell's people at the node it enters by, summed from the leaves up
const D = makeDijkstra(g, { track: true })
const out = { detourCap: DETOUR_CAP, engine: 'Dijkstra (road-graph.mjs)', people: {}, detour: null }
const load = new Float64Array(N)
for (const T of TARGETS) {
  console.time(T.id)
  const pts = facs[TARGETS.indexOf(T)]
  const fx = pts.map((p) => p[0])
  const fy = pts.map((p) => p[1])
  const sources = []
  for (let j = 0; j < fx.length; j++) sources.push(...snaps(fx[j], fy[j]))
  D.run(sources)
  const fac = new Grid(Float64Array.from(fx), Float64Array.from(fy))
  load.fill(0)
  for (let i = 0; i < M; i++) {
    let best = -1
    let t = Infinity
    for (const [n, w] of cSnap[i])
      if (w + D.dist[n] < t) {
        t = w + D.dist[n]
        best = n
      }
    if (best < 0 || t > CAP) continue
    // Walking straight there is quicker: no road, no bridge
    const w = fac.nearest(cLon[i], cLat[i], WALK)
    if (w.i >= 0 && (w.d / WALK) * 60 <= t) continue
    load[best] += POP.pop[i]
  }
  const people = new Float64Array(F)
  for (let s = D.settled - 1; s >= 0; s--) {
    const u = D.order[s]
    const p = D.pred[u]
    if (p < 0 || !load[u]) continue
    load[p] += load[u]
    // Count a bridge once per route: on the segment nearest the facility, where the parent's
    // segment is no longer on the same bridge
    const b = adjF[D.via[u]]
    if (b >= 0 && (D.pred[p] < 0 || adjF[D.via[p]] !== b)) people[b] += load[u]
  }
  out.people[T.id] = Array.from(people, Math.round)
  console.timeEnd(T.id)
  console.log(`  ${people.filter((x) => x > 0).length} bridges carry someone's fastest route`)
}

// 4. Detours: the quickest way from one end of the bridge to the other with the bridge closed,
// searched from both ends at once so a bridge with nothing beyond it is settled quickly
class Heap {
  constructor() {
    this.n = new Int32Array(1 << 16)
    this.d = new Float32Array(1 << 16)
    this.size = 0
  }
  push(n, d) {
    if (this.size === this.n.length) {
      const a = new Int32Array(this.size * 2)
      a.set(this.n)
      const b = new Float32Array(this.size * 2)
      b.set(this.d)
      this.n = a
      this.d = b
    }
    let i = this.size++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.d[p] <= d) break
      this.n[i] = this.n[p]
      this.d[i] = this.d[p]
      i = p
    }
    this.n[i] = n
    this.d[i] = d
  }
  pop() {
    const top = this.n[0]
    const n = this.n[--this.size]
    const d = this.d[this.size]
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= this.size) break
      if (c + 1 < this.size && this.d[c + 1] < this.d[c]) c++
      if (this.d[c] >= d) break
      this.n[i] = this.n[c]
      this.d[i] = this.d[c]
      i = c
    }
    this.n[i] = n
    this.d[i] = d
    return top
  }
}
const dF = new Float32Array(N).fill(Infinity)
const dB = new Float32Array(N).fill(Infinity)
const touched = new Grow(Int32Array)
const hF = new Heap()
const hB = new Heap()
let expanded = 0
function around(bridge, s, t) {
  hF.size = 0
  hB.size = 0
  dF[s] = 0
  dB[t] = 0
  touched.push(s)
  touched.push(t)
  hF.push(s, 0)
  hB.push(t, 0)
  let best = Infinity
  while (hF.size && hB.size) {
    if (hF.d[0] + hB.d[0] >= Math.min(best, DETOUR_CAP)) break
    const fwd = hF.size <= hB.size
    const h = fwd ? hF : hB
    const mine = fwd ? dF : dB
    const other = fwd ? dB : dF
    const d0 = h.d[0]
    const u = h.pop()
    if (d0 > mine[u]) continue
    expanded++
    for (let k = deg[u]; k < deg[u + 1]; k++) {
      if (adjF[k] === bridge) continue
      const v = adj[k]
      const d = d0 + adjW[k]
      if (d < mine[v]) {
        if (mine[v] === Infinity && other[v] === Infinity) touched.push(v)
        mine[v] = d
        h.push(v, d)
        if (other[v] < Infinity && d + other[v] < best) best = d + other[v]
      }
    }
  }
  for (let i = 0; i < touched.n; i++) {
    dF[touched.a[i]] = Infinity
    dB[touched.a[i]] = Infinity
  }
  touched.n = 0
  return best
}
console.time('detours')
const detour = new Array(F).fill(null)
let cut = 0
for (let b = 0; b < F; b++) {
  if (!spans[b].length) continue
  let extra = Infinity
  for (const [s, t, mins] of spans[b]) extra = Math.min(extra, around(b, s, t) - mins)
  if (extra === Infinity || extra > DETOUR_CAP) {
    detour[b] = -1
    cut++
  } else detour[b] = Math.max(0, Math.round(extra))
  if (b % 2000 === 0) console.log(`  ${b} of ${F}, ${(expanded / 1e6).toFixed(1)}M nodes expanded`)
}
console.timeEnd('detours')
console.log(`${cut} bridges with no other route within ${DETOUR_CAP} min`)
out.detour = detour
writeFileSync(outPath, JSON.stringify(out))
console.log(`Wrote ${outPath} (${(JSON.stringify(out).length / 1e3).toFixed(0)} kB)`)
