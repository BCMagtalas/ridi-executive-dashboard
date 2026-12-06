import { useMemo, useRef, useState } from 'react'
import { geoIdentity, geoPath } from 'd3-geo'
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import regionsGeo from '../data/regions.geo.json'
import { mapLabel, regionByCode, type RegionYear } from '../lib/data'
import { fmt } from '../lib/format'
import { RAMP, classOf } from '../lib/ramp'
import { cx } from '../lib/cx'
import { C, FONT, INK, INK_2, MUTED, txt } from '../charts/theme'
import { useSize } from '../charts/hooks'

type RegionFeature = Feature<Polygon | MultiPolygon, { code: string }>
const GEO = regionsGeo as unknown as FeatureCollection<Polygon | MultiPolygon, { code: string }>

const W = 600
const H = 760


// Label nudges where the centroid falls outside or too close to a neighbour
const LABEL_OFFSET: Record<string, [number, number]> = {
  NCR: [-18, 0],
  R04A: [8, 6],
  R03: [-4, 8],
  MIM: [-14, 10],
  NIR: [-6, 0],
  R07: [8, -4],
}

export function ChoroplethMap({
  rows,
  value,
  selected,
  onSelect,
  metricName,
  legendTitle,
  outside,
}: {
  rows: RegionYear[]
  value: (r: RegionYear) => number
  selected: string
  onSelect: (code: string) => void
  metricName: string
  legendTitle: string
  /** Some regions sit outside the comparison set and are drawn grey */
  outside?: boolean
}) {
  const byCode = useMemo(() => Object.fromEntries(rows.map((r) => [r.code, r])), [rows])
  const values = rows.map(value)
  const lo = Math.min(...values)
  const hi = Math.max(...values)

  const { path, features, kmPx } = useMemo(() => {
    const projection = geoIdentity().reflectY(true).fitExtent(
      [
        [16, 16],
        [W - 16, H - 16],
      ],
      GEO,
    )
    // Plain longitude and latitude; one degree of longitude near 12°N is about 108.9 km
    return { path: geoPath(projection), features: GEO.features as RegionFeature[], kmPx: projection.scale() / 108.9 }
  }, [])

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [hover, setHover] = useState<{ code: string; x: number; y: number; w: number } | null>(null)
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null)
  const [box, boxSize] = useSize<HTMLDivElement>()
  // viewBox units per screen pixel: keeps legend and labels at a fixed on-screen size
  const k = boxSize.w && boxSize.h ? Math.max(W / boxSize.w, H / boxSize.h) : 1

  const clampPan = (p: { x: number; y: number }, z: number) => {
    const lim = ((z - 1) / 2) * W + 40
    return { x: Math.max(-lim, Math.min(lim, p.x)), y: Math.max(-lim, Math.min(lim, p.y)) }
  }
  const zoomBy = (f: number) => {
    const z = Math.max(1, Math.min(4, +(zoom * f).toFixed(2)))
    setZoom(z)
    setPan((p) => (z === 1 ? { x: 0, y: 0 } : clampPan(p, z)))
  }

  // viewBox units per screen pixel, given the map is fitted inside the box
  const svgScale = () => {
    const r = box.current?.getBoundingClientRect()
    return r ? Math.max(W / r.width, H / r.height) : 1
  }

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: pan.x, oy: pan.y, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const dr = drag.current
    if (dr && dr.id === e.pointerId) {
      const dx = e.clientX - dr.x
      const dy = e.clientY - dr.y
      if (!dr.moved && Math.hypot(dx, dy) > 4) {
        dr.moved = true
        ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
      }
      if (dr.moved && zoom > 1) {
        const k = svgScale()
        setPan(clampPan({ x: dr.ox + dx * k, y: dr.oy + dy * k }, zoom))
      }
    }
    const rect = box.current?.getBoundingClientRect()
    const code = (e.target as Element).getAttribute?.('data-code')
    if (rect && code && !drag.current?.moved) setHover({ code, x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width })
    else if (!code) setHover(null)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const dr = drag.current
    drag.current = null
    if (dr && !dr.moved) {
      const code = (e.target as Element).getAttribute?.('data-code')
      if (code && byCode[code]) onSelect(code)
    }
  }

  const transform = `translate(${pan.x} ${pan.y}) translate(${W / 2} ${H / 2}) scale(${zoom}) translate(${-W / 2} ${-H / 2})`
  const hovered = hover && byCode[hover.code]
  const ordered = [...features].sort((a, b) => (a.properties.code === selected ? 1 : b.properties.code === selected ? -1 : 0))

  return (
    <div ref={box} className="absolute inset-0 select-none">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        data-plot
        className={cx('absolute inset-0 block h-full w-full touch-none', zoom > 1 ? 'cursor-grab active:cursor-grabbing' : '')}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Map of Philippine regions shaded by ${metricName}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        onPointerLeave={() => setHover(null)}
      >
        <g transform={transform}>
          {ordered.map((f) => {
            const code = f.properties.code
            const row = byCode[code]
            const isSel = code === selected
            return (
              <path
                key={code}
                d={path(f) ?? undefined}
                data-code={row ? code : undefined}
                fill={row ? RAMP[classOf(value(row), lo, hi)] : C.outside}
                stroke={isSel ? '#171717' : '#ffffff'}
                strokeWidth={(isSel ? 1.6 : 0.8) / zoom}
                strokeLinejoin="round"
                className={cx(row && 'cursor-pointer transition-opacity duration-150 hover:opacity-85')}
              />
            )
          })}
          {features.map((f) => {
            const code = f.properties.code
            const row = byCode[code]
            if (!row) return null
            const [cx0, cy0] = path.centroid(f)
            const [dx, dy] = LABEL_OFFSET[code] ?? [0, 0]
            return (
              <text
                key={code}
                x={cx0 + dx}
                y={cy0 + dy}
                textAnchor="middle"
                dominantBaseline="central"
                pointerEvents="none"
                fontSize={(11 * k) / zoom}
                fontFamily={FONT}
                fontWeight={code === selected ? 650 : 500}
                fill={INK}
                stroke="#ffffff"
                strokeOpacity={0.9}
                strokeWidth={(3 * k) / zoom}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {mapLabel(code)}
              </text>
            )
          })}
        </g>

        {/* legend, scale and north arrow sit outside the zoom group */}
        <g transform={`translate(16 ${16 + 12 * k}) scale(${k})`}>
          <text x={0} y={0} {...txt(12, INK, 600)}>
            {legendTitle}
          </text>
          {RAMP.map((c, i) => {
            const a = lo + ((hi - lo) * i) / RAMP.length
            const b = lo + ((hi - lo) * (i + 1)) / RAMP.length
            return (
              <g key={c} transform={`translate(0 ${16 + (RAMP.length - 1 - i) * 19})`}>
                <rect width={18} height={13} rx={2} fill={c} />
                <text x={26} y={7} dominantBaseline="central" {...txt(11.5, INK_2)} stroke="#ffffff" strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">
                  {fmt(a)}–{fmt(b)}
                </text>
              </g>
            )
          })}
          {outside && (
            <g transform={`translate(0 ${16 + RAMP.length * 19})`}>
              <rect width={18} height={13} rx={2} fill={C.outside} stroke="#d4d4da" strokeWidth={0.75} />
              <text x={26} y={7} dominantBaseline="central" {...txt(11.5, INK_2)}>
                Outside comparison set
              </text>
            </g>
          )}
          <text x={0} y={16 + (RAMP.length + (outside ? 1 : 0)) * 19 + 10} {...txt(10.5, MUTED)} stroke="#ffffff" strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">
            Equal intervals, lowest to highest
          </text>
        </g>
        <g transform={`translate(${W - 16 - 30 * k - 200 * kmPx * zoom} ${H - 16 - 18 * k})`}>
          <g transform={`translate(${200 * kmPx * zoom - 6 * k} ${-46 * k}) scale(${k})`}>
            <path d="M0 -14 L6 4 L0 0 L-6 4 Z" fill={INK} />
            <text x={0} y={18} textAnchor="middle" {...txt(11, INK, 600)}>
              N
            </text>
          </g>
          {[0, 1, 2, 3].map((i) => (
            <rect key={i} x={i * 50 * kmPx * zoom} y={0} width={50 * kmPx * zoom} height={5 * k} fill={i % 2 ? '#ffffff' : INK} stroke={INK} strokeWidth={0.75 * k} />
          ))}
          <text x={0} y={18 * k} textAnchor="middle" {...txt(10.5 * k, INK_2)}>0</text>
          {(100 * kmPx * zoom) / k >= 34 && (
            <text x={100 * kmPx * zoom} y={18 * k} textAnchor="middle" {...txt(10.5 * k, INK_2)}>100</text>
          )}
          <text x={200 * kmPx * zoom} y={18 * k} textAnchor="middle" {...txt(10.5 * k, INK_2)}>200</text>
          <text x={200 * kmPx * zoom + 6 * k} y={4 * k} dominantBaseline="central" {...txt(10.5 * k, INK_2)}>km</text>
        </g>
      </svg>

      {hovered && hover && (
        <div
          data-export-ignore
          className="pointer-events-none absolute z-10 w-56 rounded-lg bg-card px-3 py-2.5 text-[12px] shadow-pop"
          style={{ left: Math.min(hover.x + 16, hover.w - 232), top: hover.y + 16 }}
        >
          <div className="font-[550] text-ink">{regionByCode[hovered.code].name}</div>
          <div className="mt-1 flex justify-between text-ink-2">
            <span>{metricName}</span>
            <span className="num font-mono text-[12px] text-ink">{fmt(value(hovered))}</span>
          </div>
          <div className="flex justify-between text-ink-2">
            <span>RIDI rank</span>
            <span className="num font-mono text-[12px] text-ink">#{hovered.nationalRank} of 18</span>
          </div>
        </div>
      )}

      <div data-export-ignore className="absolute top-0 right-0 flex flex-col overflow-hidden rounded-lg bg-card shadow-card">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.4)} className="grid size-7 place-items-center text-ink-2 transition-colors hover:bg-raised hover:text-ink">
          <Plus size={16} strokeWidth={1.5} />
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)} className="grid size-7 place-items-center border-t border-line text-ink-2 transition-colors hover:bg-raised hover:text-ink">
          <Minus size={16} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label="Reset view"
          onClick={() => {
            setZoom(1)
            setPan({ x: 0, y: 0 })
          }}
          className="grid size-7 place-items-center border-t border-line text-ink-2 transition-colors hover:bg-raised hover:text-ink"
        >
          <RotateCcw size={14} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  )
}
