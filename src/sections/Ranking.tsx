import { metricLabel, metricValue, mean, type MetricChoice } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt } from '../lib/format'
import { MetricPicker } from '../components/MetricPicker'
import { Delta, Panel, Reading, RegionTag, Stat, StatStrip } from '../components/ui'
import { cx } from '../lib/cx'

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
  const scaleMax = Math.min(1, Math.ceil(leader.v * 10) / 10)
  const w = (v: number) => `${(v / scaleMax) * 100}%`

  return (
    <Panel
      title={`Regions ranked by ${label}, ${d.year}`}
      description={d.set === 'National' ? 'All 18 regions' : `${d.set} regions only`}
      actions={<MetricPicker value={metric} onChange={setMetric} />}
    >
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <div className="grid grid-cols-[24px_56px_minmax(0,1fr)_52px] gap-x-3 border-b border-line pb-2 text-[12px] text-ink-2 sm:grid-cols-[24px_56px_200px_minmax(0,1fr)_52px]">
            <span>#</span>
            <span>Code</span>
            <span className="hidden sm:block">Region</span>
            <span className="relative">
              <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: w(avg) }}>
                Average <span className="num font-mono">{fmt(avg)}</span>
              </span>
            </span>
            <span className="text-right">Score</span>
          </div>
          <ol>
            {ranked.map(({ r, v }, i) => {
              const isSel = r.code === d.selected.code
              return (
                <li key={r.code}>
                  <button
                    type="button"
                    onClick={() => setRegion(r.code)}
                    className={cx(
                      'group grid h-8 w-full grid-cols-[24px_56px_minmax(0,1fr)_52px] items-center gap-x-3 rounded-md text-left transition-colors duration-150 sm:grid-cols-[24px_56px_200px_minmax(0,1fr)_52px]',
                      isSel ? 'bg-accent-soft' : 'hover:bg-raised/70',
                    )}
                  >
                    <span className="num pl-1 font-mono text-[12px] text-muted">{i + 1}</span>
                    <RegionTag code={r.code} selected={isSel} />
                    <span className={cx('hidden truncate text-[13px] sm:block', isSel ? 'text-ink' : 'text-ink-2')}>{r.name}</span>
                    <span className="relative h-2">
                      <span className={cx('absolute inset-y-0 left-0 rounded-full', isSel ? 'bg-accent' : 'bg-ink/[0.13] group-hover:bg-ink/25')} style={{ width: w(v) }} />
                      <span className="absolute -inset-y-2 border-l border-dashed border-ink/35" style={{ left: w(avg) }} />
                    </span>
                    <span className={cx('num pr-1 text-right font-mono text-[13px]', isSel ? 'text-ink' : 'text-ink-2')}>{fmt(v)}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>

        <div className="flex flex-col gap-5">
          <Stat size="lg" label={`${d.selected.code} rank`} value={`#${pos + 1}`} note={`of ${ranked.length} regions`} />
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
      </div>
    </Panel>
  )
}
