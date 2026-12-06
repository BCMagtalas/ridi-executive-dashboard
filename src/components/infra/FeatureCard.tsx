import { useEffect, useState } from 'react'
import { Crosshair, X } from 'lucide-react'
import type { Pick } from '../InfraMap'
import { INFRA_LAYERS } from '../../lib/infra'
import { km, loadPoints, loadPopulation, peopleWithin } from '../../lib/infraData'
import { regionByCode } from '../../lib/data'
import { HazardCheck } from './HazardCheck'
import { bridgeAt, fmtDetour, loadBridges, type Bridge } from '../../lib/bridges'

const nf = new Intl.NumberFormat('en-US')
const CONTEXT = ['hospitals', 'health_centres', 'schools', 'ports', 'airports']

/** Nearest feature of a layer, skipping the picked feature itself */
async function nearest(id: string, lon: number, lat: number) {
  const L = await loadPoints(id)
  for (const r of [5, 25, 100, 400]) {
    let best = -1
    let bestD = Infinity
    for (const i of L.index.within(lon, lat, r)) {
      const d = km(lon, lat, L.index.lon[i], L.index.lat[i])
      if (d > 0.02 && d < bestD) {
        bestD = d
        best = i
      }
    }
    if (best >= 0) return { d: bestD, name: ((L.features[best].properties?.name as string | undefined) ?? null) as string | null }
  }
  return null
}

const fmtKm = (d: number) => (d < 10 ? `${d.toFixed(1)} km` : `${Math.round(d)} km`)

/** Details and surroundings of a clicked or searched feature */
export function FeatureCard({ pick, onClose, onZoom }: { pick: Pick; onClose: () => void; onZoom: () => void }) {
  const [ctx, setCtx] = useState<{ people: number[]; near: { id: string; d: number; name: string | null }[] } | null>(null)

  useEffect(() => {
    let live = true
    Promise.all([
      loadPopulation().then((p) => [2, 5, 10].map((r) => peopleWithin(p, pick.lon, pick.lat, r))),
      Promise.all(CONTEXT.map((id) => nearest(id, pick.lon, pick.lat).then((n) => (n ? { id, ...n } : null)))),
    ]).then(([people, near]) => {
      if (live) setCtx({ people, near: near.filter((n): n is { id: string; d: number; name: string | null } => !!n) })
    })
    return () => {
      live = false
    }
  }, [pick])

  // A bridge also shows how critical it is (scripts/build-bridges.mjs)
  const [bridge, setBridge] = useState<{ b: Bridge | null; cap: number } | null>(null)
  useEffect(() => {
    if (pick.layer.id !== 'bridges') return
    let live = true
    loadBridges().then((data) => live && setBridge({ b: bridgeAt(data, pick.lon, pick.lat), cap: data.detourCap }))
    return () => {
      live = false
    }
  }, [pick])

  const p = pick.props
  const rows: [string, string][] = []
  if (p.kind) rows.push(['Type', String(p.kind).replace(/_/g, ' ')])
  if (p.ref) rows.push(['Reference', String(p.ref)])
  if (p.m) rows.push(['Length', `${Number(p.m).toLocaleString('en-US')} m`])
  if (p.voltage) rows.push(['Voltage', String(p.voltage).split(';').map((v) => `${Math.round(Number(v) / 1000)} kV`).join(', ')])
  if (p.mw) rows.push(['Capacity', `${Number(p.mw).toLocaleString('en-US')} MW installed${p.dep ? `, ${Number(p.dep).toLocaleString('en-US')} MW dependable` : ''}`])
  if (p.doe) rows.push(['DOE list', String(p.doe).replace(/ · .*/, '')])
  if (p.output) rows.push(['Output', String(p.output)])
  if (p.operator) rows.push(['Operator', String(p.operator)])
  const region = p.r ? regionByCode[String(p.r)] : null
  if (region) rows.push(['Region', `${region.code} · ${region.name}`])
  if (bridge?.b) {
    rows.push(['Hospital trips', `${nf.format(bridge.b.people.hospitals)} people cross it`])
    rows.push(['If closed', bridge.b.detour === null ? 'Not on the road network' : bridge.b.detour < 0 ? 'No way round' : `${fmtDetour(bridge.b.detour, bridge.cap)} detour`])
  }
  rows.push(['Location', `${pick.lat.toFixed(4)}°N, ${pick.lon.toFixed(4)}°E`])

  return (
    <div data-export-ignore className="absolute top-12 left-2.5 z-20 max-h-[calc(100%-3.75rem)] w-[min(300px,calc(100%-70px))] overflow-y-auto overscroll-contain rounded-lg bg-card p-3 text-[12px] shadow-pop">
      <div className="flex items-start gap-2">
        <span aria-hidden className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: pick.layer.color }} />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-[18px] font-[550] text-ink">{p.name ? String(p.name) : <span className="font-normal text-muted">No name in OpenStreetMap</span>}</p>
          <p className="text-muted">{pick.layer.name}</p>
        </div>
        <button type="button" onClick={onZoom} title="Zoom to this feature" aria-label="Zoom to this feature" className="text-muted hover:text-ink">
          <Crosshair size={14} strokeWidth={1.75} />
        </button>
        <button type="button" onClick={onClose} title="Close" aria-label="Close" className="text-muted hover:text-ink">
          <X size={14} strokeWidth={1.75} />
        </button>
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="truncate text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2.5 border-t border-line pt-2 text-[11.5px] text-muted">Surroundings, straight-line distance</p>
      {!ctx ? (
        <p className="mt-1 text-muted">Measuring…</p>
      ) : (
        <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
          <dt className="text-ink-2">People within 2 / 5 / 10 km</dt>
          <dd className="num text-right text-ink">{ctx.people.map((n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : nf.format(Math.round(n)))).join(' / ')}</dd>
          {ctx.near.map((n) => (
            <div key={n.id} className="contents">
              <dt className="truncate text-ink-2" title={n.name ?? undefined}>
                Nearest {INFRA_LAYERS.find((l) => l.id === n.id)!.short.replace(/s$/, '')}
              </dt>
              <dd className="num text-right text-ink">{fmtKm(n.d)}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-2.5 border-t border-line pt-2 text-[11.5px] text-muted">Hazards here, open global maps</p>
      <div className="mt-1">
        <HazardCheck coords={[[pick.lon, pick.lat]]} />
      </div>
    </div>
  )
}
