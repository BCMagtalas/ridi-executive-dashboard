import { PANEL, metricLabel, metricValue, mean, rankOf, seriesFor, type MetricChoice } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { MetricPicker } from '../components/MetricPicker'
import { Delta, MiniTable, Panel, Reading, Stat, StatStrip } from '../components/ui'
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

  // Rank within the comparison set in each year, and how the gap to the national average moved
  const inSet = (year: number) => PANEL.filter((r) => r.year === year && (d.set === 'National' || r.island === d.set))
  const ranks = upTo.map((p) => rankOf(inSet(p.year), sel.code, (r) => metricValue(r, metric)))
  const setSize = inSet(d.year).length
  const gapThen = first.selected - first.national
  const gapMove = Math.abs(vsNational) - Math.abs(gapThen)
  const gapTrend = upTo.length < 2 ? '' : Math.abs(gapMove) < 0.005 ? 'held steady' : (vsNational >= 0) === (gapThen >= 0) ? (gapMove > 0 ? 'widened' : 'narrowed') : 'changed sides'

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_300px]">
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
            { key: 'national', label: 'National average', color: '#a39882', kind: 'dotted', values: data.map((p) => p.national) },
          ]}
        />
      </Figure>

      <Panel title="Key figures" description={`${sel.code}, ${label}, against ${d.setLabel}`} className="lg:min-h-0 lg:overflow-y-auto">
        <div className="flex flex-col gap-4">
          <StatStrip cols={2}>
            <Stat label={`${d.year} score`} value={fmt(now.selected)} note={trend} />
            <Stat label="Rank" value={`#${ranks[ranks.length - 1]} of ${setSize}`} note={upTo.length > 1 ? `#${ranks[0]} in ${first.year}` : 'Base year'} />
            <Stat label={prev ? `Since ${prev.year}` : 'Change'} value={prev ? <Delta value={yoy} /> : '—'} />
            <Stat label={`Since ${first.year}`} value={upTo.length > 1 ? <Delta value={total} /> : '—'} note={upTo.length > 2 ? `${signed(total / (upTo.length - 1))} a year` : undefined} />
          </StatStrip>
          <MiniTable
            caption="Year by year"
            head={['Year', 'Score', 'Change', 'Rank']}
            rows={upTo.map((p, i) => ({
              key: String(p.year),
              strong: p.year === d.year,
              cells: [p.year, fmt(p.selected), i ? signed(p.selected - upTo[i - 1].selected) : '—', `#${ranks[i]}`],
            }))}
          />
          <Reading>
            {sel.code} is {vsNational >= 0 ? 'above' : 'below'} the national average by <b className="num">{fmt(Math.abs(vsNational))}</b>
            {gapTrend && (
              <>
                ; the gap has {gapTrend} since {first.year}, when it was <span className="num">{signed(gapThen)}</span>
              </>
            )}
            .
          </Reading>
        </div>
      </Panel>
    </div>
  )
}
