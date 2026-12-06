import { useState } from 'react'
import { fmt } from '../lib/format'
import { ChartTooltipBox } from '../components/ui'
import { Legend, PlotHost } from './kit'
import { AXIS, GRID, INK, INK_2, MUTED, SURFACE, linear, niceTicks, scoreDomain, textWidth, txt, type Swatch } from './theme'

export interface LineSeries {
  key: string
  label: string
  color: string
  kind: Extract<Swatch, 'line' | 'dashed' | 'dotted'>
  values: number[]
  emphasis?: boolean
}

/** Score over the years, every series labelled at its end */
export function LinePlot({ years, series, marker, yTitle }: { years: number[]; series: LineSeries[]; marker?: number; yTitle: string }) {
  const [hover, setHover] = useState<number | null>(null)
  return (
    <PlotHost>
      {({ w, h }) => {
        const all = series.flatMap((s) => s.values)
        const [lo, hi] = scoreDomain(all)
        const nt = niceTicks(lo, hi, Math.max(3, Math.min(6, Math.floor(h / 70))))
        // Extend the ticks so the axis always covers every value
        const ticks = [...nt.ticks]
        if (ticks[0] > lo + 1e-9) ticks.unshift(+(ticks[0] - nt.step).toFixed(6))
        if (ticks[ticks.length - 1] < hi - 1e-9) ticks.push(+(ticks[ticks.length - 1] + nt.step).toFixed(6))
        const tf = nt.fmt
        const endLabels = series.map((s) => `${s.label} ${fmt(s.values[s.values.length - 1])}`)
        const labelW = Math.max(...endLabels.map((l, i) => textWidth(l, 11.5, series[i].emphasis ? 600 : 400)))
        const left = 40
        const right = w - labelW - 22
        const top = 46
        const bottom = h - 26
        const x = linear(years[0], years[years.length - 1], left + 8, right)
        const y = linear(ticks[0], ticks[ticks.length - 1], bottom, top)

        // End labels in series order, pushed apart with leaders when they meet
        const ends = series
          .map((s, i) => ({ i, y0: y(s.values[s.values.length - 1]), y: y(s.values[s.values.length - 1]) }))
          .sort((a, b) => a.y0 - b.y0)
        for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 14)
        const overflow = ends.length ? ends[ends.length - 1].y - bottom : 0
        if (overflow > 0) ends.forEach((e) => (e.y -= overflow))
        const endY = Object.fromEntries(ends.map((e) => [e.i, e.y]))

        const pick = (clientX: number, rect: DOMRect) => {
          const px = clientX - rect.left
          let best = 0
          years.forEach((yr, i) => Math.abs(x(yr) - px) < Math.abs(x(years[best]) - px) && (best = i))
          setHover(best)
        }
        const tipLeft = hover == null ? 0 : x(years[hover]) + 200 > w ? x(years[hover]) - 196 : x(years[hover]) + 12

        return (
          <>
            <svg
              data-plot
              width={w}
              height={h}
              role="img"
              aria-label={`${yTitle} by year`}
              onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
              onPointerLeave={() => setHover(null)}
            >
              <Legend x={0} y={8} items={series.map((s) => ({ label: s.label, color: s.color, kind: s.kind }))} />
              <text x={0} y={top - 12} {...txt(11, INK_2)}>
                {yTitle}
              </text>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke={GRID} />
                  <text x={left - 8} y={y(t)} textAnchor="end" dominantBaseline="central" {...txt(11, MUTED)}>
                    {tf(t)}
                  </text>
                </g>
              ))}
              <line x1={left} x2={right} y1={bottom} y2={bottom} stroke={AXIS} />
              {years.map((yr) => (
                <text key={yr} x={x(yr)} y={bottom + 16} textAnchor="middle" {...txt(11, MUTED)}>
                  {yr}
                </text>
              ))}
              {marker != null && marker !== years[years.length - 1] && (
                <line x1={x(marker)} x2={x(marker)} y1={top} y2={bottom} stroke={AXIS} strokeDasharray="2 3" />
              )}

              {[...series].reverse().map((s) => {
                const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(years[i]).toFixed(1)} ${y(v).toFixed(1)}`).join('')
                const lastY = y(s.values[s.values.length - 1])
                const ly = endY[series.indexOf(s)]
                return (
                  <g key={s.key}>
                    <path
                      d={d}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      strokeDasharray={s.kind === 'dashed' ? '6 4' : s.kind === 'dotted' ? '1.5 4' : undefined}
                    />
                    {s.emphasis &&
                      s.values.map((v, i) => <circle key={i} cx={x(years[i])} cy={y(v)} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} />)}
                    {Math.abs(ly - lastY) > 1 && <line x1={right + 4} x2={right + 12} y1={lastY} y2={ly} stroke={AXIS} />}
                    <text x={right + 14} y={ly} dominantBaseline="central" {...txt(11.5, s.emphasis ? INK : INK_2, s.emphasis ? 600 : 400)}>
                      {endLabels[series.indexOf(s)]}
                    </text>
                  </g>
                )
              })}

              {hover != null && (
                <g data-export-ignore pointerEvents="none">
                  <line x1={x(years[hover])} x2={x(years[hover])} y1={top} y2={bottom} stroke={INK} strokeOpacity={0.25} />
                  {series.map((s) => (
                    <circle key={s.key} cx={x(years[hover])} cy={y(s.values[hover])} r={4.5} fill={s.color} stroke={SURFACE} strokeWidth={2} />
                  ))}
                </g>
              )}
            </svg>
            {hover != null && (
              <div data-export-ignore className="pointer-events-none absolute z-20" style={{ left: tipLeft, top: top }}>
                <ChartTooltipBox
                  title={years[hover]}
                  rows={series.map((s) => ({ label: s.label, value: fmt(s.values[hover]), color: s.color, dashed: s.kind !== 'line' }))}
                />
              </div>
            )}
          </>
        )
      }}
    </PlotHost>
  )
}

