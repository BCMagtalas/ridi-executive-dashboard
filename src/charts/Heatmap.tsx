import { SECTORS, mean, scoreBand, type RegionYear, type SectorKey } from '../lib/data'
import { fmt } from '../lib/format'
import { ChartTooltipBox } from '../components/ui'
import { PlotHost, SwatchMark, TipLayer } from './kit'
import { useTip } from './hooks'
import { AXIS, C, GRID, INK, INK_2, MUTED, SECTOR_COLOR, SURFACE, fitText, textWidth, txt } from './theme'

export type SortKey = 'name' | 'RIDI' | SectorKey
export type Sort = { key: SortKey; dir: 'asc' | 'desc' }

/** Four ordered classes on a yellow-green-blue scale, light to dark; text white or near-black by luminance */
const BANDS = [
  { min: 0.75, label: '0.75–1.00', fill: '#253494', text: '#ffffff' },
  { min: 0.6, label: '0.60–0.74', fill: '#2c7fb8', text: '#ffffff' },
  { min: 0.45, label: '0.45–0.59', fill: '#86d0bd', text: '#0f2a33' },
  { min: -1, label: 'Under 0.45', fill: '#eaf6bd', text: '#3b3f46' },
]
const band = (v: number) => BANDS.find((b) => v >= b.min)!

