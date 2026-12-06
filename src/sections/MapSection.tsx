import { metricLabel, metricValue, mean, type MetricChoice } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { ChoroplethMap } from '../components/ChoroplethMap'
import { RAMP, classOf } from '../lib/ramp'
import { MetricPicker } from '../components/MetricPicker'
import { Figure, SOURCE } from '../components/Figure'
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
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1.2fr)_minmax(320px,1fr)]">
      <Figure
        label="Figure 3"
        title={`${label} by region, ${d.year}`}
        subtitle={
          d.set === 'National'
            ? 'Select a region to update every view; drag and zoom to inspect'
            : `Shading compares ${d.set} regions only`
        }
        controls={<MetricPicker value={metric} onChange={setMetric} />}
        notes="Five equal intervals between the lowest and highest value shown. Boundaries are drawn in plain longitude and latitude; the scale bar holds near 12°N."
        source={`${SOURCE} Boundaries: philippines-json-maps (MIT).`}
        bodyClassName="h-[520px] lg:h-auto"
      >
        <ChoroplethMap
          rows={d.rows}
          value={value}
          selected={sel.code}
          onSelect={setRegion}
          metricName={label}
          legendTitle={`${label}, ${d.year}`}
          outside={d.set !== 'National'}
        />
      </Figure>

      <div className="flex min-h-0 flex-col gap-3">
        <StatStrip cols={2} flush>
          <Stat label={`${sel.code} score`} value={fmt(selValue)} note={`#${rank} of ${ranked.length}`} size="lg" />
          <Stat label="Against average" value={signed(selValue - avg)} note={`Average ${fmt(avg)}`} size="lg" />
        </StatStrip>
        <Panel
          title="Regions in view"
          description={`Ranked by ${label}; range ${fmt(hi - lo)}`}
          className="flex min-h-0 flex-1 flex-col"
          bodyClassName="flex min-h-0 flex-1 flex-col pt-3"
        >
          <ol className="-mx-2 flex min-h-0 flex-1 flex-col">
            {ranked.map((r, i) => {
              const v = value(r)
              const isSel = r.code === sel.code
              return (
                <li key={r.code} className="flex min-h-[22px] flex-1 lg:max-h-9">
                  <button
                    type="button"
                    onClick={() => setRegion(r.code)}
                    className={cx(
                      'grid w-full grid-cols-[18px_48px_minmax(0,1fr)_40px] items-center gap-2 rounded-md px-2 text-left transition-colors duration-150',
                      isSel ? 'bg-accent-soft' : 'hover:bg-raised',
                    )}
                  >
                    <span className="num text-[11px] text-muted">{i + 1}</span>
                    <RegionTag code={r.code} selected={isSel} />
                    <span className="relative h-1.5 overflow-hidden rounded-full bg-raised">
                      <span
                        className="absolute inset-y-0 left-0 rounded-full"
                        style={{ width: `${v * 100}%`, background: RAMP[classOf(v, lo, hi)] }}
                      />
                    </span>
                    <span className={cx('num text-right text-[12px]', isSel ? 'font-[550] text-ink' : 'text-ink-2')}>{fmt(v)}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </Panel>
      </div>
    </div>
  )
}
