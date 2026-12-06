import { mean } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { Panel, Reading, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { ScatterPlot } from '../charts/ScatterPlot'

const QUADRANTS = {
  both: 'Above on both',
  econ: 'Economic-led',
  social: 'Social-led',
  neither: 'Below on both',
}

export function Positioning({ d, setRegion }: { d: Dashboard; setRegion: (c: string) => void }) {
  const avgE = mean(d.rows.map((r) => r.EIDI))
  const avgS = mean(d.rows.map((r) => r.SIDI))
  const sel = d.selected
  const quadrant = sel.EIDI >= avgE ? (sel.SIDI >= avgS ? 'both' : 'econ') : sel.SIDI >= avgS ? 'social' : 'neither'
  const counts = d.rows.reduce(
    (acc, r) => {
      const q = r.EIDI >= avgE ? (r.SIDI >= avgS ? 'both' : 'econ') : r.SIDI >= avgS ? 'social' : 'neither'
      acc[q]++
      return acc
    },
    { both: 0, econ: 0, social: 0, neither: 0 } as Record<keyof typeof QUADRANTS, number>,
  )

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_280px]">
      <Figure
        label="Figure 7"
        title={`Economic against social infrastructure, ${d.year}`}
        subtitle={`EIDI and SIDI of ${d.setLabel}; select a mark to change region`}
        notes="Dashed rules mark the comparison averages and split the plot into four quadrants. Both axes share one scale; marks on the dotted line score the same on both."
        bodyClassName="h-[440px] lg:h-auto"
      >
        <ScatterPlot rows={d.rows} selected={sel.code} avgE={avgE} avgS={avgS} onSelect={setRegion} />
      </Figure>

      <Panel title="Position" description={`${sel.code} within ${d.setLabel}`} className="lg:min-h-0 lg:overflow-y-auto">
        <div className="flex flex-col gap-5">
          <Stat size="lg" label={`${sel.code} position`} value={QUADRANTS[quadrant]} />
          <StatStrip cols={2}>
            <Stat label="EIDI" value={fmt(sel.EIDI)} note={`${signed(sel.EIDI - avgE)} vs ${fmt(avgE)}`} />
            <Stat label="SIDI" value={fmt(sel.SIDI)} note={`${signed(sel.SIDI - avgS)} vs ${fmt(avgS)}`} />
          </StatStrip>
          <Reading>
            {sel.code} is{' '}
            {quadrant === 'both'
              ? 'above both averages'
              : quadrant === 'econ'
                ? 'above the economic average but below the social one'
                : quadrant === 'social'
                  ? 'above the social average but below the economic one'
                  : 'below both averages'}{' '}
            within {d.setLabel}.
          </Reading>
          <div>
            <p className="mb-2 text-[13px] text-ink-2">Regions per quadrant</p>
            <dl className="divide-y divide-line text-[13px]">
              {(Object.keys(QUADRANTS) as (keyof typeof QUADRANTS)[]).map((q) => (
                <div key={q} className="flex justify-between py-1.5">
                  <dt className={q === quadrant ? 'text-ink' : 'text-ink-2'}>{QUADRANTS[q]}</dt>
                  <dd className="num font-mono text-ink">{counts[q]}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </Panel>
    </div>
  )
}
