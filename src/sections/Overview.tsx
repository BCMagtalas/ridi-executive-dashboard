import { ArrowRight } from 'lucide-react'
import type { Dashboard, View } from '../lib/state'
import { fmt, lc, signed } from '../lib/format'
import { Button, ChartTooltipBox, Delta, Panel, Reading, RegionTag, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { StripPlot } from '../charts/StripPlot'
import { BarList } from '../charts/BarList'
import { C } from '../charts/theme'

export function Overview({ d, go, setRegion }: { d: Dashboard; go: (v: View) => void; setRegion: (c: string) => void }) {
  const s = d.selected
  const byDelta = [...d.sectors].sort((a, b) => a.delta - b.delta)
  const watch = byDelta[0]
  const allAbove = watch.delta >= 0
  const gapToAvg = s.RIDI - d.average
  const prevYear = d.prev?.year

  return (
    <div className="grid gap-3 lg:h-full lg:grid-rows-[min-content_min-content_minmax(340px,1fr)]">
      <StatStrip cols={4} flush>
        <Stat size="lg" label={`Average RIDI, ${d.setLabel}`} value={fmt(d.average)} note={`${d.rows.length} regions in ${d.year}`} />
        <Stat
          size="lg"
          label="Leading region"
          value={
            <span className="flex items-center gap-2">
              {fmt(d.top.RIDI)} <RegionTag code={d.top.code} />
            </span>
          }
          note={d.top.name}
        />
        <Stat size="lg" label="Development gap" value={fmt(d.top.RIDI - d.bottom.RIDI)} note={`${d.top.code} minus ${d.bottom.code}`} />
        <Stat
          size="lg"
          label={`${s.code} change in RIDI`}
          value={prevYear ? <Delta value={d.yoy} /> : '—'}
          note={prevYear ? `${prevYear} to ${d.year}` : 'No earlier year in the panel'}
        />
      </StatStrip>

      <Figure
        label="Figure 1"
        title={`RIDI of every region, ${d.year}`}
        subtitle={`${s.name} highlighted against ${d.setLabel}; select a mark to change region`}
        bodyClassName="h-[124px]"
        fixed
      >
        <StripPlot rows={d.rows} selected={s.code} average={d.average} avgLabel={`Average ${fmt(d.average)}`} onSelect={setRegion} />
      </Figure>

      <div className="grid gap-3 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Panel title="Reading" description={`${s.code} against ${d.setLabel}`} className="lg:min-h-0 lg:overflow-y-auto">
          <Reading>
            {s.code} ranks <b>#{d.setRank}</b> of {d.rows.length} {d.set === 'National' ? 'regions' : `${d.set} regions`} with a RIDI of{' '}
            <b className="num">{fmt(s.RIDI)}</b>
            {d.set !== 'National' && <> (#{s.nationalRank} nationally)</>}. Its strongest sector is <b>{lc(d.sectors[0].name)}</b>.{' '}
            {allAbove ? (
              <>
                Every sector is above the comparison average; <b>{lc(watch.name)}</b> has the smallest margin and is the one to watch.
              </>
            ) : (
              <>
                <b>{watch.name}</b> is the main constraint, <b className="num">{signed(watch.delta)}</b> against the comparison average.
              </>
            )}
          </Reading>
          <div className="mt-5">
            <StatStrip cols={3}>
              <Stat label="Position" value={gapToAvg >= 0 ? 'Above average' : 'Below average'} note={`${signed(gapToAvg)} vs average`} />
              <Stat
                label="Momentum"
                value={!prevYear ? 'Base year' : d.yoy >= 0 ? 'Improving' : 'Declining'}
                note={prevYear ? `${signed(d.yoy)} vs ${prevYear}` : 'First year of the panel'}
              />
              <Stat
                label={allAbove ? 'Sector to watch' : 'Main constraint'}
                value={watch.name}
                note={allAbove ? 'Smallest margin above average' : 'Largest gap below average'}
              />
            </StatStrip>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={() => go('radar')}>
              Sector diagnostic <ArrowRight size={14} strokeWidth={1.75} />
            </Button>
            <Button variant="ghost" onClick={() => go('trajectory')}>
              Trajectory <ArrowRight size={14} strokeWidth={1.75} />
            </Button>
          </div>
        </Panel>

        <Figure
          label="Figure 2"
          title={`Sector scores, ${s.name}, ${d.year}`}
          subtitle="Strongest sector first; the tick marks the comparison average"
          controls={
            <Button variant="ghost" onClick={() => go('sectors')} className="h-8 px-2 text-[12.5px]">
              All regions <ArrowRight size={14} strokeWidth={1.75} />
            </Button>
          }
          bodyClassName="h-[300px] lg:h-auto"
        >
          <BarList
            rows={d.sectors.map((sec) => ({
              key: sec.key,
              label: sec.name,
              value: sec.score,
              ref: d.sectorAvgs[sec.key],
              color: sec.pillar === 'Economic' ? C.econ : C.social,
              tip: (
                <ChartTooltipBox
                  title={`${sec.name} · ${sec.pillar}`}
                  rows={[
                    { label: s.code, value: fmt(sec.score) },
                    { label: 'Average', value: fmt(d.sectorAvgs[sec.key]) },
                  ]}
                />
              ),
            }))}
            legend={[
              { label: 'Economic sector', color: C.econ, kind: 'square' },
              { label: 'Social sector', color: C.social, kind: 'square' },
              { label: 'Comparison average', color: '#121214', kind: 'tick' },
            ]}
            axisTitle="Sector score (0–1)"
            valueHeader={s.code}
            deltaHeader="Gap vs avg"
            delta={(r) => r.value - (r.ref ?? 0)}
            fmtValue={fmt}
          />
        </Figure>
      </div>
    </div>
  )
}
