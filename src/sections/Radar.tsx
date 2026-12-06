import { useState } from 'react'
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar as RadarArea, RadarChart, ResponsiveContainer, Tooltip } from 'recharts'
import { DIMENSIONS, INDEXES, SECTORS, dimensionScore, mean, type IndexKey, type RegionYear, type SectorKey } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt, lc } from '../lib/format'
import { ChartTooltipBox, Delta, LegendItem, Panel, Reading, RegionTag, Segmented, Select, Stat, StatStrip } from '../components/ui'
import { cx } from '../lib/cx'

type ViewMode = 'sector' | 'dimension'
type Compare = 'none' | 'similar' | 'manual'

const SERIES_COLORS = ['#1c4f8f', '#a8641c', '#5b6b66']
const C_AVG = '#737373'

export function Radar({ d }: { d: Dashboard }) {
  const [index, setIndex] = useState<IndexKey>('RIDI')
  const [view, setView] = useState<ViewMode>('sector')
  const [scope, setScope] = useState<'All' | SectorKey>('All')
  const [compare, setCompare] = useState<Compare>('none')
  const [manualA, setManualA] = useState('')
  const [manualB, setManualB] = useState('')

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

  const scores = tableRows.map((r) => r.selected)
  const best = tableRows[scores.indexOf(Math.max(...scores))]
  const worst = tableRows[scores.indexOf(Math.min(...scores))]
  const spread = best.selected - worst.selected
  const balance = spread <= 0.05 ? 'Balanced' : spread <= 0.15 ? 'Some variation' : 'Uneven'

  const peerGaps = tableRows.filter((r) => r.gapPeers != null) as (typeof tableRows[number] & { gapPeers: number })[]
  const bestGap = peerGaps.length ? peerGaps.reduce((a, b) => (b.gapPeers > a.gapPeers ? b : a)) : null
  const worstGap = peerGaps.length ? peerGaps.reduce((a, b) => (b.gapPeers < a.gapPeers ? b : a)) : null

  const peerOptions = [{ value: '', label: 'None' }, ...d.rows.filter((r) => r.code !== sel.code).map((r) => ({ value: r.code, label: `${r.code} · ${r.name}` }))]

  return (
    <div className="space-y-4">
      <Panel
        title={`${sel.name}: ${view === 'sector' ? 'sector' : 'dimension'} profile`}
        description="Where the region is strong and where it trails, against the comparison average and chosen peers"
      >
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <Select label="Index" value={index} onChange={(v) => { setIndex(v); setScope('All') }} options={INDEXES.map((i) => ({ value: i, label: i }))} />
          <span className="ml-2 text-[12px] text-muted">Axes</span>
          <Segmented label="Axes" value={view} onChange={(v) => { setView(v); setScope('All') }} options={[{ value: 'sector', label: 'Sectors' }, { value: 'dimension', label: 'Dimensions' }]} />
          {view === 'dimension' && (
            <Select
              label="Sectors averaged"
              value={scope}
              onChange={setScope}
              options={[{ value: 'All' as const, label: `All ${index} sectors` }, ...SECTORS.filter((s) => sectorKeys.includes(s.key)).map((s) => ({ value: s.key, label: s.name }))]}
             
            />
          )}
          <span className="ml-2 text-[12px] text-muted">Compare</span>
          <Segmented
            label="Compare with"
            value={compare}
            onChange={setCompare}
            options={[{ value: 'none', label: 'Average only' }, { value: 'similar', label: 'Closest RIDI' }, { value: 'manual', label: 'Choose' }]}
          />
          {compare === 'manual' && (
            <>
              <Select label="Peer A" value={manualA} onChange={setManualA} options={peerOptions} />
              <Select label="Peer B" value={manualB} onChange={setManualB} options={peerOptions} />
            </>
          )}
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,1fr)]">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap gap-x-5 gap-y-2">
              {series.map((r, i) => (
                <LegendItem key={r.code} color={SERIES_COLORS[i]} label={i === 0 ? r.code : `${r.code} (peer)`} />
              ))}
              <LegendItem color={C_AVG} label="Comparison average" dashed />
            </div>
            <div className="h-[380px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={data} outerRadius="72%">
                  <PolarGrid />
                  <PolarAngleAxis dataKey="label" tick={{ fontSize: 12, fill: '#525252', fontFamily: 'Geist Variable' }} />
                  <PolarRadiusAxis domain={[0, 1]} tickCount={5} angle={90} axisLine={false} tick={{ fontSize: 10 }} />
                  <Tooltip
                    isAnimationActive={false}
                    content={({ active, payload, label }) =>
                      active && payload?.length ? (
                        <ChartTooltipBox
                          title={label}
                          rows={[
                            ...series.map((r, i) => ({ label: r.code, value: fmt(payload[0].payload[`s${i}`]), color: SERIES_COLORS[i] })),
                            { label: 'Average', value: fmt(payload[0].payload.avg), color: C_AVG, dashed: true },
                          ]}
                        />
                      ) : null
                    }
                  />
                  <RadarArea dataKey="avg" stroke={C_AVG} strokeDasharray="4 4" strokeWidth={1.5} fill="none" isAnimationActive={false} />
                  {series.slice(1).map((r, i) => (
                    <RadarArea key={r.code} dataKey={`s${i + 1}`} stroke={SERIES_COLORS[i + 1]} strokeWidth={1.5} fill="none" isAnimationActive={false} />
                  ))}
                  <RadarArea dataKey="s0" stroke={SERIES_COLORS[0]} strokeWidth={2} fill={SERIES_COLORS[0]} fillOpacity={0.12} isAnimationActive={false} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="flex flex-col gap-5">
            <Reading>
              {peers.length ? (
                <>
                  Against {peers.map((p) => p.code).join(' and ')}, {sel.code}'s largest {bestGap!.gapPeers >= 0 ? 'advantage' : 'smallest deficit'} is in{' '}
                  {lc(bestGap!.label)} and its {worstGap!.gapPeers < 0 ? 'largest deficit' : 'smallest advantage'} is in {lc(worstGap!.label)}.
                </>
              ) : (
                <>
                  {sel.code} has {balance === 'Uneven' ? 'an uneven' : balance === 'Balanced' ? 'a balanced' : 'a moderately varied'} {index} profile.{' '}
                  {best.label} leads; {lc(worst.label)} is the area to inspect.
                </>
              )}
            </Reading>
            <StatStrip cols={2}>
              <Stat label="Strongest" value={best.label} note={fmt(best.selected)} />
              <Stat label="Weakest" value={worst.label} note={fmt(worst.selected)} />
              <Stat label="Profile" value={balance} note={`Spread ${fmt(spread)}`} />
              <Stat label="Mean of axes" value={fmt(mean(scores))} note={`Average ${fmt(mean(tableRows.map((r) => r.avg)))}`} />
            </StatStrip>
            {compare === 'similar' && (
              <p className="text-[12px] leading-4 text-muted">
                Peers are the two regions in the comparison set with the RIDI closest to {sel.code} in {d.year}.
              </p>
            )}
          </div>
        </div>
      </Panel>

      <Panel title="Values behind the chart" description="Gaps are signals for review, not verdicts">
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-ink-2">
                <th className="py-2 pl-5 font-normal">Area</th>
                <th className="py-2 text-right font-normal"><RegionTag code={sel.code} selected /></th>
                {peers.map((p) => (
                  <th key={p.code} className="py-2 text-right font-normal"><RegionTag code={p.code} /></th>
                ))}
                <th className="py-2 text-right font-normal">Average</th>
                <th className="py-2 text-right font-normal">Gap vs average</th>
                {peers.length > 0 && <th className="py-2 pr-5 text-right font-normal">Gap vs peers</th>}
              </tr>
            </thead>
            <tbody className="font-mono">
              {tableRows.map((r) => (
                <tr key={r.label} className="border-b border-line last:border-0 hover:bg-raised/60">
                  <td className="py-2 pl-5 font-sans text-ink">{r.label}</td>
                  <td className="num py-2 text-right text-ink">{fmt(r.selected)}</td>
                  {r.peerVals.map((v, i) => (
                    <td key={i} className="num py-2 text-right text-ink-2">{fmt(v)}</td>
                  ))}
                  <td className="num py-2 text-right text-ink-2">{fmt(r.avg)}</td>
                  <td className={cx('py-2 text-right', peers.length === 0 && 'pr-5')}><Delta quiet value={r.gapAvg} /></td>
                  {r.gapPeers != null && <td className="py-2 pr-5 text-right"><Delta quiet value={r.gapPeers} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}
