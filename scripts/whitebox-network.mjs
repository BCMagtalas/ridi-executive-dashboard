// Whitebox's network service area tool (geolibre-wasm, the engine GeoLibre runs) on road-graph.mjs's
// network, for the bridge and planning builds: the contracted network of travel-whitebox.mjs with
// chosen nodes kept, so a bridge is lines of its own and every cell's and facility's road nodes are
// nodes of the network.
//
// Nearest facility, with the route: one run from all facilities of a kind at once gives every node
// its minutes to the nearest one. A node's route goes on through the neighbour whose minutes plus
// the link equal its own (or straight to a facility, if its link gives them), so the routes form a
// tree, and each node gets the facility at the root of its branch.
//
// Runs around one place (a bridge's detour, a town hall's 30 minutes): the lines within a disc
// around it, so a run takes milliseconds. No line is faster than vmax in a straight line (80 km/h
// roads), so a route of c minutes stays within vmax·c/60 of its start, and within vmax·c/120 of one
// end or the other: a disc that wide gives the same answer as the whole country.

import { km } from './road-graph.mjs'
import { chains, keyOf, lineJSON, r6, serviceArea } from './travel-whitebox.mjs'

/**
 * g: the graph; adjF: a bridge per adjacency slot (-1 for none), or null; nodeLists: lists of
 * snaps ([node, minutes] pairs) whose nodes are kept.
 */
export function wbNetwork(g, adjF, nodeLists) {
  const { N, deg, adj, lon, lat } = g
  const keep = new Uint8Array(N)
  for (let i = 0; i < N; i++) if (deg[i + 1] - deg[i] !== 2) keep[i] = 1
  if (adjF)
    for (let u = 0; u < N; u++)
      for (let k = deg[u]; k < deg[u + 1]; k++)
        if (adjF[k] >= 0) {
          keep[u] = 1
          keep[adj[k]] = 1
        }
  for (const list of nodeLists) for (const s of list) for (const [n] of s) keep[n] = 1
  const ch = chains(g, keep)
  const L = ch.length
  const cu = Int32Array.from(ch, (c) => c.u)
  const cv = Int32Array.from(ch, (c) => c.v)
  const cw = Float64Array.from(ch, (c) => c.w)
  // A chain that leaves by a bridge's slot is that one segment (both its ends are kept)
  const cb = adjF ? Int32Array.from(ch, (c) => adjF[c.k]) : new Int32Array(L).fill(-1)
  const pt = (i) => [r6(lon[i]), r6(lat[i])]
  const json = ch.map((c) => lineJSON(pt(c.u), pt(c.v), c.w))
  // Adjacency over chains
  const start = new Int32Array(N + 1)
  for (let j = 0; j < L; j++) {
    start[cu[j] + 1]++
    start[cv[j] + 1]++
  }
  for (let i = 0; i < N; i++) start[i + 1] += start[i]
  const fill = start.slice(0, N)
  const link = new Int32Array(2 * L)
  for (let j = 0; j < L; j++) {
    link[fill[cu[j]]++] = j
    link[fill[cv[j]]++] = j
  }
  // The fastest straight-line speed of any line, km/h
  let vmax = 0
  for (let j = 0; j < L; j++) if (cw[j] > 0) vmax = Math.max(vmax, (km(lon[cu[j]], lat[cu[j]], lon[cv[j]], lat[cv[j]]) / cw[j]) * 60)
  // Lines by the 0.05° squares their ends fall in, for clipping
  const grid = new Map()
  for (let j = 0; j < L; j++)
    for (const n of new Set([sq(lon[cu[j]], lat[cu[j]]), sq(lon[cv[j]], lat[cv[j]])])) {
      if (!grid.has(n)) grid.set(n, [])
      grid.get(n).push(j)
    }
  console.log(`Whitebox network: ${L} lines${adjF ? `, ${cb.filter((b) => b >= 0).length} of them bridges` : ''}; fastest ${vmax.toFixed(0)} km/h in a straight line`)
  return { L, cu, cv, cw, cb, json, start, link, pt, vmax, g, grid, stamp: new Int32Array(L).fill(-1), call: 0 }
}
const S = 0.05
const sq = (x, y) => `${Math.floor(x / S)},${Math.floor(y / S)}`

/** The lines with an end within R km of (mx, my), less bridge b's; edge: keys of their ends outside */
export function clip(net, mx, my, R, b = -1) {
  const { cu, cv, cb, json, pt, g, grid, stamp } = net
  const { lon, lat } = g
  const call = ++net.call
  const dy = R / 111.2
  const dx = R / (111.2 * Math.cos((my * Math.PI) / 180))
  const lines = []
  const edge = new Set()
  for (let i = Math.floor((mx - dx) / S); i <= Math.floor((mx + dx) / S); i++)
    for (let k = Math.floor((my - dy) / S); k <= Math.floor((my + dy) / S); k++)
      for (const j of grid.get(`${i},${k}`) ?? []) {
        if (stamp[j] === call || (b >= 0 && cb[j] === b)) continue
        stamp[j] = call
        const inU = km(mx, my, lon[cu[j]], lat[cu[j]]) <= R
        const inV = km(mx, my, lon[cv[j]], lat[cv[j]]) <= R
        if (!inU && !inV) continue
        lines.push(json[j])
        if (!inU) edge.add(keyOf(...pt(cu[j])))
        if (!inV) edge.add(keyOf(...pt(cv[j])))
      }
  return { lines, edge }
}

