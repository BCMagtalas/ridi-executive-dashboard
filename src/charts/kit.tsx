import type { ReactNode } from 'react'
import { useSize, type Tip } from './hooks'

import { INK_2, LEGEND_GAP, SURFACE, textWidth, txt, type LegendEntry, type Swatch } from './theme'

export function SwatchMark({ kind, color, x = 0, y = 0 }: { kind: Swatch; color: string; x?: number; y?: number }) {
  switch (kind) {
    case 'line':
    case 'dashed':
    case 'dotted':
      return (
        <line
          x1={x}
          x2={x + 16}
          y1={y}
          y2={y}
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={kind === 'dashed' ? '5 3' : kind === 'dotted' ? '1 3' : undefined}
        />
      )
    case 'tick':
      return <line x1={x + 8} x2={x + 8} y1={y - 6} y2={y + 6} stroke={color} strokeWidth={1.5} />
    case 'dot':
      return <circle cx={x + 8} cy={y} r={4.5} fill={color} />
    case 'ring':
      return <circle cx={x + 8} cy={y} r={4} fill={SURFACE} stroke={color} strokeWidth={1.5} />
    case 'square':
      return <rect x={x + 3} y={y - 5} width={10} height={10} rx={2} fill={color} />
    case 'triangle':
      return <path d={`M${x + 8} ${y - 5} L${x + 13} ${y + 4} L${x + 3} ${y + 4} Z`} fill={color} />
    case 'diamond':
      return <path d={`M${x + 8} ${y - 5} L${x + 13} ${y} L${x + 8} ${y + 5} L${x + 3} ${y} Z`} fill={color} />
  }
}

/** One-row legend drawn inside the figure, so it exports with the plot */
export function Legend({ items, x = 0, y = 0 }: { items: LegendEntry[]; x?: number; y?: number }) {
  const starts = items.reduce<number[]>((acc, _item, i) => [...acc, i ? acc[i - 1] + 22 + textWidth(items[i - 1].label, 11.5) + LEGEND_GAP : x], [])
  return (
    <g>
      {items.map((it, i) => (
        <g key={it.label}>
          <SwatchMark kind={it.kind} color={it.color} x={starts[i]} y={y} />
          <text x={starts[i] + 22} y={y} dominantBaseline="central" {...txt(11.5, INK_2)}>
            {it.label}
          </text>
        </g>
      ))}
    </g>
  )
}

/** Tooltip that opens away from the nearest edges, so it never hides the mark under the cursor */
export function TipLayer({ tip, width, height }: { tip: Tip | null; width: number; height: number }) {
  if (!tip) return null
  const tx = tip.x > width / 2 ? 'calc(-100% - 14px)' : '14px'
  const ty = tip.y > height / 2 ? 'calc(-100% - 14px)' : '14px'
  return (
    <div data-export-ignore className="pointer-events-none absolute z-20" style={{ left: tip.x, top: tip.y, transform: `translate(${tx}, ${ty})` }}>
      {tip.content}
    </div>
  )
}

/** Container a plot draws into: measures itself and hosts the tooltip */
export function PlotHost({
  children,
  className,
}: {
  children: (size: { w: number; h: number }) => ReactNode
  className?: string
}) {
  const [ref, size] = useSize<HTMLDivElement>()
  return (
    <div ref={ref} data-plot-host className={className ?? 'absolute inset-0'}>
      {size.w > 0 && size.h > 0 && children(size)}
    </div>
  )
}
