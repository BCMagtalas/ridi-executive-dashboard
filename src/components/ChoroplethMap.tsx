import { useMemo, useRef, useState } from 'react'
import { geoIdentity, geoPath, type GeoProjection } from 'd3-geo'
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import regionsGeo from '../data/regions.geo.json'
import { mapLabel, regionByCode, type RegionYear } from '../lib/data'
import { fmt } from '../lib/format'
import { RAMP, classOf } from '../lib/ramp'
import { cx } from '../lib/cx'
import { AXIS, FONT, INK, INK_2, SURFACE, textWidth, txt } from '../charts/theme'
import { useSize } from '../charts/hooks'
import { ChartTooltipBox } from './ui'

type RegionFeature = Feature<Polygon | MultiPolygon, { code: string }>
const GEO = regionsGeo as unknown as FeatureCollection<Polygon | MultiPolygon, { code: string }>
const FEATURES = GEO.features as RegionFeature[]

const PAD = 12
const ROW = 19
const LINE = 14

/** Greedy word wrap to a pixel width */
function wrapText(text: string, maxW: number, size: number, weight = 400) {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1]
    if (last !== undefined && textWidth(`${last} ${word}`, size, weight) <= maxW) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}
const LABEL_SIZE = 11
const HATCH = 'map-outside-hatch'

// Starting nudges where the centroid falls in the sea or on a neighbour
const LABEL_NUDGE: Record<string, [number, number]> = {
  NCR: [-42, 4],
  MIM: [-14, 10],
  R04A: [6, 4],
  R03: [-4, 6],
  NIR: [-6, 0],
  R07: [8, -4],
}

// Every projected vertex, for testing where land lies
function vertices(f: RegionFeature): Position[] {
  const g = f.geometry
  return g.type === 'Polygon' ? g.coordinates.flat() : g.coordinates.flat(2)
}

/** Fits the map in the box and keeps the legend clear of land */
function layout(w: number, h: number, legendW: number, legendH: number) {
  const fit = (x0: number, y0: number, x1: number, y1: number) =>
    geoIdentity().reflectY(true).fitExtent(
      [
        [x0, y0],
        [x1, y1],
      ],
      GEO,
    ) as unknown as GeoProjection

  // Overlay: legend in the empty sea west of Luzon, map shifted right as far as needed
  const overlay = fit(PAD, PAD, w - PAD, h - PAD)
  const pts = FEATURES.flatMap(vertices).map((p) => overlay(p as [number, number])!)
  const bandBottom = PAD + legendH + 10
  const minX = Math.min(...pts.filter(([, y]) => y <= bandBottom).map(([x]) => x))
  const maxX = Math.max(...pts.map(([x]) => x))
  const need = PAD + legendW + 14 - minX
  const slack = w - PAD - maxX
  const options: { p: GeoProjection; s: number }[] = []
  if (need <= slack) {
    const [tx, ty] = overlay.translate()
    overlay.translate([tx + Math.max(0, need), ty])
    options.push({ p: overlay, s: overlay.scale() })
  }
  // Legend as its own column, or as a band above the map
  const side = fit(PAD + legendW + 16, PAD, w - PAD, h - PAD)
  const top = fit(PAD, PAD + legendH + 14, w - PAD, h - PAD)
  options.push({ p: side, s: side.scale() }, { p: top, s: top.scale() })
  return options.reduce((a, b) => (b.s > a.s * 1.001 ? b : a)).p
}

interface Placed {
  code: string
  nx: number
  ny: number
  text: string
  x: number
  y: number
  ax: number
  ay: number
  w: number
  bold: boolean
}

