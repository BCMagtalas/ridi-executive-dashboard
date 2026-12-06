import { ArrowRight } from 'lucide-react'
import type { Dashboard, View } from '../lib/state'
import { fmt, lc, signed } from '../lib/format'
import { Button, ChartTooltipBox, Delta, Panel, Reading, RegionTag, Stat, StatStrip, Status, type StatusKind } from '../components/ui'
import { Figure } from '../components/Figure'
import { StripPlot } from '../charts/StripPlot'
import { BarList } from '../charts/BarList'
import { SECTOR_COLOR } from '../charts/theme'

export function Overview({ d, go, setRegion }: { d: Dashboard; go: (v: View) => void; setRegion: (c: string) => void }) {
  const s = d.selected
  const byDelta = [...d.sectors].sort((a, b) => a.delta - b.delta)
  const watch = byDelta[0]
  const allAbove = watch.delta >= 0
  const gapToAvg = s.RIDI - d.average
  const prevYear = d.prev?.year
  // Long official names give way to the code where space is short
  const short = s.name.length > 28 ? s.code : s.name
  const setNote = d.set === 'National' ? `All ${d.rows.length} regions, ${d.year}` : `${d.rows.length} ${d.set} regions, ${d.year}`

  const facts: { label: string; value: string; note: string; to?: View; status?: StatusKind }[] = [
    { label: 'Position', value: gapToAvg >= 0 ? 'Above average' : 'Below average', note: signed(gapToAvg), status: gapToAvg >= 0 ? 'good' : 'critical' },
    {
      label: 'Momentum',
      value: !prevYear ? 'Base year' : d.yoy >= 0 ? 'Improving' : 'Declining',
      note: prevYear ? `${signed(d.yoy)} vs ${prevYear}` : '',
      to: 'trajectory',
      status: !prevYear ? undefined : d.yoy >= 0 ? 'good' : 'critical',
    },
    { label: allAbove ? 'Sector to watch' : 'Main constraint', value: watch.name, note: allAbove ? 'smallest margin' : signed(watch.delta), to: 'radar', status: allAbove ? 'warning' : 'critical' },
  ]

  // Desktop: figures on the left, key numbers and reading on the right, all on one screen.
  // Phones stack them in reading order: numbers, Figure 1, reading, Figure 2.
  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.42fr)] lg:grid-rows-[min-content_minmax(0,1fr)]">
      <div className="lg:col-start-2 lg:row-start-1">
        <StatStrip cols={2} flush>
          <Stat size="lg" label="Average RIDI" value={fmt(d.average)} note={setNote} />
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
            label="Change in RIDI"
            value={prevYear ? <Delta value={d.yoy} /> : '—'}
            note={prevYear ? `${s.code}, ${prevYear} to ${d.year}` : `${s.code}, base year`}
          />
        </StatStrip>
      </div>

      <Figure
        label="Figure 1"
        title={`RIDI of every region, ${d.year}`}
        subtitle={`${short} highlighted against ${d.setLabel}; select a mark to change region`}
        bodyClassName="h-[112px]"
        className="lg:col-start-1 lg:row-start-1"
        fixed
      >
        <StripPlot rows={d.rows} selected={s.code} average={d.average} avgLabel={`Average ${fmt(d.average)}`} onSelect={setRegion} />
      </Figure>

      <Panel title="Reading" description={`${s.code} against ${d.setLabel}`} className="flex flex-col lg:col-start-2 lg:row-start-2 lg:min-h-0 lg:overflow-y-auto" bodyClassName="flex flex-1 flex-col">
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
        <div className="mt-4 divide-y divide-line border-y border-line">
          {facts.map((f) => {
            const body = (
              <>
                <span className="text-[12px] whitespace-nowrap text-muted">{f.label}</span>
                <span className="flex items-center gap-2 text-right">
                  <span className="whitespace-nowrap">
                    {f.status ? <Status kind={f.status}>{f.value}</Status> : <span className="text-[13.5px] leading-5 font-[550] text-ink">{f.value}</span>}
                    <span className="num ml-1.5 text-[12px] text-muted">{f.note}</span>
                  </span>
                  {f.to && <ArrowRight size={14} strokeWidth={1.75} className="shrink-0 text-muted transition-colors group-hover:text-ink" aria-hidden />}
                </span>
              </>
            )
            const row = 'flex w-full items-center justify-between gap-3 py-2 text-left'
            return f.to ? (
              <button
                key={f.label}
                type="button"
                onClick={() => go(f.to!)}
                aria-label={`${f.label}: ${f.value}. Open ${f.to === 'radar' ? 'sector diagnostic' : 'trajectory'}`}
                className={`group -mx-2 rounded-md px-2 transition-colors duration-150 hover:bg-raised ${row}`}
                style={{ width: 'calc(100% + 1rem)' }}
              >
                {body}
              </button>
            ) : (
              <div key={f.label} className={row}>
                {body}
              </div>
            )
          })}
        </div>
      </Panel>

      <Figure
        label="Figure 2"
        title={`Sector scores, ${short}, ${d.year}`}
        subtitle="Strongest sector first; the tick marks the comparison average"
        className="lg:col-start-1 lg:row-start-2"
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
              color: SECTOR_COLOR[sec.key],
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
              { label: 'Comparison average', color: '#15171b', kind: 'tick' },
            ]}
            axisTitle="Sector score (0–1)"
            valueHeader={s.code}
            deltaHeader="Gap vs avg"
            delta={(r) => r.value - (r.ref ?? 0)}
            fmtValue={fmt}
          />
        </Figure>
    </div>
  )
}
