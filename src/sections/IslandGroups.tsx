import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ISLAND_GROUPS, PANEL, mean } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt } from '../lib/format'
import { ChartTooltipBox, Delta, LegendItem, Panel, Reading, Stat, StatStrip } from '../components/ui'

const C_ECON = '#1c4f8f'
const C_SOC = '#a8641c'

export function IslandGroups({ d }: { d: Dashboard }) {
  const groups = ISLAND_GROUPS.map((g) => {
    const rows = PANEL.filter((r) => r.year === d.year && r.island === g)
    return { group: g, n: rows.length, RIDI: mean(rows.map((r) => r.RIDI)), EIDI: mean(rows.map((r) => r.EIDI)), SIDI: mean(rows.map((r) => r.SIDI)) }
  })
  const byRidi = [...groups].sort((a, b) => b.RIDI - a.RIDI)
  const leader = byRidi[0]
  const lowest = byRidi[byRidi.length - 1]
  const widest = [...groups].sort((a, b) => Math.abs(b.EIDI - b.SIDI) - Math.abs(a.EIDI - a.SIDI))[0]
  const sel = d.selected
  const own = groups.find((g) => g.group === sel.island)!

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(300px,1fr)]">
      <Panel title={`Island group averages, ${d.year}`} description="Mean EIDI and SIDI of the regions in each group, all regions counted">
        <div className="mb-3 flex gap-5">
          <LegendItem color={C_ECON} label="EIDI, economic" dot />
          <LegendItem color={C_SOC} label="SIDI, social" dot />
        </div>
        <div className="h-[320px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={groups} margin={{ top: 24, right: 8, bottom: 0, left: -12 }} barGap={4} barCategoryGap="28%">
              <CartesianGrid vertical={false} />
              <XAxis dataKey="group" axisLine={false} tickLine={false} tickMargin={10} tick={{ fontFamily: 'Geist Variable', fontSize: 13, fill: '#525252' }} />
              <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toFixed(2)} />
              <Tooltip
                isAnimationActive={false}
                cursor={{ fill: '#171717', fillOpacity: 0.03 }}
                content={({ active, payload, label }) => {
                  const g = payload?.[0]?.payload as (typeof groups)[number] | undefined
                  return active && g ? (
                    <ChartTooltipBox
                      title={`${label} · ${g.n} regions`}
                      rows={[
                        { label: 'RIDI', value: fmt(g.RIDI) },
                        { label: 'EIDI', value: fmt(g.EIDI), color: C_ECON },
                        { label: 'SIDI', value: fmt(g.SIDI), color: C_SOC },
                      ]}
                    />
                  ) : null
                }}
              />
              <Bar dataKey="EIDI" fill={C_ECON} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="EIDI" position="top" formatter={(v) => fmt(Number(v))} className="font-mono" fontSize={11} fill="#525252" />
              </Bar>
              <Bar dataKey="SIDI" fill={C_SOC} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="SIDI" position="top" formatter={(v) => fmt(Number(v))} className="font-mono" fontSize={11} fill="#525252" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel title={`${leader.group} leads`}>
        <Reading>
          {leader.group} has the highest average RIDI and {lowest.group} the lowest. The widest gap between economic and social infrastructure is
          in {widest.group}.
        </Reading>
        <div className="mt-6">
          <StatStrip cols={2}>
            <Stat label="Highest RIDI" value={leader.group} note={`Average ${fmt(leader.RIDI)}`} />
            <Stat label="Lowest RIDI" value={lowest.group} note={`Average ${fmt(lowest.RIDI)}`} />
            <Stat label="Widest EIDI–SIDI gap" value={widest.group} note={`Gap ${fmt(Math.abs(widest.EIDI - widest.SIDI))}`} />
            <Stat
              label={`${sel.code} against ${sel.island}`}
              value={<Delta value={sel.RIDI - own.RIDI} />}
              note={`RIDI ${fmt(sel.RIDI)} vs ${fmt(own.RIDI)}`}
            />
          </StatStrip>
        </div>
        <p className="mt-5 text-[12px] leading-4 text-muted">
          For a region's own sector diagnosis, use the executive summary, sector diagnostic and sector matrix.
        </p>
      </Panel>
    </div>
  )
}
