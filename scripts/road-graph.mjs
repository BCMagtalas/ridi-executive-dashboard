// The road and ferry network shared by build-travel.mjs and build-bridges.mjs: a graph with one
// node per distinct vertex and an edge per segment weighted in minutes, how points reach it, and
// a multi-source Dijkstra over it.
//
// The model, kept simple and stated in the app:
// - Roads are two-way at a fixed speed by class (SPEED); no traffic, road condition or turns.
// - Ferries run at 20 km/h plus 60 minutes of waiting and boarding per crossing, any time of day.
// - From a point to the network people walk at 5 km/h in a straight line (to the nearest road up
//   to 30 km away, or to a large or the main network up to 10 km away, so a stray road fragment
//   does not strand anyone).
// - Islands with no mapped ferry route stay unreached unless a facility is on the island.

import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

export const SPEED = {
  motorway: 80,
  trunk: 60,
  primary: 50,
  secondary: 40,
  tertiary: 30,
  motorway_link: 40,
  trunk_link: 35,
  primary_link: 30,
  secondary_link: 30,
  tertiary_link: 25,
  unclassified: 25,
  road: 25,
  busway: 30,
  residential: 20,
  living_street: 10,
  track: 12,
}
/** All-season roads for the Rural Access Index: everything but tracks */
export const ALL_SEASON = new Set(Object.keys(SPEED).filter((h) => h !== 'track'))
export const WALK = 5
export const FERRY = 20
export const FERRY_WAIT = 60
const FERRY_SNAP_KM = 3
const SNAP_KM = 10
/** A point far from any road still walks to the nearest one, up to this far */
const REMOTE_KM = 30
export const CAP = 720

const R = 6371.0088
const RAD = Math.PI / 180
export const km = (lon1, lat1, lon2, lat2) => {
  const dLat = (lat2 - lat1) * RAD
  const dLon = (lon2 - lon1) * RAD
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** A growable typed array */
export class Grow {
  constructor(T, n = 1 << 20) {
    this.T = T
    this.a = new T(n)
    this.n = 0
  }
  push(v) {
    if (this.n === this.a.length) {
      const b = new this.T(this.a.length * 2)
      b.set(this.a)
      this.a = b
    }
    this.a[this.n++] = v
  }
  done() {
    return this.a.subarray(0, this.n)
  }
}

/** Points in 0.05° buckets (counting sort), for nearest queries */
export class Grid {
  constructor(lon, lat) {
    this.lon = lon
    this.lat = lat
    this.C = 0.05
    this.x0 = 114
    this.y0 = 4
    this.W = Math.ceil((128 - this.x0) / this.C)
    this.H = Math.ceil((22 - this.y0) / this.C)
    const n = lon.length
    const cell = new Int32Array(n)
    const start = new Int32Array(this.W * this.H + 1)
    for (let i = 0; i < n; i++) {
      const c = this.cell(lon[i], lat[i])
      cell[i] = c
      if (c >= 0) start[c + 1]++
    }
    for (let c = 0; c < this.W * this.H; c++) start[c + 1] += start[c]
    const fill = start.slice(0, -1)
    const items = new Int32Array(start[this.W * this.H])
    for (let i = 0; i < n; i++) if (cell[i] >= 0) items[fill[cell[i]]++] = i
    this.start = start
    this.items = items
  }
  cell(lon, lat) {
    const x = Math.floor((lon - this.x0) / this.C)
    const y = Math.floor((lat - this.y0) / this.C)
    return x < 0 || y < 0 || x >= this.W || y >= this.H ? -1 : y * this.W + x
  }
  /** Nearest point within maxKm, or { i: -1 } */
  nearest(lon, lat, maxKm) {
    const cx = Math.floor((lon - this.x0) / this.C)
    const cy = Math.floor((lat - this.y0) / this.C)
    const ringKm = this.C * 111 * Math.cos(lat * RAD)
    const maxRing = Math.ceil(maxKm / ringKm) + 1
    let best = -1
    let bestD = Infinity
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let x = cx - ring; x <= cx + ring; x++)
        for (let y = cy - ring; y <= cy + ring; y++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== ring || x < 0 || y < 0 || x >= this.W || y >= this.H) continue
          const c = y * this.W + x
          for (let k = this.start[c]; k < this.start[c + 1]; k++) {
            const i = this.items[k]
            const d = km(lon, lat, this.lon[i], this.lat[i])
            if (d < bestD) {
              bestD = d
              best = i
            }
          }
        }
      if (best >= 0 && bestD < ring * ringKm) break
    }
    return bestD <= maxKm ? { i: best, d: bestD } : { i: -1, d: Infinity }
  }
}

/** Key of a vertex, shared by every way that passes through it */
const vkey = (x, y) => Math.round(x * 1e6) * 2 ** 25 + Math.round(y * 1e6)

/**
 * Reads roads.geojsonl (road class in h, 'ferry' for ferry routes) into a graph.
 * allSeason: also collect points every 250 m along all-season roads.
 * keepIds: keep the vertex lookup, as graph.nodeAt(lon, lat), until graph.forget() is called.
 * walk: every road at walking speed (WALK) and no ferries, for journeys made on foot.
 */
