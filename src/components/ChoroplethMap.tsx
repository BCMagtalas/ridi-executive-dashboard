import { useMemo, useRef, useState } from 'react'
import { geoIdentity, geoPath } from 'd3-geo'
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import regionsGeo from '../data/regions.geo.json'
import { mapLabel, regionByCode, type RegionYear } from '../lib/data'
import { fmt } from '../lib/format'
import { RAMP, classOf } from '../lib/ramp'
import { cx } from '../lib/cx'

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
}: {
  rows: RegionYear[]
  value: (r: RegionYear) => number
  selected: string
  onSelect: (code: string) => void
  metricName: string
}) {
  const byCode = useMemo(() => Object.fromEntries(rows.map((r) => [r.code, r])), [rows])
  const values = rows.map(value)
  const lo = Math.min(...values)
  const hi = Math.max(...values)

  const { path, features } = useMemo(() => {
    const projection = geoIdentity().reflectY(true).fitExtent(
      [
        [16, 16],
        [W - 16, H - 16],
      ],
      GEO,
    )
    return { path: geoPath(projection), features: GEO.features as RegionFeature[] }
  }, [])

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [hover, setHover] = useState<{ code: string; x: number; y: number; w: number } | null>(null)
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null)
  const box = useRef<HTMLDivElement>(null)

  const clampPan = (p: { x: number; y: number }, z: number) => {
    const lim = ((z - 1) / 2) * W + 40
    return { x: Math.max(-lim, Math.min(lim, p.x)), y: Math.max(-lim, Math.min(lim, p.y)) }
  }
  const zoomBy = (f: number) => {
    const z = Math.max(1, Math.min(4, +(zoom * f).toFixed(2)))
    setZoom(z)
    setPan((p) => (z === 1 ? { x: 0, y: 0 } : clampPan(p, z)))
  }

  const svgScale = () => (box.current ? W / box.current.getBoundingClientRect().width : 1)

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
    <div ref={box} className="relative select-none">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={cx('block h-auto w-full touch-none', zoom > 1 ? 'cursor-grab active:cursor-grabbing' : '')}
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
                fill={row ? RAMP[classOf(value(row), lo, hi)] : '#ededed'}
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
                fontSize={11 / zoom}
                className="font-mono"
                fontWeight={code === selected ? 600 : 500}
                fill="#171717"
                stroke="#ffffff"
                strokeOpacity={0.9}
                strokeWidth={3 / zoom}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {mapLabel(code)}
              </text>
            )
          })}
        </g>
      </svg>

      {hovered && hover && (
        <div
          className="pointer-events-none absolute z-10 w-56 rounded-lg border border-line bg-card px-3 py-2.5 text-[13px] shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
          style={{ left: Math.min(hover.x + 16, hover.w - 232), top: hover.y + 16 }}
        >
          <div className="font-medium text-ink">{regionByCode[hovered.code].name}</div>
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

      <div className="absolute top-0 right-0 flex flex-col overflow-hidden rounded-lg border border-line-strong bg-card">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.4)} className="grid size-8 place-items-center text-ink-2 transition-colors hover:bg-raised hover:text-ink">
          <Plus size={16} strokeWidth={1.5} />
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)} className="grid size-8 place-items-center border-t border-line text-ink-2 transition-colors hover:bg-raised hover:text-ink">
          <Minus size={16} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label="Reset view"
          onClick={() => {
            setZoom(1)
            setPan({ x: 0, y: 0 })
          }}
          className="grid size-8 place-items-center border-t border-line text-ink-2 transition-colors hover:bg-raised hover:text-ink"
        >
          <RotateCcw size={14} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  )
}