/** Walking links between facilities and their road nodes, two-way (see travel-whitebox.mjs) */
function facilityLinks(net, fac) {
  const lines = []
  const origins = []
  for (const f of fac) {
    if (!f.s.length) continue
    const p = [r6(f.x), r6(f.y)]
    origins.push(p)
    for (const [n, minutes] of f.s) {
      const a = net.pt(n)
      if (a[0] !== p[0] || a[1] !== p[1]) lines.push(lineJSON(p, a, minutes))
    }
  }
  return { lines, origins }
}

/**
 * Minutes from every node to the nearest of the facilities fac ({ x, y, s: snaps }), and the tree of
 * routes: pred and via (the line) per node, label (index in fac) per node, and the nodes reached
 * from the farthest to the nearest.
 */
export async function facilityTree(net, fac, cap) {
  const { cu, cv, cw, json, start, link, pt, g } = net
  const N = g.N
  const { lines, origins } = facilityLinks(net, fac)
  // The facility each road node is linked to most quickly (the first, on a tie)
  const rootCost = new Float64Array(N).fill(Infinity)
  const rootOf = new Int32Array(N).fill(-1)
  fac.forEach((f, j) => {
    const p = [r6(f.x), r6(f.y)]
    for (const [n, minutes] of f.s) {
      const a = pt(n)
      const m = a[0] === p[0] && a[1] === p[1] ? 0 : minutes
      if (m < rootCost[n]) {
        rootCost[n] = m
        rootOf[n] = j
      }
    }
  })
  const cost = await serviceArea(lines.length ? json.concat(lines) : json, origins, cap)
  const dist = new Float64Array(N).fill(Infinity)
  for (let u = 0; u < N; u++) if (start[u + 1] > start[u] || rootOf[u] >= 0) dist[u] = cost.get(keyOf(...pt(u))) ?? Infinity
  const via = new Int32Array(N).fill(-1)
  const pred = new Int32Array(N).fill(-1)
  const nodes = []
  const orphan = []
  for (let u = 0; u < N; u++) {
    if (dist[u] === Infinity) continue
    nodes.push(u)
    if (rootCost[u] <= dist[u] + 1e-6) continue
    let best = Infinity
    for (let k = start[u]; k < start[u + 1]; k++) {
      const j = link[k]
      const v = cu[j] === u ? cv[j] : cu[j]
      const d = dist[v] + cw[j]
      if (d < best) {
        best = d
        via[u] = j
        pred[u] = v
      }
    }
    if (best > dist[u] + 1e-3 + 1e-6 * dist[u]) orphan.push(u)
  }
  // A node whose time no neighbour of its own explains was reached another way Whitebox has: through
  // a twin (Whitebox joins lines by coordinate, so road nodes at the same point are one vertex to it),
  // or from a facility origin it placed on the middle of the node's own line. A twin carries the route
  // on at no cost (via -1); otherwise the node is a root of the nearest facility. Left alone, such
  // nodes pick each other as pred and their whole subtree loses its facility.
  const isOrphan = new Uint8Array(N)
  if (orphan.length) {
    const twins = new Map()
    for (const u of orphan) {
      isOrphan[u] = 1
      twins.set(keyOf(...pt(u)), [])
    }
    for (const u of nodes) twins.get(keyOf(...pt(u)))?.push(u)
    for (const u of orphan) {
      const w = twins.get(keyOf(...pt(u))).find((x) => x !== u && !isOrphan[x])
      pred[u] = w ?? -1
      via[u] = -1
      if (w !== undefined) continue
      const [x, y] = pt(u)
      const k = Math.cos((y * Math.PI) / 180) ** 2
      let bd = Infinity
      fac.forEach((f, j) => {
        const d = (f.x - x) ** 2 * k + (f.y - y) ** 2
        if (f.s.length && d < bd) {
          bd = d
          rootOf[u] = j
        }
      })
    }
  }
  // Farthest first; on a tie a twin before the node it leads to, so loads pass along in order
  nodes.sort((a, b) => dist[b] - dist[a] || isOrphan[b] - isOrphan[a])
  // Labels: each node takes the facility at the root of its route, followed back through pred. Not
  // by distance order alone: on ties and rounding a node's pred can be no nearer than the node, and
  // would not have its label yet. A pred loop (never seen, but possible on zero-cost ties) gets -1.
  const UNSET = -2
  const SEEN = -3
  const label = new Int32Array(N).fill(UNSET)
  const path = []
  for (const u of nodes) {
    if (label[u] !== UNSET) continue
    path.length = 0
    let x = u
    while (label[x] === UNSET) {
      label[x] = SEEN
      path.push(x)
      if (pred[x] < 0) break
      x = pred[x]
    }
    const L = label[x] === SEEN ? (pred[x] < 0 ? rootOf[x] : -1) : label[x]
    for (const p of path) label[p] = L
  }
  for (let u = 0; u < N; u++) if (label[u] === UNSET) label[u] = -1
  return { dist, pred, via, label, nodes }
}

