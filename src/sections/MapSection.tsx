import { metricLabel, metricValue, mean, type MetricChoice } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { ChoroplethMap } from '../components/ChoroplethMap'
import { RAMP, classOf } from '../lib/ramp'
import { MetricPicker } from '../components/MetricPicker'
import { Panel, RegionTag, Stat, StatStrip } from '../components/ui'
import { cx } from '../lib/cx'

export function MapSection({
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
  const value = (r: (typeof d.rows)[number]) => metricValue(r, metric)
  const label = metricLabel(metric)
  const ranked = [...d.rows].sort((a, b) => value(b) - value(a))
  const values = ranked.map(value)
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const avg = mean(values)
  const sel = d.selected
  const selValue = value(sel)
  const rank = ranked.indexOf(sel) + 1

  return (
    <Panel
      title={`${label} by region, ${d.year}`}
      description={
        d.set === 'National'
          ? 'Select a region on the map or in the list to update every view'
          : `Shading compares ${d.set} regions only; the rest of the country is shown in grey`
      }
      actions={<MetricPicker value={metric} onChange={setMetric} />}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(300px,1fr)]">
        <div className="relative">
          <ChoroplethMap rows={d.rows} value={value} selected={sel.code} onSelect={setRegion} metricName={label} />
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3 text-[11.5px] text-muted">
            <div className="flex items-center gap-2">
              <span className="num font-mono text-muted">{fmt(lo)}</span>
              <div className="flex overflow-hidden rounded-full">
                {RAMP.map((c) => (
                  <span key={c} className="h-1.5 w-7" style={{ background: c }} />
                ))}
              </div>
              <span className="num font-mono text-muted">{fmt(hi)}</span>
            </div>
            <span>Five equal classes, lowest to highest</span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <StatStrip cols={2}>
            <Stat label={`${sel.code} score`} value={fmt(selValue)} note={`#${rank} of ${ranked.length}`} size="lg" />
            <Stat label="Against average" value={signed(selValue - avg)} note={`Average ${fmt(avg)}`} size="lg" />
            <Stat label="Leader" value={<RegionTag code={ranked[0].code} />} note={fmt(values[0])} />
            <Stat label="Range" value={fmt(hi - lo)} note="Highest minus lowest" />
          </StatStrip>

          <div>
            <p className="mb-1.5 text-[12px] text-muted">All regions in view</p>
            <ol className="-mx-2">
              {ranked.map((r, i) => {
                const v = value(r)
                const isSel = r.code === sel.code
                return (
                  <li key={r.code}>
                    <button
                      type="button"
                      onClick={() => setRegion(r.code)}
                      className={cx(
                        'grid h-7 w-full grid-cols-[18px_48px_1fr_40px] items-center gap-2 rounded-md px-2 text-left transition-colors duration-150',
                        isSel ? 'bg-accent-soft' : 'hover:bg-raised',
                      )}
                    >
                      <span className="num font-mono text-[11px] text-muted">{i + 1}</span>
                      <RegionTag code={r.code} selected={isSel} />
                      <span className="relative h-1.5 overflow-hidden rounded-full bg-raised">
                        <span
                          className="absolute inset-y-0 left-0 rounded-full"
                          style={{ width: `${(v / (hi || 1)) * 100}%`, background: RAMP[classOf(v, lo, hi)] }}
                        />
                      </span>
                      <span className={cx('num text-right font-mono text-[11.5px]', isSel ? 'text-ink' : 'text-ink-2')}>
                        {fmt(v)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        </div>
      </div>
    </Panel>
  )
}