/** Greedy label placement: try nearby spots, then further ones with a leader line */
function placeLabels(items: Omit<Placed, 'x' | 'y'>[], blocked: { x0: number; y0: number; x1: number; y1: number }[], w: number, h: number) {
  const base: [number, number][] = [[0, 0]]
  for (const r of [10, 16, 24, 34, 46]) for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) base.push([dx * r, dy * r * 0.8])
  const boxes = [...blocked]
  const hit = (b: { x0: number; y0: number; x1: number; y1: number }) => boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)
  const out: Placed[] = []
  for (const it of items) {
    let best: Placed | null = null
    for (const [bx, by] of base) {
      const dx = bx + it.nx
      const dy = by + it.ny
      const x = it.ax + dx
      const y = it.ay + dy
      const b = { x0: x - it.w / 2 - 2, y0: y - 8, x1: x + it.w / 2 + 2, y1: y + 8 }
      if (b.x0 < 0 || b.x1 > w || b.y0 < 0 || b.y1 > h) continue
      if (!hit(b)) {
        best = { ...it, x, y }
        boxes.push(b)
        break
      }
    }
    out.push(best ?? { ...it, x: it.ax + it.nx, y: it.ay + it.ny })
  }
  return out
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
  /** Some regions sit outside the comparison set and are drawn hatched */
  outside?: boolean
}) {
  const byCode = useMemo(() => Object.fromEntries(rows.map((r) => [r.code, r])), [rows])
  const values = rows.map(value)
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const rank = useMemo(() => {
    const sorted = [...rows].sort((a, b) => value(b) - value(a))
    return Object.fromEntries(sorted.map((r, i) => [r.code, i + 1]))
  }, [rows, value])

  const [box, size] = useSize<HTMLDivElement>()
  const w = size.w
  const h = size.h

  // Legend rows: classes darkest first, then the selected region and any outside regions
  const classes = RAMP.map((c, i) => {
    const a = lo + ((hi - lo) * i) / RAMP.length
    const b = lo + ((hi - lo) * (i + 1)) / RAMP.length
    return { c, label: `${fmt(a)}–${fmt(i === RAMP.length - 1 ? b : b - 0.001)}` }
  }).reverse()
  // Long region names wrap so the legend stays narrow; the text column is as wide as the widest short label
  const textW = Math.max(130, ...[...classes.map((c) => c.label), 'Outside comparison set'].map((s) => textWidth(s, 11.5)))
  const extra = [
    { key: 'sel', lines: wrapText(regionByCode[selected]?.name ?? selected, textW, 11.5, 600) },
    ...(outside ? [{ key: 'out', lines: ['Outside comparison set'] }] : []),
  ].reduce<{ key: string; lines: string[]; y: number }[]>((acc, e) => {
    const prev = acc[acc.length - 1]
    acc.push({ ...e, y: prev ? prev.y + ROW + (prev.lines.length - 1) * LINE : 10 + classes.length * ROW })
    return acc
  }, [])
  const extraLines = extra.reduce((n, e) => n + e.lines.length, 0)
  const legendW = Math.max(textWidth(legendTitle, 12, 600), 26 + Math.max(...extra[0].lines.map((s) => textWidth(s, 11.5, 600)), ...extra.slice(1).flatMap((e) => e.lines).concat(classes.map((c) => c.label)).map((s) => textWidth(s, 11.5))))
  const legendH = 12 + (classes.length + extra.length) * ROW + (extraLines - extra.length) * LINE

  const { path, kmPx } = useMemo(() => {
    if (!w || !h) return { path: null, kmPx: 0 }
    const p = layout(w, h, legendW, legendH)
    // Plain longitude and latitude; one degree of longitude near 12°N is about 108.9 km
    return { path: geoPath(p), kmPx: p.scale() / 108.9 }
  }, [w, h, legendW, legendH])

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null)
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null)

  const clampPan = (p: { x: number; y: number }, z: number) => {
    const lim = ((z - 1) / 2) * Math.max(w, h) + 40
    return { x: Math.max(-lim, Math.min(lim, p.x)), y: Math.max(-lim, Math.min(lim, p.y)) }
  }
  const zoomBy = (f: number) => {
    const z = Math.max(1, Math.min(4, +(zoom * f).toFixed(2)))
    setZoom(z)
    setPan((p) => (z === 1 ? { x: 0, y: 0 } : clampPan(p, z)))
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
      if (dr.moved && zoom > 1) setPan(clampPan({ x: dr.ox + dx, y: dr.oy + dy }, zoom))
    }
    const rect = box.current?.getBoundingClientRect()
    const code = (e.target as Element).getAttribute?.('data-code')
    if (rect && code && !drag.current?.moved) setHover({ code, x: e.clientX - rect.left, y: e.clientY - rect.top })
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

  // Map coordinates to screen: zoom about the centre, then pan
  const toScreen = ([x, y]: [number, number]): [number, number] => [w / 2 + (x - w / 2) * zoom + pan.x, h / 2 + (y - h / 2) * zoom + pan.y]
  const transform = `translate(${pan.x} ${pan.y}) translate(${w / 2} ${h / 2}) scale(${zoom}) translate(${-w / 2} ${-h / 2})`

  // Scale bar and north arrow, bottom left over open sea
  const barW = 200 * kmPx * zoom
  const scaleBox = { x0: PAD, y0: h - PAD - 64, x1: PAD + Math.max(barW, 60) + 24, y1: h - PAD }

  const labels = (() => {
    if (!path) return []
    const items = FEATURES.filter((f) => byCode[f.properties.code])
      .map((f) => {
        const code = f.properties.code
        const [cx0, cy0] = path.centroid(f)
        const [nx, ny] = LABEL_NUDGE[code] ?? [0, 0]
        const [ax, ay] = toScreen([cx0, cy0])
        const text = mapLabel(code)
        const bold = code === selected
        return { code, text, ax, ay, nx, ny, w: textWidth(text, LABEL_SIZE, bold ? 650 : 500), bold, area: path.area(f) }
      })
      // Selected first, then small regions, which have the fewest good spots
      .sort((a, b) => (a.bold ? -1 : b.bold ? 1 : a.area - b.area))
    const legendBox = { x0: 0, y0: 0, x1: PAD + legendW + 8, y1: PAD + legendH + 8 }
    const zoomBox = { x0: w - 40, y0: 0, x1: w, y1: 92 }
    return placeLabels(items, [legendBox, zoomBox, scaleBox], w, h)
  })()

  const hovered = hover && byCode[hover.code]
  const ordered = [...FEATURES].sort((a, b) => (a.properties.code === selected ? 1 : b.properties.code === selected ? -1 : 0))
  const swatch = (fill: string, stroke = 'none', sw = 0) => <rect width={18} height={13} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />

  return (
    <div ref={box} className="absolute inset-0 select-none">
      {path && (
        <svg
          viewBox={`0 0 ${w} ${h}`}
          width={w}
          height={h}
          data-plot
          className={cx('absolute inset-0 block touch-none', zoom > 1 ? 'cursor-grab active:cursor-grabbing' : '')}
          role="img"
          aria-label={`Map of Philippine regions shaded by ${metricName}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (drag.current = null)}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <pattern id={HATCH} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width={5} height={5} fill={SURFACE} />
              <line x1={0} y1={0} x2={0} y2={5} stroke={AXIS} strokeWidth={1.4} />
            </pattern>
          </defs>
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
                  fill={row ? RAMP[classOf(value(row), lo, hi)] : `url(#${HATCH})`}
                  stroke={isSel ? INK : SURFACE}
                  strokeWidth={(isSel ? 1.75 : 0.75) / zoom}
                  strokeLinejoin="round"
                  className={cx(row && 'cursor-pointer transition-opacity duration-150 hover:opacity-80')}
                />
              )
            })}
          </g>

          {labels.map((l) => {
            const moved = Math.hypot(l.x - l.ax, l.y - l.ay) > 22
            return (
              <g key={l.code} pointerEvents="none">
                {moved && (
                  <>
                    <line
                      x1={l.ax}
                      y1={l.ay}
                      x2={l.x + (Math.abs(l.x - l.ax) > Math.abs(l.y - l.ay) ? Math.sign(l.ax - l.x) * (l.w / 2 + 3) : 0)}
                      y2={l.y + (Math.abs(l.x - l.ax) > Math.abs(l.y - l.ay) ? 0 : Math.sign(l.ay - l.y) * 7)}
                      stroke={INK_2}
                      strokeWidth={0.75}
                    />
                    <circle cx={l.ax} cy={l.ay} r={1.6} fill={INK} />
                  </>
                )}
                <text
                  x={l.x}
                  y={l.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={LABEL_SIZE}
                  fontFamily={FONT}
                  fontWeight={l.bold ? 650 : 500}
                  fill={INK}
                  stroke={SURFACE}
                  strokeOpacity={0.9}
                  strokeWidth={3}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {l.text}
                </text>
              </g>
            )
          })}

          {/* legend, scale and north arrow keep their size and place while zooming */}
          <g transform={`translate(${PAD} ${PAD + 10})`}>
            <text x={0} y={0} {...txt(12, INK, 600)}>
              {legendTitle}
            </text>
            {classes.map(({ c, label }, i) => (
              <g key={c} transform={`translate(0 ${10 + i * ROW})`}>
                {swatch(c)}
                <text x={26} y={7} dominantBaseline="central" {...txt(11.5, INK_2)}>
                  {label}
                </text>
              </g>
            ))}
            {extra.map(({ key, lines, y }) => (
              <g key={key} transform={`translate(0 ${y})`}>
                {key === 'sel' ? swatch('none', INK, 1.75) : swatch(`url(#${HATCH})`, AXIS, 0.75)}
                <text x={26} y={7} dominantBaseline="central" {...(key === 'sel' ? txt(11.5, INK, 600) : txt(11.5, INK_2))}>
                  {lines.map((line, j) => (
                    <tspan key={j} x={26} dy={j ? LINE : 0}>
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            ))}
          </g>
          <g transform={`translate(${PAD + 6} ${h - PAD - 18})`}>
            <g transform="translate(6 -30)">
              <path d="M0 -14 L6 4 L0 0 L-6 4 Z" fill={INK} />
              <text x={0} y={16} textAnchor="middle" {...txt(10.5, INK, 600)}>
                N
              </text>
            </g>
            {[0, 1, 2, 3].map((i) => (
              <rect key={i} x={(i * barW) / 4} y={0} width={barW / 4} height={5} fill={i % 2 ? SURFACE : INK} stroke={INK} strokeWidth={0.75} />
            ))}
            <text x={0} y={17} textAnchor="middle" {...txt(10.5, INK_2)}>
              0
            </text>
            {barW / 2 >= 34 && (
              <text x={barW / 2} y={17} textAnchor="middle" {...txt(10.5, INK_2)}>
                100
              </text>
            )}
            <text x={barW} y={17} textAnchor="middle" {...txt(10.5, INK_2)}>
              200
            </text>
            <text x={barW + 6} y={3} dominantBaseline="central" {...txt(10.5, INK_2)}>
              km
            </text>
          </g>
        </svg>
      )}

      {hovered && hover && (
        <div
          data-export-ignore
          className="pointer-events-none absolute z-10"
          style={{
            left: hover.x,
            top: hover.y,
            transform: `translate(${hover.x > w / 2 ? 'calc(-100% - 14px)' : '14px'}, ${hover.y > h / 2 ? 'calc(-100% - 14px)' : '14px'})`,
          }}
        >
          <ChartTooltipBox
            title={`${hovered.code} · ${regionByCode[hovered.code].name}`}
            rows={[
              { label: metricName, value: fmt(value(hovered)) },
              { label: 'Rank', value: `#${rank[hovered.code]} of ${rows.length}` },
            ]}
          />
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
