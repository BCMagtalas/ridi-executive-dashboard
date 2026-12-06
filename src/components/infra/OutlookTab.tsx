import { useMemo, useState, type ReactNode } from 'react'
import { Reading, Segmented, Select } from '../ui'
import { cx } from '../../lib/cx'
import type { Dashboard } from '../../lib/state'
import { INDEXES, PANEL, YEARS, mean, seriesFor, type IndexKey } from '../../lib/data'
import { fmtPeople, targetNoun, type Access } from '../../lib/access'
import { INFRA_LAYERS, POP_YEAR, regionGrowth, regionPop } from '../../lib/infra'
import { accessTimeline, facilitiesNeeded, popAt, trend, type PaceMode } from '../../lib/outlook'
import type { Impact, Project } from '../../lib/projects'

const nf = new Intl.NumberFormat('en-US')
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`
const HORIZON = 2030
const PACE_LAYERS = ['hospitals', 'health_centres', 'schools', 'universities']

function SubHead({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mt-1 flex items-baseline justify-between gap-2 border-b border-line pb-1">
      <h3 className="text-[12px] font-[550] text-ink">{children}</h3>
      {hint && <span className="text-[11.5px] text-muted">{hint}</span>}
    </div>
  )
}

/** Index history, the national mean, and the region's trend to 2030 with its 90% band */
function TrendChart({ code, index }: { code: string; index: IndexKey }) {
  const [hover, setHover] = useState<number | null>(null)
  const years = [...YEARS] as number[]
  const own = seriesFor(code).map((r) => r[index])
  const nat = years.map((y) => mean(PANEL.filter((r) => r.year === y).map((r) => r[index])))
  const t = trend(years, own, HORIZON)
  const tn = trend(years, nat, HORIZON)
  const all = [...own, ...nat, ...t.path.flatMap((p) => [p.lo, p.hi]), ...tn.path.map((p) => p.fit)]
  const lo = Math.floor(Math.min(...all) * 20) / 20
  const hi = Math.ceil(Math.max(...all) * 20) / 20
  const W = 336
  const H = 150
  const L = 30
  const R = W - 44
  const T = 10
  const B = H - 20
  const x = (yr: number) => L + ((yr - years[0]) / (HORIZON - years[0])) * (R - L)
  const y = (v: number) => B - ((v - lo) / (hi - lo || 1)) * (B - T)
  const line = (pts: [number, number][]) => pts.map(([a, b], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)},${y(b).toFixed(1)}`).join('')
  const band = `${line(t.path.map((p) => [p.year, p.hi]))}L${t.path
    .slice()
    .reverse()
    .map((p) => `${x(p.year).toFixed(1)},${y(p.lo).toFixed(1)}`)
    .join('L')}Z`
  const step = hi - lo > 0.3 ? 0.1 : 0.05
  const ticks: number[] = []
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100)
  const allYears = Array.from({ length: HORIZON - years[0] + 1 }, (_, i) => years[0] + i)
  const valueAt = (yr: number) => {
    const i = years.indexOf(yr)
    if (i >= 0) return { own: own[i], nat: nat[i], band: null as null | [number, number] }
    const p = t.path.find((q) => q.year === yr)!
    return { own: p.fit, nat: tn.path.find((q) => q.year === yr)!.fit, band: [p.lo, p.hi] as [number, number] }
  }
  const hv = hover !== null ? valueAt(hover) : null
  const end = t.path[t.path.length - 1]
  const endN = tn.path[tn.path.length - 1]
  return (
    <div className="relative">
      <svg
        width="100%"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${index} for ${code}, 2020 to 2025 and trend to ${HORIZON}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const px = ((e.clientX - r.left) / r.width) * W
          let best = allYears[0]
          for (const yr of allYears) if (Math.abs(x(yr) - px) < Math.abs(x(best) - px)) best = yr
          setHover(best)
        }}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={R} y1={y(v)} y2={y(v)} stroke="var(--color-line)" />
            <text x={L - 6} y={y(v)} textAnchor="end" dominantBaseline="central" fontSize={10.5} fill="var(--color-muted)">
              {v.toFixed(2)}
            </text>
          </g>
        ))}
        {[years[0], years[years.length - 1], HORIZON].map((yr) => (
          <text key={yr} x={x(yr)} y={H - 5} textAnchor="middle" fontSize={10.5} fill="var(--color-muted)">
            {yr}
          </text>
        ))}
        <line x1={x(years[years.length - 1])} x2={x(years[years.length - 1])} y1={T} y2={B} stroke="var(--color-line-strong)" strokeDasharray="2 3" />
        <path d={band} fill="var(--color-accent-soft)" />
        <path d={line(years.map((yr, i) => [yr, nat[i]]))} fill="none" stroke="#a7a7b0" strokeWidth={2} />
        <path d={line(tn.path.map((p) => [p.year, p.fit]))} fill="none" stroke="#a7a7b0" strokeWidth={2} strokeDasharray="4 3" />
        <path d={line(years.map((yr, i) => [yr, own[i]]))} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinejoin="round" />
        <path d={line(t.path.map((p) => [p.year, p.fit]))} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeDasharray="4 3" />
        <text x={R + 6} y={y(end.fit)} dominantBaseline="central" fontSize={11} fontWeight={600} fill="var(--color-ink)">
          {code}
        </text>
        <text x={R + 6} y={y(endN.fit) + (Math.abs(y(endN.fit) - y(end.fit)) < 13 ? (y(endN.fit) > y(end.fit) ? 8 : -8) : 0)} dominantBaseline="central" fontSize={11} fill="var(--color-ink-2)">
          PH
        </text>
        {hover !== null && hv && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={B} stroke="var(--color-ink-2)" strokeWidth={1} />
            <circle cx={x(hover)} cy={y(hv.own)} r={3.5} fill="var(--color-accent)" stroke="#fff" strokeWidth={1.5} />
            <circle cx={x(hover)} cy={y(hv.nat)} r={3.5} fill="#a7a7b0" stroke="#fff" strokeWidth={1.5} />
          </>
        )}
      </svg>
      {hover !== null && hv && (
        <div
          className="pointer-events-none absolute top-0 rounded-md bg-card px-2 py-1 text-[11.5px] leading-4 shadow-pop"
          style={{ left: `${(x(hover) / W) * 100 > 55 ? (x(hover) / W) * 100 - 48 : (x(hover) / W) * 100 + 3}%` }}
        >
          <p className="font-[550] text-ink">
            {hover}
            {hv.band ? ', trend' : ''}
          </p>
          <p className="num text-ink-2">
            {code} {hv.own.toFixed(3)}
            {hv.band ? ` (${hv.band[0].toFixed(2)}–${hv.band[1].toFixed(2)})` : ''}
          </p>
          <p className="num text-ink-2">National mean {hv.nat.toFixed(3)}</p>
        </div>
      )}
    </div>
  )
}

