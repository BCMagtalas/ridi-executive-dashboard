import { median, metricLabel, metricValue, mean, type MetricChoice } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { MetricPicker } from '../components/MetricPicker'
import { ChartTooltipBox, Delta, MiniTable, Panel, Reading, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { BarList } from '../charts/BarList'
import { ISLAND_COLOR } from '../charts/theme'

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
  // Every region, whatever the comparison set; regions outside the set are drawn faintly
  const inSet = (r: { island: string }) => d.set === 'National' || r.island === d.set
  const ranked = [...d.all].map((r) => ({ r, v: metricValue(r, metric) })).sort((a, b) => b.v - a.v)
  const avg = mean(ranked.map((x) => x.v))
  const pos = ranked.findIndex((x) => x.r.code === d.selected.code)
  const self = ranked[pos]
  const leader = ranked[0]
  const med = median(ranked.map((x) => x.v))
  const aboveAvg = ranked.filter((x) => x.v >= avg).length
  const setRanked = ranked.filter((x) => inSet(x.r))
  const setPos = setRanked.findIndex((x) => x.r.code === d.selected.code)
  // The regions just above and below: the nearest competition
  const lo = Math.max(0, Math.min(pos - 2, ranked.length - 5))
  const near = ranked.slice(lo, lo + 5)

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_300px]">
      <Figure
        label="Figure 6"
        title={`Regions ranked by ${label}, ${d.year}`}
        subtitle={`All 18 regions, coloured by island group${d.set === 'National' ? '' : `, ${d.set} in full colour`}; the selected region is shaded; select a bar to change region`}
        controls={<MetricPicker value={metric} onChange={setMetric} />}
        notes="Bars start at zero. The dashed rule is the unweighted mean of all 18 regions."
        bodyClassName="h-[560px] lg:h-auto"
      >
        <BarList
          rows={ranked.map(({ r, v }) => ({
            key: r.code,
            code: r.code,
            label: r.name,
            value: v,
            color: ISLAND_COLOR[r.island],
            highlight: r.code === d.selected.code,
            muted: !inSet(r),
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
          legend={Object.entries(ISLAND_COLOR).map(([g, color]) => ({ label: g, color, kind: 'square' as const }))}
          axisTitle={`${label} score (0–1)`}
          average={avg}
          valueHeader="Score"
          fmtValue={fmt}
          onSelect={setRegion}
          maxBar={12}
        />
      </Figure>

      <Panel title="Key figures" description={`${d.selected.code} on ${label}`} className="lg:min-h-0 lg:overflow-y-auto">
        <div className="flex flex-col gap-4">
          <StatStrip cols={2}>
            <Stat label="Rank" value={`#${pos + 1} of ${ranked.length}`} note={
                d.set !== 'National'
                  ? `#${setPos + 1} of ${setRanked.length} in ${d.set}`
                  : pos === 0
                    ? `${self.r.code} leads`
                    : `${fmt(leader.v - self.v)} behind ${leader.r.code}`
              }
            />
            <Stat label="Against average" value={<Delta quiet value={self.v - avg} />} note={`Average ${fmt(avg)}`} />
            <Stat label="Median" value={fmt(med)} note={`${aboveAvg} of ${ranked.length} above average`} />
            <Stat label="Range" value={fmt(leader.v - ranked[ranked.length - 1].v)} note={`${leader.r.code} minus ${ranked[ranked.length - 1].r.code}`} />
          </StatStrip>
          <MiniTable
            caption="Nearest in the ranking"
            head={['Region', 'Rank', 'Score', `vs ${d.selected.code}`]}
            rows={near.map((x, i) => ({
              key: x.r.code,
              strong: x.r.code === d.selected.code,
              cells: [x.r.code, `#${lo + i + 1}`, fmt(x.v), x.r.code === d.selected.code ? '—' : signed(x.v - self.v)],
            }))}
          />
          <Reading>
            {d.selected.code} ranks #{pos + 1} of {ranked.length} on {label}
            {d.set !== 'National' && <> (#{setPos + 1} of {setRanked.length} in {d.set})</>} and is {self.v >= avg ? 'above' : 'below'} the national average by{' '}
            <span className="num">{fmt(Math.abs(self.v - avg))}</span>.{' '}
            {pos > 0 && (
              <>
                Closing <span className="num">{fmt(ranked[pos - 1].v - self.v)}</span> would pass {ranked[pos - 1].r.code}.
              </>
            )}
          </Reading>
        </div>
      </Panel>
    </div>
  )
}