export async function loadGraph(path, { allSeason: wantAllSeason = false, keepIds = false, walk = false } = {}) {
  console.time('graph')
  const ids = new Map()
  const nLon = new Grow(Float64Array, 1 << 23)
  const nLat = new Grow(Float64Array, 1 << 23)
  const eA = new Grow(Int32Array, 1 << 24)
  const eB = new Grow(Int32Array, 1 << 24)
  const eW = new Grow(Float32Array, 1 << 24)
  const aLon = new Grow(Float64Array)
  const aLat = new Grow(Float64Array)
  const ferries = []
  const node = (x, y) => {
    const key = vkey(x, y)
    let id = ids.get(key)
    if (id === undefined) {
      id = nLon.n
      ids.set(key, id)
      nLon.push(x)
      nLat.push(y)
    }
    return id
  }
  const rl = createInterface({ input: createReadStream(path), crlfDelay: Infinity })
  let ways = 0
  for await (const line of rl) {
    if (!line) continue
    const f = JSON.parse(line.replace(/^\x1e/, ''))
    const h = f.properties.h
    const g = f.geometry
    if (!g) continue
    const parts = g.type === 'MultiLineString' ? g.coordinates : [g.coordinates]
    if (h === 'ferry') {
      if (!walk) for (const p of parts) if (p.length > 1) ferries.push(p)
      continue
    }
    const v = walk ? WALK : SPEED[h]
    const allSeason = wantAllSeason && ALL_SEASON.has(h)
    for (const p of parts) {
      let prev = node(p[0][0], p[0][1])
      for (let i = 1; i < p.length; i++) {
        const [x1, y1] = p[i - 1]
        const [x2, y2] = p[i]
        const cur = node(x2, y2)
        const d = km(x1, y1, x2, y2)
        eA.push(prev)
        eB.push(cur)
        eW.push((d / v) * 60)
        // Points every 250 m along all-season roads, for the distance to the nearest one
        if (allSeason) {
          const steps = Math.floor(d / 0.25)
          aLon.push(x1)
          aLat.push(y1)
          for (let s = 1; s <= steps; s++) {
            aLon.push(x1 + ((x2 - x1) * s) / (steps + 1))
            aLat.push(y1 + ((y2 - y1) * s) / (steps + 1))
          }
          if (i === p.length - 1) {
            aLon.push(x2)
            aLat.push(y2)
          }
        }
        prev = cur
      }
    }
    ways++
  }
  const NR = nLon.n
  // Ferry routes are often split into several ways end to end: their vertices become nodes too,
  // shared where the ways meet, and each way's ends link to the nearest road node by a short walk
  // plus half the waiting time, so a crossing costs FERRY_WAIT in all
  const ferryEnds = []
  for (const p of ferries) {
    let prev = node(p[0][0], p[0][1])
    ferryEnds.push(prev)
    for (let i = 1; i < p.length; i++) {
      const cur = node(p[i][0], p[i][1])
      eA.push(prev)
      eB.push(cur)
      eW.push((km(p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) / FERRY) * 60)
      prev = cur
    }
    ferryEnds.push(prev)
  }
  const lon = nLon.done()
  const lat = nLat.done()
  const N = lon.length
  console.log(`${ways} ways, ${NR} road nodes, ${N - NR} ferry nodes, ${eA.n} segments`)
  // Points snap to road nodes only
  const grid = new Grid(lon.subarray(0, NR), lat.subarray(0, NR))
  let linked = 0
  for (const f of new Set(ferryEnds)) {
    if (f < NR) continue // already a road vertex
    const a = grid.nearest(lon[f], lat[f], FERRY_SNAP_KM)
    if (a.i < 0) continue
    eA.push(f)
    eB.push(a.i)
    eW.push((a.d / WALK) * 60 + FERRY_WAIT / 2)
    linked++
  }
  console.log(`${linked} ferry landings linked to the road network`)

  // Compressed adjacency, both directions
  const A = eA.done()
  const B = eB.done()
  const Wt = eW.done()
  const deg = new Int32Array(N + 1)
  for (let e = 0; e < A.length; e++) {
    deg[A[e] + 1]++
    deg[B[e] + 1]++
  }
  for (let i = 0; i < N; i++) deg[i + 1] += deg[i]
  const pos = deg.slice(0, -1)
  const adj = new Int32Array(deg[N])
  const adjW = new Float32Array(deg[N])
  for (let e = 0; e < A.length; e++) {
    adj[pos[A[e]]] = B[e]
    adjW[pos[A[e]]++] = Wt[e]
    adj[pos[B[e]]] = A[e]
    adjW[pos[B[e]]++] = Wt[e]
  }
  if (!keepIds) ids.clear()
  console.timeEnd('graph')

  // Connected components: a point beside a stray road fragment also snaps to the nearest node of
  // a large network, so it is not stranded on a piece that leads nowhere
  const comp = new Int32Array(N).fill(-1)
  const compSize = []
  {
    const stack = new Int32Array(N)
    for (let s0 = 0; s0 < N; s0++) {
      if (comp[s0] >= 0) continue
      const c = compSize.length
      let top = 0
      let size = 0
      stack[top++] = s0
      comp[s0] = c
      while (top) {
        const u = stack[--top]
        size++
        for (let k = deg[u]; k < deg[u + 1]; k++)
          if (comp[adj[k]] < 0) {
            comp[adj[k]] = c
            stack[top++] = adj[k]
          }
      }
      compSize.push(size)
    }
  }
  const BIG = 2000
  const bigIds = []
  for (let i = 0; i < NR; i++) if (compSize[comp[i]] >= BIG) bigIds.push(i)
  const bigIdx = Int32Array.from(bigIds)
  const bigGrid = new Grid(Float64Array.from(bigIdx, (i) => lon[i]), Float64Array.from(bigIdx, (i) => lat[i]))
  // The main network, reached by most of the country through roads and ferries
  const MAIN = compSize.indexOf(Math.max(...compSize))
  const mainIdx = Int32Array.from(bigIds.filter((i) => comp[i] === MAIN))
  const mainGrid = new Grid(Float64Array.from(mainIdx, (i) => lon[i]), Float64Array.from(mainIdx, (i) => lat[i]))
  console.log(`${compSize.length} components; ${compSize.filter((n) => n >= BIG).length} of ${BIG}+ nodes (${compSize.filter((n) => n >= BIG).sort((x, y) => y - x).join(', ')})`)
  /** Up to three snaps: the nearest road node, the nearest node of a large network, and of the main one */
  const snaps = (x, y) => {
    const out = []
    const a = grid.nearest(x, y, REMOTE_KM)
    if (a.i >= 0) out.push([a.i, (a.d / WALK) * 60])
    if (a.i < 0 || compSize[comp[a.i]] < BIG) {
      const b = bigGrid.nearest(x, y, SNAP_KM)
      if (b.i >= 0) out.push([bigIdx[b.i], (b.d / WALK) * 60])
    }
    if (a.i < 0 || comp[a.i] !== MAIN) {
      const m = mainGrid.nearest(x, y, SNAP_KM)
      if (m.i >= 0) out.push([mainIdx[m.i], (m.d / WALK) * 60])
    }
    return out
  }

  return {
    lon,
    lat,
    N,
    NR,
    deg,
    adj,
    adjW,
    snaps,
    allSeason: wantAllSeason ? { lon: aLon.done(), lat: aLat.done() } : null,
    nodeAt: (x, y) => ids.get(vkey(x, y)) ?? -1,
    forget: () => ids.clear(),
  }
}

