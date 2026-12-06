import { ISLAND_GROUPS, PANEL, mean, rankOf, type RegionYear } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, signed } from '../lib/format'
import { cx } from '../lib/cx'
import { Delta, MiniTable, Panel, Reading, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { GroupColumns } from '../charts/GroupColumns'
import { ISLAND_COLOR } from '../charts/theme'

export function IslandGroups({ d, setRegion }: { d: Dashboard; setRegion: (code: string) => void }) {
  const groups = ISLAND_GROUPS.map((g) => {
    const regions = PANEL.filter((r) => r.year === d.year && r.island === g)
    return {
      group: g,
      regions,
      RIDI: mean(regions.map((r) => r.RIDI)),
      EIDI: mean(regions.map((r) => r.EIDI)),
      SIDI: mean(regions.map((r) => r.SIDI)),
    }
  })
  const byRidi = [...groups].sort((a, b) => b.RIDI - a.RIDI)
  const leader = byRidi[0]
  const lowest = byRidi[byRidi.length - 1]
  const widest = [...groups].sort((a, b) => Math.abs(b.EIDI - b.SIDI) - Math.abs(a.EIDI - a.SIDI))[0]
  const sel = d.selected
  const own = groups.find((g) => g.group === sel.island)!
  // Share of the variation in regional RIDI that lies between island groups (eta squared)
  const all = groups.flatMap((g) => g.regions)
  const grand = mean(all.map((r) => r.RIDI))
  const total = all.reduce((a, r) => a + (r.RIDI - grand) ** 2, 0)
  const between = groups.reduce((a, g) => a + g.regions.length * (g.RIDI - grand) ** 2, 0)
  const share = total ? between / total : 0
  const ownRank = rankOf(own.regions, sel.code, (r) => r.RIDI)

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_300px]">
      <Figure
        label="Figure 9"
        title={`EIDI and SIDI by island group, ${d.year}`}
        subtitle={`Economic (EIDI) and social (SIDI) group means as columns, each of the 18 regions as a dot on its column; ${sel.code} in black. Hover a dot for its region`}
        notes="Group means are unweighted averages of regional scores. All 18 regions are counted, whatever the comparison set."
        bodyClassName="h-[380px] lg:h-auto"
      >
        <GroupColumns groups={groups} selected={sel.code} />
      </Figure>

      <Panel title={`${leader.group} leads`} description="Island group means" className="lg:min-h-0 lg:overflow-y-auto">
        <div className="flex flex-col gap-4">
          <Reading>
            {leader.group} has the highest average RIDI and {lowest.group} the lowest. Island group accounts for{' '}
            <b className="num">{Math.round(share * 100)}%</b> of the variation in regional RIDI; the rest lies between regions of the same group.
          </Reading>
          <StatStrip cols={2}>
            <Stat label="Widest EIDI–SIDI gap" value={widest.group} note={`Gap ${fmt(Math.abs(widest.EIDI - widest.SIDI))}`} />
            <Stat label={`${sel.code} against ${sel.island}`} value={<Delta value={sel.RIDI - own.RIDI} />} note={`#${ownRank} of ${own.regions.length} in the group`} />
          </StatStrip>
          <MiniTable
            caption="RIDI within each group"
            head={['Group', 'Mean', 'Lowest', 'Highest']}
            rows={groups.map((g) => {
              const v = g.regions.map((r) => r.RIDI)
              return { key: g.group, strong: g.group === sel.island, cells: [g.group, fmt(g.RIDI), fmt(Math.min(...v)), fmt(Math.max(...v))] }
            })}
          />
          <RegionsByGroup groups={groups} selected={sel.code} setRegion={setRegion} />
          <p className="text-[12px] leading-4 text-muted">Share of variation is the between-group sum of squares over the total (eta squared).</p>
        </div>
      </Panel>
    </div>
  )
}

/** Every region under its island group, strongest first, against the group mean; a row selects the region */
function RegionsByGroup({
  groups,
  selected,
  setRegion,
}: {
  groups: { group: string; RIDI: number; regions: RegionYear[] }[]
  selected: string
  setRegion: (code: string) => void
}) {
  return (
    <div>
      <p className="mb-1 text-[13px] text-ink-2">All 18 regions by group</p>
      <table className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-[11.5px] text-muted">
            <th scope="col" className="pb-1 text-left font-normal">
              Region
            </th>
            <th scope="col" className="pb-1 pl-2 text-right font-normal">
              RIDI
            </th>
            <th scope="col" className="pb-1 pl-2 text-right font-normal">
              EIDI
            </th>
            <th scope="col" className="pb-1 pl-2 text-right font-normal">
              SIDI
            </th>
            <th scope="col" className="pb-1 pl-2 text-right font-normal">
              vs group
            </th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.group}>
            <tr>
              <th scope="rowgroup" colSpan={5} className="pt-2 pb-0.5 text-left text-[11.5px] font-[550] text-ink">
                <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full align-[1px]" style={{ background: ISLAND_COLOR[g.group] }} />
                {g.group} <span className="font-normal text-muted">· mean {fmt(g.RIDI)}</span>
              </th>
            </tr>
            {[...g.regions]
              .sort((a, b) => b.RIDI - a.RIDI)
              .map((r) => (
                <tr
                  key={r.code}
                  onClick={() => setRegion(r.code)}
                  title={`${r.name}: select this region`}
                  className={cx(
                    'cursor-pointer border-b border-line last:border-0 hover:bg-raised',
                    r.code === selected ? 'bg-accent-soft font-[550] text-ink' : 'text-ink-2',
                  )}
                >
                  <td className="py-1 text-left">
                    <button type="button" className="text-left" onClick={(e) => (e.stopPropagation(), setRegion(r.code))}>
                      {r.code}
                    </button>
                  </td>
                  <td className="num py-1 pl-2 text-right">{fmt(r.RIDI)}</td>
                  <td className="num py-1 pl-2 text-right">{fmt(r.EIDI)}</td>
                  <td className="num py-1 pl-2 text-right">{fmt(r.SIDI)}</td>
                  <td className={cx('num py-1 pl-2 text-right', r.RIDI - g.RIDI < -0.0005 && 'text-neg')}>{signed(r.RIDI - g.RIDI)}</td>
                </tr>
              ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}
