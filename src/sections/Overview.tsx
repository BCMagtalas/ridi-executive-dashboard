import { ArrowRight } from 'lucide-react'
import type { Dashboard, View } from '../lib/state'
import { fmt, lc, signed } from '../lib/format'
import { Button, Delta, Meter, Panel, Reading, RegionTag, Stat, StatStrip } from '../components/ui'
import { PositionStrip } from '../components/PositionStrip'

export function Overview({ d, go, setRegion }: { d: Dashboard; go: (v: View) => void; setRegion: (c: string) => void }) {
  const s = d.selected
  const byDelta = [...d.sectors].sort((a, b) => a.delta - b.delta)
  const watch = byDelta[0]
  const allAbove = watch.delta >= 0
  const gapToAvg = s.RIDI - d.average
  const prevYear = d.prev?.year

  return (
    <div className="space-y-4">
      <StatStrip cols={4}>
        <Stat
          size="lg"
          label={`Average RIDI, ${d.setLabel}`}
          value={fmt(d.average)}
          note={`${d.year} · ${d.rows.length} regions`}
        />
        <Stat
          size="lg"
          label="Leading region"
          value={<span className="flex items-center gap-2">{fmt(d.top.RIDI)} <RegionTag code={d.top.code} /></span>}
          note={d.top.name}
        />
        <Stat
          size="lg"
          label="Development gap"
          value={fmt(d.top.RIDI - d.bottom.RIDI)}
          note={`${d.top.code} minus ${d.bottom.code}`}
        />
        <Stat
          size="lg"
          label={`${s.code} change in RIDI`}
          value={prevYear ? <Delta value={d.yoy} /> : '—'}
          note={prevYear ? `${prevYear} to ${d.year}` : 'No earlier year in the panel'}
        />
      </StatStrip>

      <Panel
        title={`Where ${s.name} sits`}
        description={`RIDI for ${d.setLabel} in ${d.year}. Select a mark to change region.`}
      >
        <PositionStrip d={d} setRegion={setRegion} />
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Panel title="Reading">
          <Reading>
            {s.code} ranks #{d.setRank} of {d.rows.length} {d.set === 'National' ? 'regions' : `${d.set} regions`} with a RIDI of{' '}
            <span className="num">{fmt(s.RIDI)}</span>
            {d.set !== 'National' && <> (#{s.nationalRank} nationally)</>}. Its strongest sector is {lc(d.sectors[0].name)}.{' '}
            {allAbove
              ? `Every sector is above the comparison average; ${lc(watch.name)} has the smallest margin and is the one to watch.`
              : `${watch.name} is the main constraint, ${signed(watch.delta)} against the comparison average.`}
          </Reading>
          <div className="mt-6">
            <StatStrip cols={3}>
              <Stat
                label="Position"
                value={gapToAvg >= 0 ? 'Above average' : 'Below average'}
                note={`${signed(gapToAvg)} vs comparison average`}
              />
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
          <div className="mt-6 flex flex-wrap gap-2">
            <Button onClick={() => go('radar')}>
              Sector diagnostic <ArrowRight size={16} strokeWidth={1.5} />
            </Button>
            <Button variant="ghost" onClick={() => go('trajectory')}>
              Trajectory <ArrowRight size={16} strokeWidth={1.5} />
            </Button>
          </div>
        </Panel>

        <Panel
          title="Sector profile"
          description="Score and margin against the comparison average"
        >
          <ul className="divide-y divide-line">
            {d.sectors.map((sec) => (
              <li key={sec.key} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-ink">{sec.name}</span>
                    {sec.key === watch.key && (
                      <span className="text-[12px] text-neg">{allAbove ? 'watch' : 'constraint'}</span>
                    )}
                  </div>
                  <Meter value={sec.score} tone={sec.pillar === 'Economic' ? 'accent' : 'social'} className="mt-1.5" />
                </div>
                <span className="num w-12 text-right font-mono text-[13px] text-ink">{fmt(sec.score)}</span>
                <Delta value={sec.delta} className="w-14 text-right font-mono text-[13px]" />
              </li>
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[12px] leading-4 text-muted">Blue: economic sectors. Ochre: social sectors.</p>
            <Button variant="ghost" onClick={() => go('sectors')} className="-mr-2">
              Sector matrix <ArrowRight size={16} strokeWidth={1.5} />
            </Button>
          </div>
        </Panel>
      </div>
    </div>
  )
}
