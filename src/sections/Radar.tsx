import { useState } from 'react'
import { DIMENSIONS, INDEXES, SECTORS, dimensionScore, mean, rankOf, type IndexKey, type RegionYear, type SectorKey } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, lc } from '../lib/format'
import { MiniTable, Panel, Reading, Segmented, Select, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { DotPlot, type DotSeries } from '../charts/DotPlot'
import { RadarPlot } from '../charts/RadarPlot'
import { C } from '../charts/theme'

type ViewMode = 'sector' | 'dimension'
type Compare = 'none' | 'similar' | 'manual'
type ChartKind = 'radar' | 'dots'


export function Radar({ d }: { d: Dashboard }) {
  const [index, setIndex] = useState<IndexKey>('RIDI')
  const [view, setView] = useState<ViewMode>('sector')
  const [scope, setScope] = useState<'All' | SectorKey>('All')
  const [compare, setCompare] = useState<Compare>('none')
  const [manualA, setManualA] = useState('')
  const [manualB, setManualB] = useState('')
  const [chart, setChart] = useState<ChartKind>('radar')

  const sel = d.selected
  const sectorKeys = SECTORS.filter((s) => index === 'RIDI' || s.pillar === (index === 'EIDI' ? 'Economic' : 'Social')).map((s) => s.key)
  const dimSectors = scope === 'All' ? sectorKeys : [scope]

  const axes =
    view === 'sector'
      ? SECTORS.filter((s) => sectorKeys.includes(s.key)).map((s) => ({ label: s.name, axis: s.key, score: (r: RegionYear) => r[s.key] }))
      : DIMENSIONS.map((dim) => ({ label: dim, axis: dim, score: (r: RegionYear) => mean(dimSectors.map((k) => dimensionScore(r, k, dim))) }))

  const similar = d.rows
    .filter((r) => r.code !== sel.code)
    .sort((a, b) => Math.abs(a.RIDI - sel.RIDI) - Math.abs(b.RIDI - sel.RIDI))
    .slice(0, 2)
  const manual = [manualA, manualB]
    .filter((c, i, arr) => c && c !== sel.code && arr.indexOf(c) === i)
    .map((c) => d.rows.find((r) => r.code === c))
    .filter((r): r is RegionYear => !!r)
  const peers = compare === 'similar' ? similar : compare === 'manual' ? manual : []
  const series = [sel, ...peers]

  const data = axes.map((a) => {
    const point: Record<string, number | string> = { label: a.label, avg: mean(d.rows.map(a.score)) }
    series.forEach((r, i) => (point[`s${i}`] = a.score(r)))
    return point
  })

  const tableRows = axes.map((a, i) => {
    const s0 = data[i].s0 as number
    const avg = data[i].avg as number
    const peerVals = peers.map((p) => a.score(p))
    const peerAvg = peerVals.length ? mean(peerVals) : null
    return { label: a.label, selected: s0, avg, peerVals, gapAvg: s0 - avg, gapPeers: peerAvg == null ? null : s0 - peerAvg }
  })

  const rowRanks = axes.map((a) => rankOf(d.rows, sel.code, a.score))
  const leaders = axes.map((a) => d.rows.reduce((best, r) => (a.score(r) > a.score(best) ? r : best)))
  const aboveCount = tableRows.filter((r) => r.gapAvg >= 0).length
  const scores = tableRows.map((r) => r.selected)
  const best = tableRows[scores.indexOf(Math.max(...scores))]
  const worst = tableRows[scores.indexOf(Math.min(...scores))]
  const spread = best.selected - worst.selected
  const balance = spread <= 0.05 ? 'Balanced' : spread <= 0.15 ? 'Some variation' : 'Uneven'

  const peerGaps = tableRows.filter((r) => r.gapPeers != null) as (typeof tableRows[number] & { gapPeers: number })[]
  const bestGap = peerGaps.length ? peerGaps.reduce((a, b) => (b.gapPeers > a.gapPeers ? b : a)) : null
  const worstGap = peerGaps.length ? peerGaps.reduce((a, b) => (b.gapPeers < a.gapPeers ? b : a)) : null

  const peerOptions = [{ value: '', label: 'None' }, ...d.rows.filter((r) => r.code !== sel.code).map((r) => ({ value: r.code, label: `${r.code} · ${r.name}` }))]

  const dotSeries: DotSeries[] = [
    { key: 'sel', label: sel.code, color: C.selected, kind: 'dot' },
    { key: 'avg', label: 'Comparison average', color: C.avg, kind: 'ring' },
    ...peers.map((p, i): DotSeries => ({ key: p.code, label: p.code, color: i ? C.peerB : C.peerA, kind: i ? 'diamond' : 'triangle' })),
  ]
  const dotRows = tableRows.map((r) => ({ label: r.label, values: [r.selected, r.avg, ...r.peerVals] }))
  const scopeName = scope === 'All' ? `all ${index} sectors` : SECTORS.find((s) => s.key === scope)!.name.toLowerCase()

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_320px]">
      <Figure
        label="Figure 5"
        title={`${view === 'sector' ? 'Sector' : 'Dimension'} profile, ${sel.name}, ${d.year}`}
        subtitle={
          view === 'sector'
            ? `${index} sectors against the average of ${d.setLabel}${peers.length ? ' and chosen peers' : ''}`
            : `Five dimensions, mean across ${scopeName}, against the average of ${d.setLabel}`
        }
        notes={
          chart === 'radar'
            ? 'Scores run from zero at the centre. The shaded shape is the region and the dashed line the comparison average; under each label is the score and its gap to the average, in red where below it.'
            : 'The grey bar joins the region to the comparison average, so its length is the gap. The axis does not start at zero.'
        }
        controls={
          <>
            <Segmented label="Chart" value={chart} onChange={setChart} options={[{ value: 'radar', label: 'Radar' }, { value: 'dots', label: 'Dot plot' }]} />
            <Select label="Index" value={index} onChange={(v) => { setIndex(v); setScope('All') }} options={INDEXES.map((i) => ({ value: i, label: i }))} />
            <Segmented label="Rows" value={view} onChange={(v) => { setView(v); setScope('All') }} options={[{ value: 'sector', label: 'Sectors' }, { value: 'dimension', label: 'Dimensions' }]} />
            {view === 'dimension' && (
              <Select
                label="Of"
                value={scope}
                onChange={setScope}
                options={[{ value: 'All' as const, label: `All ${index} sectors` }, ...SECTORS.filter((s) => sectorKeys.includes(s.key)).map((s) => ({ value: s.key, label: s.name }))]}
              />
            )}
            <Segmented
              label="Compare with"
              value={compare}
              onChange={setCompare}
              options={[{ value: 'none', label: 'Average' }, { value: 'similar', label: 'Closest RIDI' }, { value: 'manual', label: 'Choose' }]}
            />
            {compare === 'manual' && (
              <>
                <Select label="Peer" value={manualA} onChange={setManualA} options={peerOptions} />
                <Select label="Peer" value={manualB} onChange={setManualB} options={peerOptions} />
              </>
            )}
          </>
        }
        bodyClassName="h-[380px] lg:h-auto"
      >
        {chart === 'radar' ? (
          <RadarPlot rows={dotRows} series={dotSeries} axisTitle={`${view === 'sector' ? 'Sector' : 'Dimension'} score`} />
        ) : (
          <DotPlot rows={dotRows} series={dotSeries} axisTitle={`${view === 'sector' ? 'Sector' : 'Dimension'} score`} />
        )}
      </Figure>

      <Panel title="Reading" description={peers.length ? `Against ${peers.map((p) => p.code).join(' and ')}` : `Against ${d.setLabel}`} className="lg:min-h-0 lg:overflow-y-auto">
        <div className="flex flex-col gap-4">
          <Reading>
            {peers.length ? (
              <>
                Against {peers.map((p) => p.code).join(' and ')}, {sel.code}'s largest {bestGap!.gapPeers >= 0 ? 'advantage' : 'smallest deficit'} is in{' '}
                <b>{lc(bestGap!.label)}</b> and its {worstGap!.gapPeers < 0 ? 'largest deficit' : 'smallest advantage'} is in <b>{lc(worstGap!.label)}</b>.
              </>
            ) : (
              <>
                {sel.code} has {balance === 'Uneven' ? 'an uneven' : balance === 'Balanced' ? 'a balanced' : 'a moderately varied'} {index} profile.{' '}
                <b>{best.label}</b> leads; <b>{lc(worst.label)}</b> is the area to inspect.
              </>
            )}
          </Reading>
          <StatStrip cols={2}>
            <Stat label="Profile" value={balance} note={`Spread ${fmt(spread)}`} />
            <Stat label="Above average" value={`${aboveCount} of ${tableRows.length}`} note={`Mean ${fmt(mean(scores))}`} />
          </StatStrip>
          <MiniTable
            caption={`Rank of ${d.rows.length} in each ${view === 'sector' ? 'sector' : 'dimension'}`}
            head={[view === 'sector' ? 'Sector' : 'Dimension', 'Rank', 'Leader', 'Behind']}
            rows={tableRows.map((r, i) => ({
              key: r.label,
              strong: r.label === worst.label,
              cells: [r.label, `#${rowRanks[i]}`, leaders[i].code, rowRanks[i] === 1 ? '—' : fmt(axes[i].score(leaders[i]) - r.selected)],
            }))}
          />
          {compare === 'similar' && (
            <p className="text-[12px] leading-4 text-muted">
              Peers are the two regions in the comparison set with the RIDI closest to {sel.code} in {d.year}.
            </p>
          )}
          <p className="text-[12px] leading-4 text-muted">Behind is the distance to the leading region in each row; the highlighted row is the one to inspect.</p>
        </div>
      </Panel>
    </div>
  )
}
