import { metricLabel, metricValue, mean, type MetricChoice } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt } from '../lib/format'
import { MetricPicker } from '../components/MetricPicker'
import { ChartTooltipBox, Delta, Panel, Reading, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { BarList } from '../charts/BarList'
import { C } from '../charts/theme'

export function Ranking({
  d,
  metric,
  setMetric,
  setRegion,
}: {
  d: Dashboard
  metric: MetricChoice
  setMetric: (m: MetricChoice) => void
  setRegion: (c: string) => void
}) {
  const label = metricLabel(metric)
  const ranked = [...d.rows].map((r) => ({ r, v: metricValue(r, metric) })).sort((a, b) => b.v - a.v)
  const avg = mean(ranked.map((x) => x.v))
  const pos = ranked.findIndex((x) => x.r.code === d.selected.code)
  const self = ranked[pos]
  const leader = ranked[0]

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_280px]">
      <Figure
        label="Figure 6"
        title={`Regions ranked by ${label}, ${d.year}`}
        subtitle={`${d.set === 'National' ? 'All 18 regions' : `${d.set} regions`}; select a bar to change region`}
        controls={<MetricPicker value={metric} onChange={setMetric} />}
        notes="Bars start at zero. The dashed rule is the unweighted mean of the regions shown."
        bodyClassName="h-[560px] lg:h-auto"
      >
        <BarList
          rows={ranked.map(({ r, v }) => ({
            key: r.code,
            code: r.code,
            label: r.name,
            value: v,
            color: r.code === d.selected.code ? C.selected : C.other,
            highlight: r.code === d.selected.code,
            tip: (
              <ChartTooltipBox
                title={`${r.code} · ${r.name}`}
                rows={[
                  { label, value: fmt(v) },
                  { label: 'Against average', value: fmt(v - avg) },
                ]}
              />
            ),
          }))}
          axisTitle={`${label} score (0–1)`}
          average={avg}
          valueHeader="Score"
          fmtValue={fmt}
          onSelect={setRegion}
          maxBar={12}
        />
      </Figure>

      <Panel title="Key figures" description={`${d.selected.code} on ${label}`} className="lg:min-h-0 lg:overflow-y-auto">
        <div className="flex flex-col gap-5">
          <Stat size="lg" label="Rank" value={`#${pos + 1}`} note={`of ${ranked.length} regions`} />
          <StatStrip cols={2}>
            <Stat label="Behind leader" value={pos === 0 ? '—' : fmt(leader.v - self.v)} note={pos === 0 ? `${self.r.code} leads` : `Leader ${leader.r.code}`} />
            <Stat label="Against average" value={<Delta quiet value={self.v - avg} />} />
          </StatStrip>
          <Stat
            label="Spread of top ten"
            value={fmt(leader.v - ranked[Math.min(9, ranked.length - 1)].v)}
            note={`#1 minus #${Math.min(10, ranked.length)}`}
          />
          <Reading>
            {d.selected.code} ranks #{pos + 1} of {ranked.length} on {label} and is {self.v >= avg ? 'above' : 'below'} the comparison average by{' '}
            <span className="num">{fmt(Math.abs(self.v - avg))}</span>.
          </Reading>
        </div>
      </Panel>
    </div>
  )
}
