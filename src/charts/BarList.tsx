import type { ReactNode } from 'react'
import { signed } from '../lib/format'
import { Legend, PlotHost, TipLayer } from './kit'
import { useTip } from './hooks'
import { AXIS, C, GRID, INK, INK_2, MUTED, SURFACE, fitText, linear, niceTicks, textWidth, txt, type LegendEntry } from './theme'

export interface BarRow {
  key: string
  code?: string
  label: string
  value: number
  color: string
  /** Per-row benchmark, drawn as a tick across the bar */
  ref?: number
  highlight?: boolean
  /** Drawn faintly: outside the comparison set */
  muted?: boolean
  tip?: ReactNode
}

/** Path for a bar square at the baseline and rounded at the data end */
function barPath(x0: number, x1: number, yc: number, t: number) {
  const r = Math.min(4, t / 2, Math.max(0, x1 - x0))
  const y0 = yc - t / 2
  const y1 = yc + t / 2
  return `M${x0} ${y0}H${x1 - r}Q${x1} ${y0} ${x1} ${y0 + r}V${y1 - r}Q${x1} ${y1} ${x1 - r} ${y1}H${x0}Z`
}

/**
 * Horizontal bars from a zero baseline, one row per item, rows sharing the
 * plot height. Value and gap columns sit to the right of the bars.
 */
export function BarList({
  rows,
  domain = [0, 1],
  axisTitle,
  average,
  averageLabel = 'Average',
  legend,
  valueHeader = 'Score',
  deltaHeader,
  delta,
  fmtValue,
  onSelect,
  maxBar = 14,
}: {
  rows: BarRow[]
  domain?: [number, number]
  axisTitle: string
  average?: number
  averageLabel?: string
  legend?: LegendEntry[]
  valueHeader?: string
  deltaHeader?: string
  delta?: (r: BarRow) => number
  fmtValue: (v: number) => string
  onSelect?: (key: string) => void
  maxBar?: number
}) {
  const { tip, show, hide } = useTip()
  return (
    <PlotHost>
      {({ w, h }) => {
        const hasCode = rows.some((r) => r.code)
        const codeW = hasCode ? Math.max(...rows.map((r) => textWidth(r.code ?? '', 11.5, 600))) + 10 : 0
        const nameMax = Math.max(...rows.map((r) => textWidth(r.label, 12)))
        const labelW = codeW + Math.min(nameMax + 6, Math.max(60, w * (hasCode ? 0.3 : 0.24)))
        const valW = 46
        const deltaW = delta ? Math.max(54, textWidth(deltaHeader ?? '', 11) + 14) : 0
        const x0 = labelW + 12
        const x1 = w - valW - deltaW - 10
        const legendH = legend ? 22 : 0
        const headY = legendH + 10
        const top = headY + 10
        const bottom = h - 36
        const rh = (bottom - top) / rows.length
        const t = Math.max(4, Math.min(maxBar, rh * 0.58))
        const x = linear(domain[0], domain[1], x0, x1)
        const { ticks, fmt: tf } = niceTicks(domain[0], domain[1], Math.max(2, Math.min(5, Math.floor((x1 - x0) / 70))))
        const nameSize = rh < 18 ? 11 : 12

        return (
          <>
            <svg data-plot width={w} height={h} role="img" aria-label={axisTitle}>
              {legend && <Legend items={legend} y={8} />}
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={x(v)} x2={x(v)} y1={top} y2={bottom} stroke={GRID} />
                  <text x={x(v)} y={bottom + 15} textAnchor="middle" {...txt(11, MUTED)}>
                    {tf(v)}
                  </text>
                </g>
              ))}
              <line x1={x0} x2={x1} y1={bottom} y2={bottom} stroke={AXIS} />
              <text x={x1} y={bottom + 30} textAnchor="end" {...txt(11, INK_2)}>
                {axisTitle}
              </text>
              <text x={w - deltaW - 2} y={headY} textAnchor="end" {...txt(11, MUTED)}>
                {valueHeader}
              </text>
              {delta && (
                <text x={w - 2} y={headY} textAnchor="end" {...txt(11, MUTED)}>
                  {deltaHeader}
                </text>
              )}

              {rows.map((r, i) => {
                const yc = top + rh * (i + 0.5)
                const ink = r.highlight ? INK : INK_2
                const weight = r.highlight ? 600 : 400
                return (
                  <g
                    key={r.key}
                    style={{ cursor: onSelect ? 'pointer' : undefined }}
                    onClick={onSelect ? () => onSelect(r.key) : undefined}
                    onPointerMove={r.tip ? (e) => show(e, r.tip) : undefined}
                    onPointerLeave={hide}
                    opacity={r.muted ? 0.4 : 1}
                  >
                    <rect x={0} y={yc - rh / 2} width={w} height={rh} fill={r.highlight ? C.highlight : SURFACE} rx={4} />
                    {hasCode && (
                      <text x={4} y={yc} dominantBaseline="central" {...txt(11.5, ink, 600)}>
                        {r.code}
                      </text>
                    )}
                    <text x={4 + codeW} y={yc} dominantBaseline="central" {...txt(nameSize, ink, r.highlight ? 500 : 400)}>
                      {fitText(r.label, labelW - codeW - 2, nameSize)}
                    </text>
                    <path d={barPath(x0, Math.max(x0, x(r.value)), yc, t)} fill={r.color} />
                    {r.ref != null && (
                      <line x1={x(r.ref)} x2={x(r.ref)} y1={yc - t / 2 - 3} y2={yc + t / 2 + 3} stroke={INK} strokeWidth={1.5} />
                    )}
                    <text x={w - deltaW - 2} y={yc} dominantBaseline="central" textAnchor="end" {...txt(12, ink, weight)}>
                      {fmtValue(r.value)}
                    </text>
                    {delta && (
                      <text
                        x={w - 2}
                        y={yc}
                        dominantBaseline="central"
                        textAnchor="end"
                        {...txt(12, delta(r) < -0.0005 ? '#a8361f' : INK_2)}
                      >
                        {signed(delta(r))}
                      </text>
                    )}
                  </g>
                )
              })}

              {average != null && (
                <g>
                  <line x1={x(average)} x2={x(average)} y1={top - 2} y2={bottom} stroke={C.avg} strokeWidth={1.25} strokeDasharray="4 3" />
                  <text x={x(average)} y={headY} textAnchor="middle" {...txt(11, INK_2)}>
                    {averageLabel} {fmtValue(average)}
                  </text>
                </g>
              )}
            </svg>
            <TipLayer tip={tip} width={w} height={h} />
          </>
        )
      }}
    </PlotHost>
  )
}
