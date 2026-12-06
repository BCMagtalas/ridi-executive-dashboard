import type { RegionYear } from '../lib/data'
import { fmt } from '../lib/format'
import { ChartTooltipBox } from '../components/ui'
import { Legend, PlotHost, TipLayer } from './kit'
import { useTip } from './hooks'
import { AXIS, C, GRID, INK, INK_2, ISLAND_COLOR, MUTED, SURFACE, linear, niceTicks, txt } from './theme'

export interface Group {
  group: string
  regions: RegionYear[]
  EIDI: number
  SIDI: number
  RIDI: number
}

function columnPath(xc: number, w: number, y0: number, y1: number) {
  const r = Math.min(4, w / 2, y0 - y1)
  const x0 = xc - w / 2
  const x1 = xc + w / 2
  return `M${x0} ${y0}V${y1 + r}Q${x0} ${y1} ${x0 + r} ${y1}H${x1 - r}Q${x1} ${y1} ${x1} ${y1 + r}V${y0}Z`
}

/** Group means as columns from zero, each region's own value as a dot on its column */
export function GroupColumns({ groups, selected }: { groups: Group[]; selected: string }) {
  const { tip, show, hide } = useTip()
  return (
    <PlotHost>
      {({ w, h }) => {
        const left = 40
        const top = 44
        const right = w - 8
        const bottom = h - 44
        const y = linear(0, 1, bottom, top)
        const { ticks, fmt: tf } = niceTicks(0, 1, Math.max(3, Math.min(5, Math.floor((bottom - top) / 60))))
        const band = (right - left) / groups.length
        const colW = Math.min(40, band * 0.22)
        const gap = 2
        const keys = [
          { k: 'EIDI' as const, color: C.econ },
          { k: 'SIDI' as const, color: C.social },
        ]
        return (
          <>
            <svg data-plot width={w} height={h} role="img" aria-label="Island group averages of EIDI and SIDI">
              <Legend
                x={0}
                y={8}
                items={[
                  { label: 'EIDI mean', color: C.econ, kind: 'square' },
                  { label: 'SIDI mean', color: C.social, kind: 'square' },
                  { label: 'Region', color: '#4b5059', kind: 'ring' },
                  { label: selected, color: INK, kind: 'dot' },
                ]}
              />
              <text x={0} y={top - 14} {...txt(11, INK_2)}>
                Score (0–1)
              </text>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke={GRID} />
                  <text x={left - 8} y={y(t)} textAnchor="end" dominantBaseline="central" {...txt(11, MUTED)}>
                    {tf(t)}
                  </text>
                </g>
              ))}
              {groups.map((g, gi) => {
                const center = left + band * (gi + 0.5)
                return (
                  <g key={g.group}>
                    {keys.map(({ k }, ki) => (
                      <text key={k} x={center + (ki === 0 ? -4 : 4)} y={bottom + 15} textAnchor={ki === 0 ? 'end' : 'start'} {...txt(11, INK_2, 500)}>
                        {fmt(g[k])}
                      </text>
                    ))}
                    <rect x={center - 18} y={bottom + 40} width={36} height={3} rx={1.5} fill={ISLAND_COLOR[g.group] ?? AXIS} />
                    <text x={center} y={bottom + 34} textAnchor="middle" {...txt(12, INK, 500)}>
                      {g.group}
                      <tspan {...txt(11, MUTED)}> (n = {g.regions.length})</tspan>
                    </text>
                    {keys.map(({ k, color }, ki) => {
                      const xc = center + (ki === 0 ? -(colW / 2 + gap / 2) : colW / 2 + gap / 2)
                      return (
                        <g
                          key={k}
                          onPointerMove={(e) =>
                            show(
                              e,
                              <ChartTooltipBox
                                title={`${g.group} · ${g.regions.length} regions`}
                                rows={[
                                  { label: 'RIDI', value: fmt(g.RIDI) },
                                  { label: 'EIDI', value: fmt(g.EIDI), color: C.econ },
                                  { label: 'SIDI', value: fmt(g.SIDI), color: C.social },
                                ]}
                              />,
                            )
                          }
                          onPointerLeave={hide}
                        >
                          <path d={columnPath(xc, colW, bottom, y(g[k]))} fill={color} />

                          {g.regions.map((r, ri) => {
                            const isSel = r.code === selected
                            const jitter = ((ri % 3) - 1) * Math.min(7, colW / 4)
                            return isSel ? null : (
                              <circle
                                key={r.code}
                                cx={xc + jitter}
                                cy={y(r[k])}
                                r={3}
                                fill={SURFACE}
                                stroke={INK_2}
                                strokeWidth={1.25}
                                onPointerMove={(e) => {
                                  e.stopPropagation()
                                  show(e, <ChartTooltipBox title={`${r.code} · ${r.name}`} rows={[{ label: k, value: fmt(r[k]) }]} />)
                                }}
                              />
                            )
                          })}
                          {g.regions
                            .filter((r) => r.code === selected)
                            .map((r) => (
                              <circle key={r.code} cx={xc} cy={y(r[k])} r={4.5} fill={INK} stroke={SURFACE} strokeWidth={2} />
                            ))}
                        </g>
                      )
                    })}
                  </g>
                )
              })}
              <line x1={left} x2={right} y1={bottom} y2={bottom} stroke={AXIS} />
            </svg>
            <TipLayer tip={tip} width={w} height={h} />
          </>
        )
      }}
    </PlotHost>
  )
}
