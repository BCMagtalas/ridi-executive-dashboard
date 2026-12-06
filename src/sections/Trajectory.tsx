import { PANEL, metricLabel, metricValue, mean, seriesFor, type MetricChoice } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { MetricPicker } from '../components/MetricPicker'
import { Delta, Panel, Reading, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { LinePlot } from '../charts/LinePlot'
import { C } from '../charts/theme'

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


  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_280px]">
      <Figure
        label="Figure 4"
        title={`${label}, ${sel.name}, 2020–2025`}
        subtitle={`Against the ${group} and national averages${d.year < 2025 ? `; the dotted rule marks ${d.year}` : ''}`}
        controls={<MetricPicker value={metric} onChange={setMetric} />}
        notes={`Averages are unweighted means of regional scores. The ${group} average includes ${sel.code}.`}
        bodyClassName="h-[360px] lg:h-auto"
      >
        <LinePlot
          years={data.map((p) => p.year)}
          marker={d.year}
          yTitle={`${label} score (0–1)`}
          series={[
            { key: 'selected', label: sel.code, color: C.selected, kind: 'line', values: data.map((p) => p.selected), emphasis: true },
            { key: 'group', label: `${group} average`, color: C.avg, kind: 'dashed', values: data.map((p) => p.group) },
            { key: 'national', label: 'National average', color: '#9a9aa2', kind: 'dotted', values: data.map((p) => p.national) },
          ]}
        />
      </Figure>

      <Panel title="Key figures" description={`${sel.code}, ${label}`} className="lg:min-h-0 lg:overflow-y-auto">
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
      </Panel>
    </div>
  )
}
