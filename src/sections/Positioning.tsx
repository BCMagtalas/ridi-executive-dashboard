import { mean, pearson } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { MiniTable, Panel, Reading, Stat, StatStrip } from '../components/ui'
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
  const r = pearson(
    d.rows.map((x) => x.EIDI),
    d.rows.map((x) => x.SIDI),
  )
  const strength = Math.abs(r) >= 0.8 ? 'strongly' : Math.abs(r) >= 0.5 ? 'moderately' : 'weakly'
  const gap = sel.EIDI - sel.SIDI
  const widest = [...d.rows].sort((a, b) => Math.abs(b.EIDI - b.SIDI) - Math.abs(a.EIDI - a.SIDI)).slice(0, 3)
  // Quadrant cells laid out as on the plot: social-led top left, above on both top right
  const grid: (keyof typeof QUADRANTS)[] = ['social', 'both', 'neither', 'econ']

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_300px]">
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
        <div className="flex flex-col gap-4">
          <StatStrip cols={2}>
            <Stat label="EIDI" value={fmt(sel.EIDI)} note={`${signed(sel.EIDI - avgE)} vs ${fmt(avgE)}`} />
            <Stat label="SIDI" value={fmt(sel.SIDI)} note={`${signed(sel.SIDI - avgS)} vs ${fmt(avgS)}`} />
          </StatStrip>
          <Reading>
            <b>{QUADRANTS[quadrant]}.</b> {sel.code}&rsquo;s EIDI is <span className="num">{fmt(Math.abs(gap))}</span>{' '}
            {gap >= 0 ? 'above' : 'below'} its SIDI. Across {d.setLabel} the two indices move {strength} together (r = <span className="num">{r.toFixed(2)}</span>).
          </Reading>
          <div>
            <p className="mb-1.5 text-[13px] text-ink-2">Regions per quadrant</p>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-line ring-1 ring-line">
              {grid.map((q) => (
                <div key={q} className={q === quadrant ? 'bg-accent-soft px-3 py-2' : 'bg-card px-3 py-2'}>
                  <p className="text-[11.5px] text-muted">{QUADRANTS[q]}</p>
                  <p className={`num text-[15px] font-[550] ${q === quadrant ? 'text-ink' : 'text-ink-2'}`}>{counts[q]}</p>
                </div>
              ))}
            </div>
          </div>
          <MiniTable
            caption="Largest gaps between EIDI and SIDI"
            head={['Region', 'EIDI', 'SIDI', 'Gap']}
            rows={widest.map((x) => ({
              key: x.code,
              strong: x.code === sel.code,
              cells: [x.code, fmt(x.EIDI), fmt(x.SIDI), signed(x.EIDI - x.SIDI)],
            }))}
          />
        </div>
      </Panel>
    </div>
  )
}