/**
 * Multi-source Dijkstra up to CAP minutes; dist holds the result.
 * With track, also the settle order and each node's predecessor and the adjacency slot it came by.
 */
export function makeDijkstra(g, { track = false } = {}) {
  const { N, deg, adj, adjW } = g
  const dist = new Float32Array(N)
  const pred = track ? new Int32Array(N) : null
  const via = track ? new Int32Array(N) : null
  const order = track ? new Int32Array(N) : null
  let settled = 0
  // Lazy deletion pushes at most once per edge direction, plus the sources
  const heapN = new Int32Array(adj.length + N)
  const heapD = new Float32Array(adj.length + N)
  function run(sources) {
    dist.fill(Infinity)
    if (track) {
      pred.fill(-1)
      via.fill(-1)
    }
    settled = 0
    let size = 0
    const push = (n, d) => {
      let i = size++
      while (i > 0) {
        const p = (i - 1) >> 1
        if (heapD[p] <= d) break
        heapN[i] = heapN[p]
        heapD[i] = heapD[p]
        i = p
      }
      heapN[i] = n
      heapD[i] = d
    }
    const pop = () => {
      const top = heapN[0]
      const n = heapN[--size]
      const d = heapD[size]
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= size) break
        if (c + 1 < size && heapD[c + 1] < heapD[c]) c++
        if (heapD[c] >= d) break
        heapN[i] = heapN[c]
        heapD[i] = heapD[c]
        i = c
      }
      heapN[i] = n
      heapD[i] = d
      return top
    }
    for (const [n, d] of sources)
      if (d < dist[n]) {
        dist[n] = d
        push(n, d)
      }
    while (size) {
      const d0 = heapD[0]
      const u = pop()
      if (d0 > dist[u]) continue
      if (d0 > CAP) break
      if (track) order[settled++] = u
      for (let k = deg[u]; k < deg[u + 1]; k++) {
        const v = adj[k]
        const d = d0 + adjW[k]
        if (d < dist[v]) {
          dist[v] = d
          if (track) {
            pred[v] = u
            via[v] = k
          }
          push(v, d)
        }
      }
    }
  }
  return {
    dist,
    pred,
    via,
    order,
    run,
    get settled() {
      return settled
    },
  }
}
