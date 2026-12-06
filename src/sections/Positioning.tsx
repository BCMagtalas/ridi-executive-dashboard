import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts'
import { mean, type RegionYear } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { ChartTooltipBox, Panel, Reading, Stat, StatStrip } from '../components/ui'

const QUADRANTS = {
  both: 'Above on both',
  econ: 'Economic-led',
  social: 'Social-led',
  neither: 'Below on both',
}

export function Positioning({ d, setRegion }: { d: Dashboard; setRegion: (c: string) => void }) {
  const avgE = mean(d.rows.map((r) => r.EIDI))
  const avgS = mean(d.rows.map((r) => r.SIDI))
  const sel = d.selected
  const quadrant = sel.EIDI >= avgE ? (sel.SIDI >= avgS ? 'both' : 'econ') : sel.SIDI >= avgS ? 'social' : 'neither'
  const counts = d.rows.reduce(
    (acc, r) => {
      const q = r.EIDI >= avgE ? (r.SIDI >= avgS ? 'both' : 'econ') : r.SIDI >= avgS ? 'social' : 'neither'
      acc[q]++
      return acc
    },
    { both: 0, econ: 0, social: 0, neither: 0 } as Record<keyof typeof QUADRANTS, number>,
  )

  const all = d.rows.flatMap((r) => [r.EIDI, r.SIDI])
  const lo = Math.max(0, Math.floor((Math.min(...all) - 0.03) * 10) / 10)
  const hi = Math.min(1, Math.ceil((Math.max(...all) + 0.03) * 10) / 10)
  const others = d.rows.filter((r) => r.code !== sel.code)

  // Label greedily, selected first, skipping marks whose label would sit on another
  const labeled = new Set<string>()
  for (const r of [sel, ...others]) {
    const clash = [...labeled].some((c) => {
      const o = d.rows.find((x) => x.code === c)!
      return Math.abs(o.EIDI - r.EIDI) < (hi - lo) * 0.07 && Math.abs(o.SIDI - r.SIDI) < (hi - lo) * 0.03
    })
    if (!clash) labeled.add(r.code)
  }

  const Dot = (props: { cx?: number; cy?: number; payload?: RegionYear }) => {
    const { cx = 0, cy = 0, payload } = props
    if (!payload) return null
    const isSel = payload.code === sel.code
    return (
      <g style={{ cursor: 'pointer' }} onClick={() => setRegion(payload.code)}>
        <circle cx={cx} cy={cy} r={isSel ? 7 : 5} fill={isSel ? '#1c4f8f' : '#a3a3a3'} stroke="#fff" strokeWidth={isSel ? 2 : 1} />
        {labeled.has(payload.code) && <text
          x={cx + (isSel ? 11 : 8)}
          y={cy}
          dominantBaseline="central"
          fontSize={isSel ? 12 : 10.5}
          fontFamily="Geist Mono Variable"
          fontWeight={isSel ? 500 : 400}
          fill={isSel ? '#171717' : '#737373'}
        >
          {payload.code}
        </text>}
      </g>
    )
  }

  return (
    <Panel
      title={`Economic and social infrastructure, ${d.year}`}
      description="EIDI against SIDI for each region; dashed lines mark the comparison averages"
    >
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="relative h-[440px] min-w-0 md:h-[520px]">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 16, right: 32, bottom: 28, left: 4 }}>
              <CartesianGrid />
              <XAxis
                type="number"
                dataKey="EIDI"
                domain={[lo, hi]}
                tickCount={Math.round((hi - lo) * 10) + 1}
                tickFormatter={(v: number) => v.toFixed(1)}
                axisLine={false}
                tickLine={false}
                label={{ value: 'EIDI, economic', position: 'insideBottom', offset: -18, fontSize: 12, fill: '#525252' }}
              />
              <YAxis
                type="number"
                dataKey="SIDI"
                domain={[lo, hi]}
                tickCount={Math.round((hi - lo) * 10) + 1}
                tickFormatter={(v: number) => v.toFixed(1)}
                axisLine={false}
                tickLine={false}
                width={52}
                label={{ value: 'SIDI, social', angle: -90, position: 'insideLeft', offset: 12, fontSize: 12, fill: '#525252' }}
              />
              <ReferenceLine x={avgE} stroke="#525252" strokeOpacity={0.5} strokeDasharray="4 4" />
              <ReferenceLine y={avgS} stroke="#525252" strokeOpacity={0.5} strokeDasharray="4 4" />
              <Tooltip
                isAnimationActive={false}
                cursor={false}
                content={({ active, payload }) => {
                  const r = payload?.[0]?.payload as RegionYear | undefined
                  return active && r ? (
                    <ChartTooltipBox
                      title={`${r.code} · ${r.name}`}
                      rows={[
                        { label: 'EIDI', value: fmt(r.EIDI) },
                        { label: 'SIDI', value: fmt(r.SIDI) },
                        { label: 'RIDI', value: fmt(r.RIDI) },
                      ]}
                    />
                  ) : null
                }}
              />
              <Scatter data={others} shape={Dot} isAnimationActive={false} />
              <Scatter data={[sel]} shape={Dot} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>

        <div className="flex flex-col gap-5">
          <Stat size="lg" label={`${sel.code} position`} value={QUADRANTS[quadrant]} />
          <StatStrip cols={2}>
            <Stat label="EIDI" value={fmt(sel.EIDI)} note={`${signed(sel.EIDI - avgE)} vs ${fmt(avgE)}`} />
            <Stat label="SIDI" value={fmt(sel.SIDI)} note={`${signed(sel.SIDI - avgS)} vs ${fmt(avgS)}`} />
          </StatStrip>
          <Reading>
            {sel.code} is{' '}
            {quadrant === 'both'
              ? 'above both averages'
              : quadrant === 'econ'
                ? 'above the economic average but below the social one'
                : quadrant === 'social'
                  ? 'above the social average but below the economic one'
                  : 'below both averages'}{' '}
            within {d.setLabel}.
          </Reading>
          <div>
            <p className="mb-2 text-[13px] text-ink-2">Regions per quadrant</p>
            <dl className="divide-y divide-line text-[13px]">
              {(Object.keys(QUADRANTS) as (keyof typeof QUADRANTS)[]).map((q) => (
                <div key={q} className="flex justify-between py-1.5">
                  <dt className={q === quadrant ? 'text-ink' : 'text-ink-2'}>{QUADRANTS[q]}</dt>
                  <dd className="num font-mono text-ink">{counts[q]}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </Panel>
  )
}