/** Population, facilities and index carried forward, and access as the pipeline opens */
export function OutlookTab({
  d,
  access,
  threshold,
  pipeline,
  impacts,
}: {
  d: Dashboard
  access: Access | null
  threshold: number
  pipeline: Project[]
  impacts: Map<string, Impact | null>
}) {
  const sel = d.selected.code
  const [mode, setMode] = useState<PaceMode>('hold')
  const [index, setIndex] = useState<IndexKey>('RIDI')
  const g = regionGrowth(sel)
  const p30 = popAt(sel, 2030)
  const p35 = popAt(sel, 2035)
  const timeline = useMemo(() => (access ? accessTimeline(access, threshold, sel, pipeline, impacts) : null), [access, threshold, sel, pipeline, impacts])
  const own = seriesFor(sel).map((r) => r[index])
  const t = trend([...YEARS], own, HORIZON)
  const end = t.path[t.path.length - 1]
  const natEnd = trend(
    [...YEARS],
    YEARS.map((y) => mean(PANEL.filter((r) => r.year === y).map((r) => r[index]))),
    HORIZON,
  ).path.at(-1)!

  return (
    <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1 pb-1">
      <div>
        <SubHead hint={`${(g * 100).toFixed(1)}% a year`}>People</SubHead>
        <Reading className="mt-1.5 text-[13px] leading-5">
          At its 2022–2025 growth rate, {sel} goes from <b>{fmtPeople(regionPop(sel))}</b> people in {POP_YEAR} to <b>{fmtPeople(p30)}</b> by 2030 and <b>{fmtPeople(p35)}</b> by 2035,{' '}
          <b>{fmtPeople(p35 - regionPop(sel))}</b> more to serve.
        </Reading>
      </div>

      <div>
        <SubHead
          hint={
            <Segmented<PaceMode>
              label="Ratio to meet"
              value={mode}
              onChange={setMode}
              className="h-7 [&_button]:px-2 [&_button]:text-[11.5px]"
              options={[
                { value: 'hold', label: "Today's" },
                { value: 'national', label: 'National' },
              ]}
            />
          }
        >
          Facilities to keep pace
        </SubHead>
        <table className="mt-1 w-full table-fixed text-[12px]">
          <colgroup>
            <col />
            <col className="w-[52px]" />
            <col className="w-[52px]" />
            <col className="w-[52px]" />
            <col className="w-[58px]" />
          </colgroup>
          <thead>
            <tr className="text-[11px] text-muted">
              <th className="pb-0.5 text-left font-normal" />
              <th className="pb-0.5 text-right font-normal">Now</th>
              <th className="pb-0.5 text-right font-normal">+ 2030</th>
              <th className="pb-0.5 text-right font-normal">+ 2035</th>
              <th className="pb-0.5 text-right font-normal" title="Pipeline projects of this kind in the region">
                Pipeline
              </th>
            </tr>
          </thead>
          <tbody>
            {PACE_LAYERS.map((id) => {
              const L = INFRA_LAYERS.find((l) => l.id === id)!
              const a = facilitiesNeeded(sel, id, 2030, mode)
              const b = facilitiesNeeded(sel, id, 2035, mode)
              const inPipe = pipeline.filter((p) => p.kind === id && impacts.get(p.id)?.region === sel).length
              return (
                <tr key={id} className="border-t border-line text-ink-2">
                  <td className="truncate py-0.5 text-ink">{L.name}</td>
                  <td className="num text-right">{nf.format(a.now)}</td>
                  <td className="num text-right">{a.need ? nf.format(a.need) : '—'}</td>
                  <td className="num text-right">{b.need ? nf.format(b.need) : '—'}</td>
                  <td className={cx('num text-right', inPipe && inPipe >= b.need && b.need > 0 ? 'font-[550] text-ink' : '')}>{inPipe || '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="mt-1 text-[11.5px] leading-4 text-muted">
          {mode === 'hold' ? "Extra facilities to keep today's people per facility as the region grows." : 'Extra facilities to reach the national people per facility, from mapped counts.'} A count, not a capacity:
          facility size and beds are not in the data.
        </p>
      </div>

      <div>
        <SubHead hint={`beyond ${threshold} km`}>Access as the pipeline opens</SubHead>
        {!timeline ? (
          <p className="mt-1.5 text-[12px] text-muted">Measuring…</p>
        ) : timeline.steps.length === 0 ? (
          <p className="mt-1.5 text-[12.5px] leading-[19px] text-ink-2">
            Today <b className="text-ink">{pct(timeline.now.share)}</b> of {sel} lives beyond {threshold} km of {access!.target.short}.{' '}
            {access!.target.line
              ? 'Planned transmission lines are not counted here; the Projects tab gives each line’s corridor population.'
              : `No ${targetNoun(access!.target)} projects in the pipeline yet: add them on the Projects tab, or from suggested sites on the Access tab.`}
          </p>
        ) : (
          <ol className="mt-1">
            {[timeline.now, ...timeline.steps].map((m, i) => (
              <li key={i} className="grid grid-cols-[64px_minmax(0,1fr)_44px] items-center gap-2 border-b border-line py-1 text-[12px] last:border-0">
                <span className="text-ink-2">{i === 0 ? 'Today' : m.year ? `By ${m.year}` : 'Undated'}</span>
                <span className="h-[7px] rounded-r-[3px] bg-raised">
                  <span className="block h-full rounded-r-[3px]" style={{ width: `${(m.share / Math.max(0.0001, timeline.now.share)) * 100}%`, background: i === 0 ? '#a7a7b0' : 'var(--color-accent)' }} />
                </span>
                <span className="num text-right text-ink" title={`${fmtPeople(m.beyond)} people beyond ${threshold} km`}>
                  {pct(m.share)}
                </span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-1 text-[11.5px] leading-4 text-muted">Share of people beyond the threshold set on the Access tab as {access ? targetNoun(access.target) : 'facility'} projects open, at {POP_YEAR} population.</p>
      </div>

      <div>
        <SubHead hint={<Select<IndexKey> label="Index" hideLabel value={index} onChange={setIndex} options={INDEXES.map((k) => ({ value: k, label: k }))} className="h-7 text-[12px]" />}>
          Index trend
        </SubHead>
        <TrendChart code={sel} index={index} />
        <Reading className="text-[12.5px] leading-[19px]">
          On its 2020–2025 trend, {sel}&rsquo;s {index} reaches <b>{end.fit.toFixed(2)}</b> by {HORIZON} (90% range {end.lo.toFixed(2)}–{end.hi.toFixed(2)}), against {natEnd.fit.toFixed(2)} for the national mean. A
          straight line through six points: a direction, not a forecast.
        </Reading>
      </div>
    </div>
  )
}
