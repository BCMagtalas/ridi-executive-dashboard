import {
  DIMENSIONS,
  INDICATORS,
  SECTORS,
  dimensionScore,
  indicatorScore,
  type RegionYear,
  type SectorKey,
} from '../lib/data'
import { fmt } from '../lib/format'
import { PlotHost } from './kit'
import { AXIS, C, INK, INK_2, MUTED, SURFACE, fitText, textWidth, txt } from './theme'

interface Node {
  x: number
  y: number
  w: number
  h: number
}

const elbow = (a: Node, b: Node) => {
  const x0 = a.x + a.w
  const x1 = b.x
  const mid = x0 + (x1 - x0) / 2
  return `M${x0} ${a.y}H${mid}V${b.y}H${x1}`
}

function Box({
  n,
  title,
  value,
  stripe,
  active,
  onClick,
  strong,
}: {
  n: Node
  title: string
  value: number
  stripe?: string
  active?: boolean
  onClick?: () => void
  strong?: boolean
}) {
  const valText = fmt(value)
  const vw = textWidth(valText, 11.5, 500)
  const pad = stripe ? 12 : 9
  const size = n.h < 24 ? 11 : 12
  return (
    <g style={{ cursor: onClick ? 'pointer' : undefined }} onClick={onClick} role={onClick ? 'button' : undefined} aria-label={onClick ? `Show ${title}` : undefined}>
      <rect
        x={n.x}
        y={n.y - n.h / 2}
        width={n.w}
        height={n.h}
        rx={5}
        fill={active ? '#eef3f9' : SURFACE}
        stroke={active ? C.selected : '#d4d4da'}
        strokeWidth={active ? 1.5 : 1}
      />
      {stripe && <rect x={n.x + 1} y={n.y - n.h / 2 + 4} width={3} height={n.h - 8} rx={1.5} fill={stripe} />}
      <text x={n.x + pad} y={n.y} dominantBaseline="central" {...txt(size, INK, strong || active ? 600 : 400)}>
        {fitText(title, n.w - pad - vw - 14, size, strong ? 600 : 400)}
      </text>
      <text x={n.x + n.w - 8} y={n.y} textAnchor="end" dominantBaseline="central" {...txt(11.5, INK_2, 500)}>
        {valText}
      </text>
    </g>
  )
}

/** How RIDI is built, scored for one region; the chosen sector is opened out to its indicators */
export function FrameworkTree({
  row,
  sector,
  onSector,
}: {
  row: RegionYear
  sector: SectorKey
  onSector: (k: SectorKey) => void
}) {
  return (
    <PlotHost className="absolute inset-0 overflow-x-auto overflow-y-hidden">
      {({ w: hostW, h }) => {
        const w = Math.max(hostW, 860)
        const top = 34
        const bottom = h - 6
        const H = bottom - top
        const widths = [104, 150, 150, 150, Math.max(200, Math.min(300, w * 0.26))]
        const gap = Math.max(22, (w - widths.reduce((a, b) => a + b, 0)) / 4)
        const xs = widths.map((_, i) => widths.slice(0, i).reduce((a, b) => a + b, 0) + gap * i)

        const ind = DIMENSIONS.flatMap((dim) => [0, 1].map((i) => ({ dim, i: i as 0 | 1, name: INDICATORS[sector][dim][i] })))
        const s4 = H / ind.length
        const h4 = Math.max(18, Math.min(30, s4 - 6))
        const indNodes = ind.map((_, k) => ({ x: xs[4], y: top + s4 * (k + 0.5), w: widths[4], h: h4 }))
        const dimNodes = DIMENSIONS.map((_, k) => ({
          x: xs[3],
          y: (indNodes[k * 2].y + indNodes[k * 2 + 1].y) / 2,
          w: widths[3],
          h: Math.max(20, Math.min(32, s4 * 2 - 14)),
        }))
        const s2 = H / SECTORS.length
        const secNodes = SECTORS.map((_, k) => ({ x: xs[2], y: top + s2 * (k + 0.5), w: widths[2], h: Math.max(20, Math.min(32, s2 - 10)) }))
        const pillars = [
          { key: 'EIDI' as const, title: 'EIDI · Economic', members: SECTORS.map((s, k) => ({ s, k })).filter(({ s }) => s.pillar === 'Economic') },
          { key: 'SIDI' as const, title: 'SIDI · Social', members: SECTORS.map((s, k) => ({ s, k })).filter(({ s }) => s.pillar === 'Social') },
        ]
        const pilNodes = pillars.map((p) => ({
          x: xs[1],
          y: p.members.reduce((a, m) => a + secNodes[m.k].y, 0) / p.members.length,
          w: widths[1],
          h: 32,
        }))
        const root = { x: xs[0], y: (pilNodes[0].y + pilNodes[1].y) / 2, w: widths[0], h: 36 }
        const selIdx = SECTORS.findIndex((s) => s.key === sector)
        const selPillar = SECTORS[selIdx].pillar === 'Economic' ? 0 : 1
        const heads = ['Index', 'Sub-index', 'Sector', 'Dimension', 'Indicator']

        return (
          <svg data-plot width={w} height={h} role="img" aria-label="Structure of the Regional Infrastructure Development Index">
            {heads.map((t, i) => (
              <text key={t} x={xs[i]} y={12} {...txt(11, MUTED, 500)}>
                {t}
                {i === 3 && <tspan {...txt(11, MUTED)}> (5 per sector)</tspan>}
                {i === 4 && <tspan {...txt(11, MUTED)}> (2 per dimension)</tspan>}
              </text>
            ))}

            {/* connectors, the opened path drawn last and darker */}
            <g fill="none" strokeWidth={1}>
              {pilNodes.map((p, i) => (
                <path key={`r${i}`} d={elbow(root, p)} stroke={i === selPillar ? INK_2 : AXIS} />
              ))}
              {pillars.flatMap((p, pi) =>
                p.members.map((m) => <path key={`p${m.k}`} d={elbow(pilNodes[pi], secNodes[m.k])} stroke={m.k === selIdx ? INK_2 : AXIS} />),
              )}
              {dimNodes.map((d, k) => (
                <path key={`d${k}`} d={elbow(secNodes[selIdx], d)} stroke={INK_2} strokeOpacity={0.55} />
              ))}
              {indNodes.map((n, k) => (
                <path key={`i${k}`} d={elbow(dimNodes[Math.floor(k / 2)], n)} stroke={AXIS} />
              ))}
            </g>

            <Box n={root} title="RIDI" value={row.RIDI} strong />
            {pillars.map((p, i) => (
              <Box key={p.key} n={pilNodes[i]} title={p.title} value={row[p.key]} stripe={i ? C.social : C.econ} strong />
            ))}
            {SECTORS.map((s, k) => (
              <Box
                key={s.key}
                n={secNodes[k]}
                title={s.name}
                value={row[s.key]}
                stripe={s.pillar === 'Economic' ? C.econ : C.social}
                active={s.key === sector}
                onClick={() => onSector(s.key)}
              />
            ))}
            {DIMENSIONS.map((dim, k) => (
              <Box key={dim} n={dimNodes[k]} title={dim} value={dimensionScore(row, sector, dim)} />
            ))}
            {ind.map((it, k) => (
              <Box key={it.name} n={indNodes[k]} title={it.name} value={indicatorScore(row, sector, it.dim, it.i)} />
            ))}
            <text x={xs[0]} y={root.y + root.h / 2 + 16} {...txt(11, MUTED)}>
              {row.code}, {row.year}
            </text>
          </svg>
        )
      }}
    </PlotHost>
  )
}
