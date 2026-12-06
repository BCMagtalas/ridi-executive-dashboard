import type { RegionYear } from '../lib/data'
import { fmt } from '../lib/format'
import { ChartTooltipBox } from '../components/ui'
import { Legend, PlotHost, TipLayer } from './kit'
import { useTip } from './hooks'
import { AXIS, C, GRID, INK, INK_2, ISLAND_COLOR, MUTED, SURFACE, linear, niceTicks, textWidth, txt } from './theme'

/** Every region on one RIDI axis; the selected region is marked and labelled */
export function StripPlot({
  rows,
  selected,
  average,
  avgLabel,
  onSelect,
}: {
  rows: RegionYear[]
  selected: string
  average: number
  avgLabel: string
  onSelect: (code: string) => void
}) {
  const { tip, show, hide } = useTip()
  return (
    <PlotHost>
      {({ w, h }) => {
        const values = rows.map((r) => r.RIDI)
        const lo = Math.floor(Math.min(...values) * 10) / 10
        const hi = Math.min(1, Math.ceil(Math.max(...values) * 10) / 10)
        const { ticks, fmt: tf } = niceTicks(lo, hi, Math.max(3, Math.floor(w / 90)))
        // End tick labels are centred on the ends, so leave half a label of room
        const left = Math.max(8, textWidth(tf(ticks[0]), 11) / 2 + 2)
        const right = w - Math.max(8, textWidth(tf(ticks[ticks.length - 1]), 11) / 2 + 2)
        const x = linear(lo, hi, left, right)
        const axisY = h - 34
        const LANE = 11
        const R = 4.5

        // Spread marks that would touch over three lanes
        const lanes = [-Infinity, -Infinity, -Infinity]
        const placed = [...rows]
          .sort((a, b) => a.RIDI - b.RIDI)
          .map((r) => {
            const px = x(r.RIDI)
            let lane = lanes.findIndex((last) => px - last > R * 2 + 2)
            if (lane === -1) lane = lanes.indexOf(Math.min(...lanes))
            lanes[lane] = px
            return { r, px, cy: axisY - 12 - lane * LANE }
          })
        const sel = placed.find((p) => p.r.code === selected)!
        const selText = `${sel.r.code} ${fmt(sel.r.RIDI)}`
        const tw = textWidth(selText, 12, 600)
        const tx = Math.max(left, Math.min(right - tw, sel.px - tw / 2))
        const ax = x(average)
        const topY = axisY - 12 - 2 * LANE - 14

        return (
          <>
            <svg data-plot width={w} height={h} role="img" aria-label="RIDI of every region on one axis" fontFamily="inherit">
              <Legend
                x={0}
                y={8}
                items={[
                  ...Object.entries(ISLAND_COLOR)
                    .filter(([g]) => rows.some((r) => r.island === g))
                    .map(([g, color]) => ({ label: g, color, kind: 'dot' as const })),
                  { label: selected, color: INK, kind: 'ring' },
                  { label: avgLabel, color: C.avg, kind: 'dashed' },
                ]}
              />
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={x(t)} x2={x(t)} y1={topY} y2={axisY} stroke={GRID} />
                  <line x1={x(t)} x2={x(t)} y1={axisY} y2={axisY + 4} stroke={AXIS} />
                  <text x={x(t)} y={axisY + 16} textAnchor="middle" {...txt(11, MUTED)}>
                    {tf(t)}
                  </text>
                </g>
              ))}
              <line x1={left} x2={right} y1={axisY} y2={axisY} stroke={AXIS} />
              <text x={right} y={axisY + 30} textAnchor="end" {...txt(11, INK_2)}>
                RIDI score (0–1)
              </text>
              <line x1={ax} x2={ax} y1={topY} y2={axisY} stroke={C.avg} strokeWidth={1.25} strokeDasharray="4 3" />
              {placed.map(({ r, px, cy }) => {
                const isSel = r.code === selected
                if (isSel) return null
                return (
                  <circle
                    key={r.code}
                    cx={px}
                    cy={cy}
                    r={R}
                    fill={ISLAND_COLOR[r.island]}
                    stroke={SURFACE}
                    strokeWidth={2}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onSelect(r.code)}
                    onPointerMove={(e) => show(e, <ChartTooltipBox title={`${r.code} · ${r.name}`} rows={[{ label: 'RIDI', value: fmt(r.RIDI) }, { label: 'Rank', value: `#${r.nationalRank} of 18` }]} />)}
                    onPointerLeave={hide}
                  />
                )
              })}
              <line x1={sel.px} x2={sel.px} y1={topY + 4} y2={sel.cy - 6} stroke={INK} strokeWidth={1} />
              <circle cx={sel.px} cy={sel.cy} r={8.5} fill="none" stroke={INK} strokeWidth={2} />
              <circle cx={sel.px} cy={sel.cy} r={6} fill={ISLAND_COLOR[sel.r.island]} stroke={SURFACE} strokeWidth={1.5} />
              <text x={tx} y={topY} {...txt(12, INK, 600)}>
                {selText}
              </text>
            </svg>
            <TipLayer tip={tip} width={w} height={h} />
          </>
        )
      }}
    </PlotHost>
  )
}
