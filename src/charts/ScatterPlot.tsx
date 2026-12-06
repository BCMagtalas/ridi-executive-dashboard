import type { RegionYear } from '../lib/data'
import { fmt } from '../lib/format'
import { ChartTooltipBox } from '../components/ui'
import { Legend, PlotHost, TipLayer } from './kit'
import { useTip } from './hooks'
import { AXIS, C, GRID, INK, INK_2, ISLAND_COLOR, MUTED, SURFACE, linear, niceTicks, textWidth, txt } from './theme'

type Box = { x0: number; y0: number; x1: number; y1: number }
const hits = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/** EIDI against SIDI, one mark per region, averages as reference lines */
export function ScatterPlot({
  rows,
  selected,
  avgE,
  avgS,
  onSelect,
}: {
  rows: RegionYear[]
  selected: string
  avgE: number
  avgS: number
  onSelect: (code: string) => void
}) {
  const { tip, show, hide } = useTip()
  return (
    <PlotHost>
      {({ w, h }) => {
        const all = rows.flatMap((r) => [r.EIDI, r.SIDI])
        const lo = Math.max(0, Math.floor((Math.min(...all) - 0.03) * 10) / 10)
        const hi = Math.min(1, Math.ceil((Math.max(...all) + 0.03) * 10) / 10)
        // One scale on both axes, so the plot is square and the EIDI = SIDI line runs at 45 degrees
        const side = Math.max(120, Math.min(w - 60, h - 84))
        const left = 44 + Math.max(0, (w - 60 - side) / 2)
        const bottom = h - 40
        const right = left + side
        const top = bottom - side
        const x = linear(lo, hi, left, right)
        const y = linear(lo, hi, bottom, top)
        const tk = niceTicks(lo, hi, Math.max(3, Math.min(8, Math.floor((right - left) / 70))))
        const tky = niceTicks(lo, hi, Math.max(3, Math.min(8, Math.floor((bottom - top) / 50))))

        const sel = rows.find((r) => r.code === selected)!
        const ordered = [sel, ...rows.filter((r) => r.code !== selected)]
        const R = 4.5
        const marks: Box[] = rows.map((r) => ({ x0: x(r.EIDI) - R, y0: y(r.SIDI) - R, x1: x(r.EIDI) + R, y1: y(r.SIDI) + R }))
        const taken: Box[] = []
        const labels: { code: string; x: number; y: number; anchor: 'start' | 'end' | 'middle' }[] = []
        for (const r of ordered) {
          const isSel = r.code === selected
          const size = isSel ? 12 : 11
          const tw = textWidth(r.code, size, isSel ? 600 : 400)
          const cx = x(r.EIDI)
          const cy = y(r.SIDI)
          const off = isSel ? 10 : 8
          const tries: { x: number; y: number; anchor: 'start' | 'end' | 'middle'; box: Box }[] = [
            { x: cx + off, y: cy, anchor: 'start', box: { x0: cx + off, y0: cy - 7, x1: cx + off + tw, y1: cy + 7 } },
            { x: cx - off, y: cy, anchor: 'end', box: { x0: cx - off - tw, y0: cy - 7, x1: cx - off, y1: cy + 7 } },
            { x: cx, y: cy - off - 4, anchor: 'middle', box: { x0: cx - tw / 2, y0: cy - off - 11, x1: cx + tw / 2, y1: cy - off + 3 } },
            { x: cx, y: cy + off + 5, anchor: 'middle', box: { x0: cx - tw / 2, y0: cy + off - 2, x1: cx + tw / 2, y1: cy + off + 12 } },
          ]
          const ok = tries.find(
            (t) =>
              t.box.x0 >= left &&
              t.box.x1 <= w &&
              t.box.y0 >= top - 6 &&
              t.box.y1 <= bottom &&
              !taken.some((b) => hits(b, t.box)) &&
              !marks.some((m, k) => rows[k].code !== r.code && hits(m, t.box)),
          )
          if (ok) {
            taken.push(ok.box)
            labels.push({ code: r.code, x: ok.x, y: ok.y, anchor: ok.anchor })
          }
        }

        const lineE = x(avgE)
        const lineS = y(avgS)
        return (
          <>
            <svg data-plot width={w} height={h} role="img" aria-label="EIDI against SIDI by region">
              <Legend
                x={left - 44}
                y={top - 36}
                items={[
                  ...Object.entries(ISLAND_COLOR)
                    .filter(([g]) => rows.some((r) => r.island === g))
                    .map(([g, color]) => ({ label: g, color, kind: 'dot' as const })),
                  { label: selected, color: INK, kind: 'ring' },
                  { label: 'Comparison average', color: C.avg, kind: 'dashed' },
                  { label: 'EIDI = SIDI', color: AXIS, kind: 'dotted' },
                ]}
              />
              {tk.ticks.map((t) => (
                <g key={`x${t}`}>
                  <line x1={x(t)} x2={x(t)} y1={top} y2={bottom} stroke={GRID} />
                  <text x={x(t)} y={bottom + 15} textAnchor="middle" {...txt(11, MUTED)}>
                    {tk.fmt(t)}
                  </text>
                </g>
              ))}
              {tky.ticks.map((t) => (
                <g key={`y${t}`}>
                  <line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke={GRID} />
                  <text x={left - 8} y={y(t)} textAnchor="end" dominantBaseline="central" {...txt(11, MUTED)}>
                    {tky.fmt(t)}
                  </text>
                </g>
              ))}
              <line x1={left} x2={right} y1={bottom} y2={bottom} stroke={AXIS} />
              <line x1={left} x2={left} y1={top} y2={bottom} stroke={AXIS} />
              <text x={right} y={bottom + 32} textAnchor="end" {...txt(11, INK_2)}>
                EIDI, economic infrastructure (0–1)
              </text>
              <text x={left - 44} y={top - 14} {...txt(11, INK_2)}>
                SIDI, social infrastructure (0–1)
              </text>

              <line x1={x(lo)} y1={y(lo)} x2={x(hi)} y2={y(hi)} stroke={AXIS} strokeWidth={1.25} strokeDasharray="1.5 4" strokeLinecap="round" />
              <line x1={lineE} x2={lineE} y1={top} y2={bottom} stroke={C.avg} strokeWidth={1.25} strokeDasharray="4 3" />
              <line x1={left} x2={right} y1={lineS} y2={lineS} stroke={C.avg} strokeWidth={1.25} strokeDasharray="4 3" />
              <text x={lineE + 4} y={bottom - 6} {...txt(10.5, INK_2)}>
                avg {fmt(avgE)}
              </text>
              <text x={right} y={lineS - 5} textAnchor="end" {...txt(10.5, INK_2)}>
                avg {fmt(avgS)}
              </text>

              {[...ordered].reverse().map((r) => {
                const isSel = r.code === selected
                return (
                  <circle
                    key={r.code}
                    cx={x(r.EIDI)}
                    cy={y(r.SIDI)}
                    r={isSel ? 6.5 : R}
                    fill={ISLAND_COLOR[r.island]}
                    stroke={isSel ? INK : SURFACE}
                    strokeWidth={isSel ? 2.5 : 2}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onSelect(r.code)}
                    onPointerMove={(e) =>
                      show(
                        e,
                        <ChartTooltipBox
                          title={`${r.code} · ${r.name}`}
                          rows={[
                            { label: 'EIDI', value: fmt(r.EIDI) },
                            { label: 'SIDI', value: fmt(r.SIDI) },
                            { label: 'RIDI', value: fmt(r.RIDI) },
                          ]}
                        />,
                      )
                    }
                    onPointerLeave={hide}
                  />
                )
              })}
              {labels.map((l) => (
                <text
                  key={l.code}
                  x={l.x}
                  y={l.y}
                  textAnchor={l.anchor}
                  dominantBaseline="central"
                  pointerEvents="none"
                  {...txt(l.code === selected ? 12 : 11, l.code === selected ? INK : INK_2, l.code === selected ? 600 : 400)}
                >
                  {l.code}
                </text>
              ))}
            </svg>
            <TipLayer tip={tip} width={w} height={h} />
          </>
        )
      }}
    </PlotHost>
  )
}
