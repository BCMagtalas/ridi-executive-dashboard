// Routing for build-travel.mjs by Whitebox's network service area tool (geolibre-wasm, the
// WebAssembly build GeoLibre runs): one run per kind of facility from all of them at once, with
// output_mode=nodes giving each node of the network its minutes to the nearest one. (Closest
// facility gives the same times but searches from each of 56,842 cells in turn, hours for the
// country.)
//
// The network is road-graph.mjs's graph, handed to Whitebox as lines:
// - Chains of road between junctions become one straight line each (13 million vertices down to
//   about 1.5 million junctions, so the country fits in WebAssembly memory). Whitebox measures a
//   line's length in metres and multiplies it by edge_cost_field, so each line's `cost` is its
//   true minutes divided by the straight line's length: the times are those of the full roads.
// - Ferries are already edges of that graph, with their waiting time on the links to the landings.
// - Walking from a cell and from a facility to the road are lines too, linking the same road nodes
//   as the graph's snaps. A cell's are one-way into the cell, so no route walks through it, and
//   its time is read off its node. A facility's are two-way: Whitebox places an origin on the
//   nearest line rather than at the node, so from one-way lines it would follow only the first
//   (and a route through a facility never beats that facility itself).
// - A facility with no road within reach is no origin: Whitebox would place it on whatever line is
//   nearest, however far. Walking straight to it still counts, in build-travel.mjs.
//
// It matches the Dijkstra in road-graph.mjs to the minute on every cell (scripts/compare-travel.mjs),
// and takes about 50 minutes for the country, schools (51,000 of them) about half of that.

import { readFileSync } from 'node:fs'
import { CAP, km } from './road-graph.mjs'
import { initTools, runTool } from '../node_modules/geolibre-wasm/tools.mjs'

export const ENGINE = 'Whitebox network_service_area (geolibre-wasm)'
export const r6 = (v) => Math.round(v * 1e6) / 1e6
export const keyOf = (x, y) => `${r6(x)},${r6(y)}`
const lineCost = (a, b, minutes) => minutes / Math.max(1, km(a[0], a[1], b[0], b[1]) * 1000)
/** A network line for Whitebox: `cost` per metre of the straight line, so its cost is `minutes` */
export const lineJSON = (a, b, minutes, ow = 0) => JSON.stringify({ type: 'Feature', properties: { cost: Number(lineCost(a, b, minutes).toPrecision(6)), ow }, geometry: { type: 'LineString', coordinates: [a, b] } })

/**
 * The graph's chains of road between kept nodes, each once from its lower end, as
 * { u, v, w: minutes, k: the adjacency slot it leaves u by }. Loops back to the same node, and
 * chains whose ends round to the same point, are dropped.
 */
export function chains(g, keep) {
  const { N, deg, adj, adjW, lon, lat } = g
  const out = []
  for (let u = 0; u < N; u++) {
    if (!keep[u]) continue
    for (let k = deg[u]; k < deg[u + 1]; k++) {
      let prev = u
      let v = adj[k]
      let w = adjW[k]
      let ok = true
      while (!keep[v]) {
        const s0 = deg[v]
        const next = adj[s0] !== prev ? s0 : adj[s0 + 1] !== prev ? s0 + 1 : -1
        if (next < 0) {
          ok = false
          break
        }
        w += adjW[next]
        prev = v
        v = adj[next]
        if (v === u) break
      }
      if (!ok || v <= u) continue
      if (r6(lon[u]) === r6(lon[v]) && r6(lat[u]) === r6(lat[v])) continue
      out.push({ u, v, w, k })
    }
  }
  return out
}

/** Whitebox's service area from origins ([lon, lat]) over lines (lineJSON strings): minutes per node, by keyOf */
let ready = null
export async function serviceArea(lines, origins, maxCost) {
  ready ??= initTools(readFileSync('node_modules/geolibre-wasm/geolibre-cli.wasm'))
  await ready
  const enc = new TextEncoder()
  const network = enc.encode(`{"type":"FeatureCollection","features":[${lines.join(',')}]}`)
  const pts = enc.encode(JSON.stringify({ type: 'FeatureCollection', features: origins.map((c, k) => ({ type: 'Feature', properties: { k }, geometry: { type: 'Point', coordinates: [r6(c[0]), r6(c[1])] } })) }))
  const r = await runTool('network_service_area', {
    args: ['--input=/work/net.geojson', '--origins=/work/fac.geojson', `--max_cost=${maxCost}`, '--output_mode=nodes', '--edge_cost_field=cost', '--one_way_field=ow', '--max_snap_distance=5', '--output=/work/out.geojson'],
    input: { 'net.geojson': network, 'fac.geojson': pts },
  })
  if (r.exitCode !== 0) throw new Error(`network_service_area: ${r.stdout.slice(-5).join(' ')}`)
  const cost = new Map()
  for (const f of JSON.parse(new TextDecoder().decode(r.files['out.geojson'])).features) {
    const k = keyOf(...f.geometry.coordinates)
    cost.set(k, Math.min(cost.get(k) ?? Infinity, f.properties.COST))
  }
  return cost
}

/**
 * g: the graph from loadGraph; cells: [lon, lat] per cell; cSnap: g.snaps of each cell;
 * targets: [{ id, pts: [[lon, lat], ...] }].
 * Calls done(id, t) with t[i] the minutes from cell i over the network (Infinity if none).
 */
export async function routeWhitebox(g, cells, cSnap, targets, done) {
  const { N, deg, lon, lat, snaps } = g
  const M = cells.length
  const fac = targets.map((T) => T.pts.map(([x, y]) => ({ x, y, s: snaps(x, y) })))

  // Keep junctions, dead ends and every node a cell or facility links to; contract the rest
  const keep = new Uint8Array(N)
  for (let i = 0; i < N; i++) if (deg[i + 1] - deg[i] !== 2) keep[i] = 1
  for (const s of cSnap) for (const [n] of s) keep[n] = 1
  for (const F of fac) for (const f of F) for (const [n] of f.s) keep[n] = 1

  const lines = []
  const R6 = (i) => [r6(lon[i]), r6(lat[i])]
  const ch = chains(g, keep)
  for (const c of ch) lines.push(lineJSON(R6(c.u), R6(c.v), c.w))
  // Walking between each cell and its road nodes, one way into the cell
  const cellPt = cells.map(([x, y]) => [r6(x), r6(y)])
  for (let i = 0; i < M; i++)
    for (const [n, minutes] of cSnap[i]) {
      const b = R6(n)
      if (b[0] === cellPt[i][0] && b[1] === cellPt[i][1]) continue
      lines.push(lineJSON(b, cellPt[i], minutes, 1))
    }
  console.log(`Whitebox network: ${ch.length} road and ferry lines, ${lines.length - ch.length} cell links`)

  for (let j = 0; j < targets.length; j++) {
    const facLines = []
    const facPts = []
    for (const f of fac[j]) {
      if (!f.s.length) continue
      const p = [r6(f.x), r6(f.y)]
      facPts.push(p)
      for (const [n, minutes] of f.s) {
        const a = R6(n)
        if (a[0] === p[0] && a[1] === p[1]) continue
        facLines.push(lineJSON(p, a, minutes))
      }
    }
    const cost = await serviceArea(facLines.length ? lines.concat(facLines) : lines, facPts, CAP)
    done(targets[j].id, Float64Array.from(cellPt, ([x, y]) => cost.get(keyOf(x, y)) ?? Infinity), facPts.length)
  }
}
