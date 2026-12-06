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

      <Panel title={`Where ${s.name} sits`} description={`RIDI of every region in ${d.year}. Select a mark to switch region.`}>
        <PositionStrip d={d} setRegion={setRegion} />
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="Reading" description={`${s.code} against ${d.setLabel}`}>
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

        <Panel
          title="Sector profile"
          description="Score, and margin against the comparison average"
          actions={
            <Button variant="ghost" onClick={() => go('sectors')} className="-mr-2 h-7 px-2 text-[12.5px]">
              Matrix <ArrowRight size={14} strokeWidth={1.75} />
            </Button>
          }
        >
          <ul className="-my-1.5">
            {d.sectors.map((sec) => (
              <li key={sec.key} className="grid h-9 grid-cols-[minmax(96px,0.9fr)_minmax(0,1.2fr)_44px_52px] items-center gap-x-3">
                <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink">
                  <span className="truncate">{sec.name}</span>
                  {sec.key === watch.key && (
                    <span className="shrink-0 rounded-[4px] bg-neg/10 px-1.5 text-[10.5px] leading-[17px] text-neg">{allAbove ? 'Watch' : 'Gap'}</span>
                  )}
                </span>
                <Meter value={sec.score} tone={sec.pillar === 'Economic' ? 'accent' : 'social'} />
                <span className="num text-right font-mono text-[12px] text-ink">{fmt(sec.score)}</span>
                <Delta quiet value={sec.delta} className="text-right font-mono text-[12px]" />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-4 border-t border-line pt-3">
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted">
              <span className="h-[3px] w-3 rounded-full bg-accent" /> Economic
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted">
              <span className="h-[3px] w-3 rounded-full bg-social" /> Social
            </span>
          </div>
        </Panel>
      </div>
    </div>
  )
}
