import { fmt, signed } from '../lib/format'
import { ChartTooltipBox } from '../components/ui'
import { Legend, PlotHost, SwatchMark, TipLayer } from './kit'
import { useTip } from './hooks'
import { AXIS, GRID, INK, INK_2, MUTED, SURFACE, fitText, niceTicks, textWidth, txt } from './theme'
import type { DotRow, DotSeries } from './DotPlot'

/**
 * Radar chart: one spoke per sector or dimension, scored from zero at the
 * centre, so the shape's size is honest. The first series is the selected
 * region (filled), the second the comparison average (dashed), the rest
 * peers (outlines with their marker at each spoke). Hovering a spoke shows
 * every series' score on it.
 */
export function RadarPlot({ rows, series, axisTitle }: { rows: DotRow[]; series: DotSeries[]; axisTitle: string }) {
  const { tip, show, hide } = useTip()
  return (
    <PlotHost>
      {({ w, h }) => {
        const n = rows.length
        const max = Math.max(...rows.flatMap((r) => r.values))
        const { ticks, fmt: tf } = niceTicks(0, max, 4)
        const outer = ticks[ticks.length - 1] < max ? ticks[ticks.length - 1] + (ticks[1] - ticks[0]) : ticks[ticks.length - 1]
        const rings = [...ticks.filter((t) => t > 0 && t < outer), outer]

        const top = 30
        const labelW = Math.min(150, Math.max(...rows.map((r) => textWidth(r.label, 12))) + 6)
        const cx = w / 2
        const cy = top + (h - top) / 2
        const R = Math.max(40, Math.min((w - 2 * labelW - 24) / 2, (h - top - 56) / 2))
        const ang = (i: number) => -Math.PI / 2 + (2 * Math.PI * i) / n
        const pt = (i: number, v: number) => [cx + Math.cos(ang(i)) * (R * v) / outer, cy + Math.sin(ang(i)) * (R * v) / outer] as const
        const poly = (k: number) => rows.map((r, i) => pt(i, r.values[k]).join(',')).join(' ')
        const ringPath = (v: number) => rows.map((_, i) => pt(i, v).join(',')).join(' ')

        const tipFor = (r: DotRow) => (
          <ChartTooltipBox
            title={r.label}
            rows={[
              ...series.map((s, k) => ({ label: s.label, value: fmt(r.values[k]), color: s.color })),
              { label: 'Gap vs avg', value: signed(r.values[0] - r.values[1]) },
            ]}
          />
        )

        return (
          <>
            <svg data-plot width={w} height={h} role="img" aria-label={axisTitle}>
              <Legend x={0} y={8} items={series.map((s, k) => ({ label: s.label, color: s.color, kind: k === 0 ? 'square' : k === 1 ? 'dashed' : s.kind }))} />

              {/* Rings and spokes */}
              {rings.map((t) => (
                <polygon key={t} points={ringPath(t)} fill="none" stroke={t === outer ? AXIS : GRID} />
              ))}
              {rows.map((r, i) => {
                const [x, y] = pt(i, outer)
                return <line key={r.label} x1={cx} y1={cy} x2={x} y2={y} stroke={GRID} />
              })}
              {rings.map((t) => {
                // Ring values run up the gap between the first two spokes, clear of the marks on them
                const [x, y] = pt(0.5, t)
                return (
                  <text key={t} x={x} y={y} textAnchor="middle" dominantBaseline="central" {...txt(10.5, MUTED)}>
                    {tf(t)}
                  </text>
                )
              })}

              {/* Average, peers, then the selected region on top */}
              <polygon points={poly(1)} fill="none" stroke={series[1].color} strokeWidth={1.5} strokeDasharray="5 3" />
              {series.slice(2).map((s, j) => (
                <g key={s.key}>
                  <polygon points={poly(j + 2)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
                  {rows.map((r, i) => {
                    const [x, y] = pt(i, r.values[j + 2])
                    return <SwatchMark key={r.label} kind={s.kind} color={s.color} x={x - 8} y={y} />
                  })}
                </g>
              ))}
              <polygon points={poly(0)} fill={series[0].color} fillOpacity={0.14} stroke={series[0].color} strokeWidth={2} strokeLinejoin="round" />
              {rows.map((r, i) => {
                const [x, y] = pt(i, r.values[0])
                return <circle key={r.label} cx={x} cy={y} r={4} fill={series[0].color} stroke={SURFACE} strokeWidth={2} />
              })}

              {/* Spoke labels with the selected region's score; each spoke's wedge is its hover target */}
              {rows.map((r, i) => {
                const a = ang(i)
                const [lx, ly] = pt(i, outer * 1.06)
                const cos = Math.cos(a)
                const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end'
                // Name and score sit above the spoke's end at the top, below it at the bottom, centred beside it elsewhere
                const sin = Math.sin(a)
                const dy = sin < -0.8 ? -22 : sin > 0.8 ? 6 : -7
                const half = Math.PI / n
                const [ax, ay] = [cx + Math.cos(a - half) * (R + labelW), cy + Math.sin(a - half) * (R + labelW)]
                const [bx, by] = [cx + Math.cos(a + half) * (R + labelW), cy + Math.sin(a + half) * (R + labelW)]
                return (
                  <g key={r.label} onPointerMove={(e) => show(e, tipFor(r))} onPointerLeave={hide}>
                    <path d={`M${cx},${cy} L${ax},${ay} L${bx},${by} Z`} fill="transparent" />
                    <text x={lx} y={ly + dy} textAnchor={anchor} dominantBaseline="central" {...txt(12, INK)}>
                      {fitText(r.label, labelW, 12)}
                    </text>
                    <text x={lx} y={ly + dy + 14} textAnchor={anchor} dominantBaseline="central" {...txt(11.5, r.values[0] < r.values[1] - 0.0005 ? '#ce1126' : INK_2, 500)}>
                      {fmt(r.values[0])} ({signed(r.values[0] - r.values[1])})
                    </text>
                  </g>
                )
              })}
            </svg>
            <TipLayer tip={tip} width={w} height={h} />
          </>
        )
      }}
    </PlotHost>
  )
}
