import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PANEL, metricLabel, metricValue, mean, seriesFor, type MetricChoice } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { MetricPicker } from '../components/MetricPicker'
import { ChartTooltipBox, Delta, LegendItem, Panel, Reading, Stat, StatStrip } from '../components/ui'

const C_SELECTED = '#1c4f8f'
const C_GROUP = '#525252'
const C_NATIONAL = '#a3a3a3'

export function Trajectory({ d, metric, setMetric }: { d: Dashboard; metric: MetricChoice; setMetric: (m: MetricChoice) => void }) {
  const sel = d.selected
  const group = sel.island
  const label = metricLabel(metric)
  const avgFor = (year: number, island?: string) =>
    mean(PANEL.filter((r) => r.year === year && (!island || r.island === island)).map((r) => metricValue(r, metric)))

  const data = seriesFor(sel.code).map((r) => ({
    year: r.year,
    selected: metricValue(r, metric),
    group: avgFor(r.year, group),
    national: avgFor(r.year),
  }))
  const upTo = data.filter((p) => p.year <= d.year)
  const now = upTo[upTo.length - 1]
  const prev = upTo[upTo.length - 2]
  const first = upTo[0]
  const yoy = prev ? now.selected - prev.selected : 0
  const total = now.selected - first.selected
  const vsNational = now.selected - now.national
  const steps = upTo.slice(1).map((p, i) => p.selected - upTo[i].selected)
  const trend = !steps.length
    ? 'Base year'
    : steps.every((s) => s >= 0)
      ? 'Rising every year'
      : total >= 0
        ? 'Rising, with dips'
        : 'Lower than in 2020'

  const all = data.flatMap((p) => [p.selected, p.group, p.national])
  const lo = Math.max(0, Math.floor((Math.min(...all) - 0.02) * 20) / 20)
  const hi = Math.min(1, Math.ceil((Math.max(...all) + 0.02) * 20) / 20)

  return (
    <Panel
      title={`${label} for ${sel.name}, 2020–2025`}
      description={`Against the ${group} and national averages`}
      actions={<MetricPicker value={metric} onChange={setMetric} />}
    >
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap gap-x-5 gap-y-2">
            <LegendItem color={C_SELECTED} label={sel.code} />
            <LegendItem color={C_GROUP} label={`${group} average`} dashed />
            <LegendItem color={C_NATIONAL} label="National average" dashed />
          </div>
          <div className="h-[320px] md:h-[360px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: -8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="year" axisLine={false} tickLine={false} tickMargin={10} />
                <YAxis domain={[lo, hi]} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toFixed(2)} width={48} />
                <ReferenceLine x={d.year} stroke="#171717" strokeOpacity={0.15} />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ stroke: '#171717', strokeOpacity: 0.1 }}
                  content={({ active, payload, label: year }) =>
                    active && payload?.length ? (
                      <ChartTooltipBox
                        title={year}
                        rows={[
                          { label: sel.code, value: fmt(payload[0].payload.selected), color: C_SELECTED },
                          { label: `${group} average`, value: fmt(payload[0].payload.group), color: C_GROUP, dashed: true },
                          { label: 'National average', value: fmt(payload[0].payload.national), color: C_NATIONAL, dashed: true },
                        ]}
                      />
                    ) : null
                  }
                />
                <Line dataKey="national" stroke={C_NATIONAL} strokeWidth={1.5} strokeDasharray="2 4" dot={false} isAnimationActive={false} />
                <Line dataKey="group" stroke={C_GROUP} strokeWidth={1.5} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
                <Line
                  dataKey="selected"
                  stroke={C_SELECTED}
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: C_SELECTED, strokeWidth: 0 }}
                  activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <Stat size="lg" label={`${d.year} score`} value={fmt(now.selected)} note={label} />
          <StatStrip cols={2}>
            <Stat label={prev ? `Since ${prev.year}` : 'Change'} value={prev ? <Delta value={yoy} /> : '—'} />
            <Stat label={`Since ${first.year}`} value={upTo.length > 1 ? <Delta value={total} /> : '—'} />
          </StatStrip>
          <Stat label="Trend" value={trend} note="Year-to-year movement up to the selected year" />
          <Reading>
            {sel.code} {label} {prev ? <>moved {signed(yoy)} from {prev.year} to {d.year}</> : <>stood at {fmt(now.selected)} in {d.year}</>}{' '}
            and is {vsNational >= 0 ? 'above' : 'below'} the national average by <span className="num">{fmt(Math.abs(vsNational))}</span>.
          </Reading>
        </div>
      </div>
    </Panel>
  )
}
