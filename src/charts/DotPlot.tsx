import { fmt, signed } from '../lib/format'
import { ChartTooltipBox } from '../components/ui'
import { Legend, PlotHost, SwatchMark, TipLayer } from './kit'
import { useTip } from './hooks'
import { AXIS, GRID, INK, INK_2, MUTED, SURFACE, linear, niceTicks, scoreDomain, textWidth, txt, type Swatch } from './theme'

export interface DotSeries {
  key: string
  label: string
  color: string
  kind: Extract<Swatch, 'dot' | 'ring' | 'triangle' | 'diamond'>
}

export interface DotRow {
  label: string
  /** One value per series, in series order */
  values: number[]
}

/**
 * Cleveland dot plot: one row per sector or dimension. The first series is
 * the selected region; the second is the comparison average, joined to it by
 * a bar that shows the gap.
 */
export function DotPlot({ rows, series, axisTitle }: { rows: DotRow[]; series: DotSeries[]; axisTitle: string }) {
  const { tip, show, hide } = useTip()
  return (
    <PlotHost>
      {({ w, h }) => {
        const [lo, hi] = scoreDomain(rows.flatMap((r) => r.values), 0.05, 0.02)
        const labelW = Math.max(...rows.map((r) => textWidth(r.label, 12))) + 8
        const valW = Math.max(48, textWidth(series[0].label, 11) + 12)
        const gapW = textWidth('Gap vs avg', 11) + 18
        const x0 = labelW + 12
        const x1 = w - valW - gapW - 16
        const top = 42
        const bottom = h - 36
        const rh = (bottom - top) / rows.length
        const x = linear(lo, hi, x0, x1)
        const { ticks, fmt: tf } = niceTicks(lo, hi, Math.max(3, Math.min(6, Math.floor((x1 - x0) / 80))))

        return (
          <>
            <svg data-plot width={w} height={h} role="img" aria-label={axisTitle}>
              <Legend x={0} y={8} items={series.map((s) => ({ label: s.label, color: s.color, kind: s.kind }))} />
              <text x={w - gapW - 2} y={top - 10} textAnchor="end" {...txt(11, MUTED)}>
                {series[0].label}
              </text>
              <text x={w - 2} y={top - 10} textAnchor="end" {...txt(11, MUTED)}>
                Gap vs avg
              </text>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={x(t)} x2={x(t)} y1={top} y2={bottom} stroke={GRID} />
                  <text x={x(t)} y={bottom + 15} textAnchor="middle" {...txt(11, MUTED)}>
                    {tf(t)}
                  </text>
                </g>
              ))}
              <line x1={x0} x2={x1} y1={bottom} y2={bottom} stroke={AXIS} />
              <text x={x1} y={bottom + 30} textAnchor="end" {...txt(11, INK_2)}>
                {axisTitle}
              </text>

              {rows.map((r, i) => {
                const yc = top + rh * (i + 0.5)
                const [selV, avgV] = r.values
                const gap = selV - avgV
                return (
                  <g
                    key={r.label}
                    onPointerMove={(e) =>
                      show(
                        e,
                        <ChartTooltipBox
                          title={r.label}
                          rows={series.map((s, k) => ({ label: s.label, value: fmt(r.values[k]), color: s.color }))}
                        />,
                      )
                    }
                    onPointerLeave={hide}
                  >
                    <rect x={0} y={yc - rh / 2} width={w} height={rh} fill={SURFACE} />
                    {i > 0 && <line x1={0} x2={w} y1={yc - rh / 2} y2={yc - rh / 2} stroke={GRID} />}
                    <text x={0} y={yc} dominantBaseline="central" {...txt(12, INK)}>
                      {r.label}
                    </text>
                    <line x1={x(avgV)} x2={x(selV)} y1={yc} y2={yc} stroke={AXIS} strokeWidth={3} strokeLinecap="round" />
                    {series
                      .map((s, k) => ({ s, k }))
                      .reverse()
                      .map(({ s, k }) => (
                        <g key={s.key} transform={`translate(${x(r.values[k]) - 8} ${yc})`}>
                          {k === 0 ? (
                            <circle cx={8} cy={0} r={5.5} fill={s.color} stroke={SURFACE} strokeWidth={2} />
                          ) : (
                            <SwatchMark kind={s.kind} color={s.color} />
                          )}
                        </g>
                      ))}
                    <text x={w - gapW - 2} y={yc} textAnchor="end" dominantBaseline="central" {...txt(12, INK, 500)}>
                      {fmt(selV)}
                    </text>
                    <text x={w - 2} y={yc} textAnchor="end" dominantBaseline="central" {...txt(12, gap < -0.0005 ? '#c5282b' : INK_2)}>
                      {signed(gap)}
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