export function Heatmap({
  rows,
  selected,
  sort,
  onSort,
  onSelect,
  rankOf,
  muted,
  averageLabel = 'Average',
}: {
  rows: RegionYear[]
  selected: string
  sort: Sort
  onSort: (k: SortKey) => void
  onSelect: (code: string) => void
  rankOf: (r: RegionYear) => number
  /** Rows drawn faintly: outside the comparison set */
  muted?: (r: RegionYear) => boolean
  averageLabel?: string
}) {
  const { tip, show, hide } = useTip()
  return (
    <PlotHost className="absolute inset-0 overflow-auto">
      {({ w: hostW, h }) => {
        const w = Math.max(hostW, 720)
        const legendY = 8
        const headY = 40
        const top = 52
        const rh = Math.max(16, (h - top) / (rows.length + 1))
        const rankW = 26
        const codeW = Math.max(...rows.map((r) => textWidth(r.code, 11.5, 600))) + 10
        const cellMin = 44
        const nameW = Math.max(110, Math.min(260, w - rankW - codeW - 64 - cellMin * SECTORS.length))
        const ridiX = rankW + codeW + nameW + 8
        const ridiW = 52
        const gx = ridiX + ridiW + 12
        const cw = (w - gx) / SECTORS.length
        const cellH = Math.max(12, Math.min(26, rh - 4))
        const cellW = Math.min(cw - 4, 56)
        const showText = cellH >= 14

        const header = (k: SortKey, label: string, cx: number, anchor: 'start' | 'middle' | 'end') => {
          const active = sort.key === k
          const arrow = active ? (sort.dir === 'desc' ? ' ↓' : ' ↑') : ''
          return (
            <text
              key={k}
              x={cx}
              y={headY}
              textAnchor={anchor}
              style={{ cursor: 'pointer', fontVariantNumeric: 'tabular-nums' }}
              fontFamily={txt().fontFamily}
              fontSize={11.5}
              fontWeight={active ? 600 : 500}
              fill={active ? INK : INK_2}
              onClick={() => onSort(k)}
              role="button"
              aria-label={`Sort by ${label}`}
            >
              {fitText(label, anchor === 'middle' ? cw - 4 : 200, 11.5, 500)}
              {arrow}
            </text>
          )
        }

        let lx = 0
        return (
          <>
            <svg data-plot width={w} height={top + rh * (rows.length + 1)} role="img" aria-label="Sector scores by region">
              <text x={0} y={legendY} dominantBaseline="central" {...txt(11.5, INK_2)}>
                Sector score
              </text>
              {BANDS.map((b) => {
                lx = lx || textWidth('Sector score', 11.5) + 14
                const at = lx
                lx += 22 + textWidth(b.label, 11.5) + 16
                return (
                  <g key={b.label}>
                    <SwatchMark kind="square" color={b.fill} x={at} y={legendY} />
                    {b.min < 0 && <rect x={at + 3} y={legendY - 5} width={10} height={10} rx={2} fill="none" stroke={AXIS} strokeWidth={0.75} />}
                    <text x={at + 22} y={legendY} dominantBaseline="central" {...txt(11.5, INK_2)}>
                      {b.label}
                    </text>
                  </g>
                )
              })}

              <text x={0} y={headY} {...txt(11.5, MUTED)}>
                #
              </text>
              {header('name', 'Region', rankW, 'start')}
              {header('RIDI', 'RIDI', ridiX + ridiW, 'end')}
              {SECTORS.map((s, i) => header(s.key, s.name, gx + cw * (i + 0.5), 'middle'))}
              {/* Each sector's colour, as in every other chart */}
              {SECTORS.map((s, i) => (
                <rect key={`sw-${s.key}`} x={gx + cw * i + 8} y={headY + 6} width={Math.max(8, cw - 16)} height={3} rx={1.5} fill={SECTOR_COLOR[s.key]} />
              ))}
              <line x1={0} x2={w} y1={top - 4} y2={top - 4} stroke={AXIS} />

              {rows.map((r, i) => {
                const y0 = top + rh * i
                const yc = y0 + rh / 2
                const isSel = r.code === selected
                const ink = isSel ? INK : INK_2
                return (
                  <g key={r.code} style={{ cursor: 'pointer' }} onClick={() => onSelect(r.code)} opacity={muted?.(r) ? 0.4 : 1}>
                    <rect x={0} y={y0} width={w} height={rh} fill={isSel ? C.highlight : SURFACE} />
                    {i > 0 && <line x1={0} x2={gx - 6} y1={y0} y2={y0} stroke={GRID} />}
                    <text x={0} y={yc} dominantBaseline="central" {...txt(11, MUTED)}>
                      {rankOf(r)}
                    </text>
                    <text x={rankW} y={yc} dominantBaseline="central" {...txt(11.5, ink, 600)}>
                      {r.code}
                    </text>
                    <text x={rankW + codeW} y={yc} dominantBaseline="central" {...txt(12, ink, isSel ? 500 : 400)}>
                      {fitText(r.name, nameW - 6, 12)}
                    </text>
                    <text x={ridiX + ridiW} y={yc} textAnchor="end" dominantBaseline="central" {...txt(12, ink, isSel ? 600 : 400)}>
                      {fmt(r.RIDI)}
                    </text>
                    {SECTORS.map((s, k) => {
                      const v = r[s.key]
                      const b = band(v)
                      const cx = gx + cw * (k + 0.5)
                      return (
                        <g
                          key={s.key}
                          onPointerMove={(e) =>
                            show(
                              e,
                              <ChartTooltipBox
                                title={`${r.code} · ${s.name}`}
                                rows={[
                                  { label: 'Score', value: fmt(v) },
                                  { label: 'Band', value: scoreBand(v) },
                                ]}
                              />,
                            )
                          }
                          onPointerLeave={hide}
                        >
                          <rect x={cx - cellW / 2} y={yc - cellH / 2} width={cellW} height={cellH} rx={3} fill={b.fill} />
                          {showText && (
                            <text x={cx} y={yc} textAnchor="middle" dominantBaseline="central" {...txt(11, b.text, 500)}>
                              {v.toFixed(2)}
                            </text>
                          )}
                        </g>
                      )
                    })}
                  </g>
                )
              })}

              {/* Column means of the regions shown */}
              {(() => {
                const y0 = top + rh * rows.length
                const yc = y0 + rh / 2
                return (
                  <g>
                    <line x1={0} x2={w} y1={y0} y2={y0} stroke={AXIS} />
                    <text x={rankW} y={yc} dominantBaseline="central" {...txt(12, INK, 550)}>
                      {averageLabel}
                    </text>
                    <text x={ridiX + ridiW} y={yc} textAnchor="end" dominantBaseline="central" {...txt(12, INK, 550)}>
                      {fmt(mean(rows.map((r) => r.RIDI)))}
                    </text>
                    {SECTORS.map((s, k) => (
                      <text key={s.key} x={gx + cw * (k + 0.5)} y={yc} textAnchor="middle" dominantBaseline="central" {...txt(11.5, INK, 550)}>
                        {mean(rows.map((r) => r[s.key])).toFixed(2)}
                      </text>
                    ))}
                  </g>
                )
              })()}
            </svg>
            <TipLayer tip={tip} width={w} height={h} />
          </>
        )
      }}
    </PlotHost>
  )
}
