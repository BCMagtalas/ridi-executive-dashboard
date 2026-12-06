import { useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { SECTORS, scoreBand, type RegionYear, type SectorKey } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, lc, pct } from '../lib/format'
import { Panel, RegionTag, Stat, StatStrip } from '../components/ui'
import { cx } from '../lib/cx'

type SortKey = 'name' | 'RIDI' | SectorKey
const BANDS = [
  { min: 0.75, label: '75–100 high', bg: '#1c4f8f', fg: '#ffffff' },
  { min: 0.6, label: '60–74 moderate-high', bg: '#87a7cf', fg: '#0f2747' },
  { min: 0.45, label: '45–59 moderate-low', bg: '#d6e1ef', fg: '#1f2937' },
  { min: -1, label: 'Under 45 low', bg: '#f1f1f2', fg: '#525252' },
]
const band = (v: number) => BANDS.find((b) => v >= b.min)!

const extremes = (r: RegionYear) => {
  const s = [...SECTORS].sort((a, b) => r[b.key] - r[a.key])
  return { best: s[0], worst: s[s.length - 1], spread: r[s[0].key] - r[s[s.length - 1].key] }
}

type Sort = { key: SortKey; dir: 'asc' | 'desc' }

function SortHeader({
  k,
  sort,
  setSort,
  children,
  className,
}: {
  k: SortKey
  sort: Sort
  setSort: (f: (s: Sort) => Sort) => void
  children: React.ReactNode
  className?: string
}) {
  const active = sort.key === k
  return (
    <th aria-sort={active ? (sort.dir === 'desc' ? 'descending' : 'ascending') : 'none'} className={cx('px-1 py-2 font-normal', className)}>
      <button
        type="button"
        onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? (s.dir === 'desc' ? 'asc' : 'desc') : k === 'name' ? 'asc' : 'desc' }))}
        className={cx('inline-flex h-7 items-center gap-1 rounded-md px-1.5 font-[500] transition-colors duration-150 hover:bg-raised', active ? 'text-ink' : 'text-ink-2')}
      >
        {children}
        {active && (sort.dir === 'desc' ? <ArrowDown size={12} strokeWidth={1.5} /> : <ArrowUp size={12} strokeWidth={1.5} />)}
      </button>
    </th>
  )
}

export function SectorMatrix({ d, setRegion }: { d: Dashboard; setRegion: (c: string) => void }) {
  const [sort, setSort] = useState<Sort>({ key: 'RIDI', dir: 'desc' })
  const sel = d.selected
  const ex = extremes(sel)

  const rows = [...d.rows].sort((a, b) => {
    const dir = sort.dir === 'asc' ? 1 : -1
    if (sort.key === 'name') return a.name.localeCompare(b.name) * dir
    return (a[sort.key] - b[sort.key]) * dir
  })

  return (
    <div className="space-y-4">
      <StatStrip cols={4} flush>
        <Stat label="Selected region" value={<span className="flex items-center gap-2"><RegionTag code={sel.code} selected />{fmt(sel.RIDI)}</span>} note={sel.name} />
        <Stat label="Strongest sector" value={ex.best.name} note={`${fmt(sel[ex.best.key])} · ${scoreBand(sel[ex.best.key]).toLowerCase()}`} />
        <Stat label="Weakest sector" value={ex.worst.name} note={`${fmt(sel[ex.worst.key])} · ${scoreBand(sel[ex.worst.key]).toLowerCase()}`} />
        <Stat label="Sector spread" value={fmt(ex.spread)} note="Strongest minus weakest" />
      </StatStrip>

      <Panel
        title={`Sector scores by region, ${d.year}`}
        description="Scores shown out of 100. Select a column to sort; select a row to change region. Use it to screen, then check details in the other views."
        actions={
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {BANDS.map((b) => (
              <span key={b.label} className="inline-flex items-center gap-1.5 text-[11.5px] text-muted">
                <span className="size-2.5 rounded-[3px]" style={{ background: b.bg }} />
                {b.label}
              </span>
            ))}
          </div>
        }
      >
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[920px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr className="text-left text-[12px] [&>th]:bg-[#fbfbfc]">
                <th className="z-10 md:sticky md:left-0 w-12 border-b border-line bg-card py-2 pl-5 font-normal text-ink-2">#</th>
                <SortHeader sort={sort} setSort={setSort} k="name" className="z-10 w-[200px] md:w-[260px] border-r border-b border-line bg-card md:sticky md:left-[52px]">Region</SortHeader>
                <SortHeader sort={sort} setSort={setSort} k="RIDI" className="border-b border-line text-right">RIDI</SortHeader>
                {SECTORS.map((s) => (
                  <SortHeader sort={sort} setSort={setSort} key={s.key} k={s.key} className="border-b border-line text-center">
                    <abbr title={s.name} className="no-underline">{s.name}</abbr>
                  </SortHeader>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isSel = r.code === sel.code
                const e = extremes(r)
                const bg = isSel ? 'bg-accent-soft' : 'bg-card group-hover:bg-raised'
                return (
                  <tr key={r.code} onClick={() => setRegion(r.code)} className="group cursor-pointer">
                    <td className={cx('num z-10 md:sticky md:left-0 border-b border-line py-2 pl-5 font-mono text-[12px] text-muted', bg)}>
                      {d.rows.indexOf(r) + 1}
                      {d.set !== 'National' && <div className="text-[11px]">#{r.nationalRank}</div>}
                    </td>
                    <td className={cx('z-10 border-r border-b border-line py-2 pr-4 pl-3 md:sticky md:left-[52px]', bg)}>
                      <div className="flex items-center gap-2">
                        <RegionTag code={r.code} selected={isSel} />
                        <span className="truncate text-ink">{r.name}</span>
                      </div>
                      <div className="mt-0.5 text-[12px] text-muted">
                        Best {lc(e.best.name)} · weakest {lc(e.worst.name)}
                      </div>
                    </td>
                    <td className={cx('num border-b border-line px-3 text-right font-mono text-ink', bg)}>{fmt(r.RIDI)}</td>
                    {SECTORS.map((s) => {
                      const v = r[s.key]
                      const b = band(v)
                      return (
                        <td key={s.key} className={cx('border-b border-line px-1 py-1.5 text-center', bg)}>
                          <span
                            title={`${s.name}: ${fmt(v)} (${scoreBand(v).toLowerCase()})`}
                            className="num inline-flex h-6 w-10 items-center justify-center rounded-[5px] font-mono text-[11.5px]"
                            style={{ background: b.bg, color: b.fg }}
                          >
                            {pct(v)}
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}
