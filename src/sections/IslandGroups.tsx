import { ISLAND_GROUPS, PANEL, mean } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt } from '../lib/format'
import { Delta, Panel, Reading, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { GroupColumns } from '../charts/GroupColumns'

export function IslandGroups({ d }: { d: Dashboard }) {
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

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_300px]">
      <Figure
        label="Figure 9"
        title={`EIDI and SIDI by island group, ${d.year}`}
        subtitle={`Group means as columns, each region as a dot on its column; ${sel.code} in black`}
        notes="Group means are unweighted averages of regional scores. All 18 regions are counted, whatever the comparison set."
        bodyClassName="h-[380px] lg:h-auto"
      >
        <GroupColumns groups={groups} selected={sel.code} />
      </Figure>

      <Panel title={`${leader.group} leads`} description="Island group means" className="lg:min-h-0 lg:overflow-y-auto">
        <div className="flex flex-col gap-5">
          <Reading>
            {leader.group} has the highest average RIDI and {lowest.group} the lowest. The widest gap between economic and social infrastructure
            is in {widest.group}.
          </Reading>
          <StatStrip cols={2}>
            <Stat label="Highest RIDI" value={leader.group} note={`Average ${fmt(leader.RIDI)}`} />
            <Stat label="Lowest RIDI" value={lowest.group} note={`Average ${fmt(lowest.RIDI)}`} />
            <Stat label="Widest EIDI–SIDI gap" value={widest.group} note={`Gap ${fmt(Math.abs(widest.EIDI - widest.SIDI))}`} />
            <Stat label={`${sel.code} against ${sel.island}`} value={<Delta value={sel.RIDI - own.RIDI} />} note={`RIDI ${fmt(sel.RIDI)} vs ${fmt(own.RIDI)}`} />
          </StatStrip>
        </div>
      </Panel>
    </div>
  )
}