/**
 * People whose fastest route to the nearest facility of a kind crosses each bridge.
 * cells: { lon, lat, pop, snap }; walkGrid.nearest for walking straight there.
 */
export async function bridgePeople(net, F, cells, fac, walkGrid, WALK, CAP) {
  const { cb } = net
  const { dist, pred, via, nodes } = await facilityTree(net, fac, CAP)
  // Each cell's people at the node it reaches the network by, unless walking straight is quicker
  const load = new Float64Array(net.g.N)
  for (let i = 0; i < cells.pop.length; i++) {
    let best = -1
    let t = Infinity
    for (const [n, w] of cells.snap[i])
      if (w + dist[n] < t) {
        t = w + dist[n]
        best = n
      }
    if (best < 0 || t > CAP) continue
    const w = walkGrid.nearest(cells.lon[i], cells.lat[i], WALK)
    if (w.i >= 0 && (w.d / WALK) * 60 <= t) continue
    load[best] += cells.pop[i]
  }
  // From the leaves up; a bridge counts once per route, on its segment nearest the facility
  const people = new Float64Array(F)
  for (const u of nodes) {
    const p = pred[u]
    if (p < 0 || !load[u]) continue
    load[p] += load[u]
    const b = cb[via[u]]
    if (b >= 0 && (pred[p] < 0 || cb[via[p]] !== b)) people[b] += load[u]
  }
  return people
}

/** Detours: extra minutes to cross each bridge with it closed (-1: none within cap; null: unmatched) */
export async function bridgeDetours(net, F, spans, DETOUR_CAP) {
  const { cb, start, link, pt, vmax, g } = net
  const { lon, lat } = g
  // Whether a node has a line other than the closed bridge's
  const open = (n, b) => {
    for (let k = start[n]; k < start[n + 1]; k++) if (cb[link[k]] !== b) return true
    return false
  }
  const atEdge = (cost, edge) => {
    for (const k of cost.keys()) if (edge.has(k)) return true
    return false
  }
  const detour = new Array(F).fill(null)
  let runs = 0
  let cut = 0
  for (let b = 0; b < F; b++) {
    if (!spans[b].length) continue
    let extra = Infinity
    for (const [s, t, mins] of spans[b]) {
      if (!open(s, b) || !open(t, b)) continue
      const mx = (lon[s] + lon[t]) / 2
      const my = (lat[s] + lat[t]) / 2
      const half = km(lon[s], lat[s], lon[t], lat[t]) / 2
      const cap = DETOUR_CAP + mins
      const reach = (c) => half + (vmax * c) / 120 + 0.1
      const Rmax = reach(cap)
      let R = Math.min(Rmax, reach(mins + 20))
      for (;;) {
        const { lines, edge } = clip(net, mx, my, R, b)
        const cost = await serviceArea(lines, [pt(s)], cap)
        runs++
        const c = cost.get(keyOf(...pt(t))) ?? Infinity
        if (c < Infinity && reach(c) <= R) {
          extra = Math.min(extra, c - mins)
          break
        }
        if (c === Infinity) {
          // No way across: settled if either end's side is closed within the disc (usually the
          // smaller side), or the disc already holds every route within the cap
          if (R >= Rmax || !atEdge(cost, edge)) break
          runs++
          if (!atEdge(await serviceArea(lines, [pt(t)], cap), edge)) break
          R = Math.min(Rmax, R * 2)
        } else R = Math.min(Rmax, reach(c))
      }
    }
    if (extra === Infinity || extra > DETOUR_CAP) {
      detour[b] = -1
      cut++
    } else detour[b] = Math.max(0, Math.round(extra))
    if (b % 2000 === 0) console.log(`  ${b} of ${F}, ${runs} runs`)
  }
  console.log(`${runs} Whitebox runs for ${spans.filter((s) => s.length).length} bridges; ${cut} with no other route within ${DETOUR_CAP} min`)
  return detour
}

/** Minutes from one facility ({ x, y, s }) to every node within cap: a run on the disc it can reach */
export async function fromOne(net, f, cap) {
  const { lines, origins } = facilityLinks(net, [f])
  if (!origins.length) return new Map()
  const near = clip(net, f.x, f.y, (net.vmax * cap) / 60 + 0.1)
  return serviceArea(near.lines.concat(lines), origins, cap)
}
