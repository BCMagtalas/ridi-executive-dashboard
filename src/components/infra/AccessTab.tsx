import { useMemo, useState } from 'react'
import { Crosshair } from 'lucide-react'
import { Button, Reading, Segmented, Select } from '../ui'
import { cx } from '../../lib/cx'
import type { Dashboard } from '../../lib/state'
import { HazardTags } from './HazardCheck'
import { ACCESS_TARGETS, RURAL_DENSITY, equity, fmtDist, fmtPeople as people, gaps, ruralAccess, summarise, thresholdsFor, type Access, type Measure, type Site } from '../../lib/access'

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const count = (n: number) => WORDS[n] ?? String(n)
/** Where a region stands, counted from the nearer end: "Only two of 18 regions leave out a larger share." */
function standing(rank: number, n: number) {
  if (n < 2) return ''
  const worse = rank <= n / 2
  const k = worse ? rank - 1 : n - rank
  const more = worse ? 'larger' : 'smaller'
  if (k === 0) return `No region in the comparison leaves out a ${more} share.`
  const lead = `${worse ? 'Only ' : ''}${count(k)} of ${n} regions`
  return `${lead.charAt(0).toUpperCase()}${lead.slice(1)} ${k === 1 ? 'leaves' : 'leave'} out a ${more} share.`
}
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`

function SubHead({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="mt-1 flex items-baseline justify-between gap-2 border-b border-line pb-1">
      <h3 className="text-[12px] font-[550] text-ink">{children}</h3>
      {hint && <span className="text-[11.5px] text-muted">{hint}</span>}
    </div>
  )
}

/** Lorenz curve: share of people (nearest first) against share of total distance */
function Lorenz({ curve, gini }: { curve: [number, number][]; gini: number }) {
  const S = 104
  const path = curve.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * S).toFixed(1)},${(S - y * S).toFixed(1)}`).join('')
  return (
    <svg width={S + 8} height={S + 8} viewBox={`-4 -4 ${S + 8} ${S + 8}`} role="img" aria-label={`Lorenz curve of distance, Gini ${gini.toFixed(2)}`} className="shrink-0">
      <rect x={0} y={0} width={S} height={S} fill="none" stroke="var(--color-line-strong)" />
      <line x1={0} y1={S} x2={S} y2={0} stroke="var(--color-line-strong)" strokeDasharray="3 3" />
      <path d={`${path}L${S},${S}Z`} fill="var(--color-accent-soft)" />
      <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinejoin="round" />
    </svg>
  )
}

/** Who lives far from a kind of facility, where, and how evenly distance is shared */
export function AccessTab({
  d,
  setRegion,
  targetId,
  setTargetId,
  threshold,
  setThreshold,
  measure,
  setMeasure,
  access,
  onZoom,
  suggestion,
  onSuggest,
  onAdopt,
}: {
  d: Dashboard
  setRegion: (c: string) => void
  targetId: string
  setTargetId: (id: string) => void
  threshold: number
  setThreshold: (km: number) => void
  measure: Measure
  setMeasure: (m: Measure) => void
  access: Access | null
  onZoom: (lon: number, lat: number) => void
  /** current site suggestion, null when none or stale */
  suggestion: { sites: Site[]; beyond: number; k: number } | null
  onSuggest: (k: number) => void
  onAdopt: () => void
}) {
  const [k, setK] = useState<'1' | '3' | '5' | '10'>('3')
  const [finding, setFinding] = useState(false)
  const sel = d.selected.code
  const codes = d.rows.map((r) => r.code)
  const [scope, setScope] = useState<'region' | 'set'>('region')
  const ready = access && access.target.id === targetId && access.measure === measure ? access : null
  const fmt = (v: number) => fmtDist(v, measure)
  const T = fmt(threshold)
  const rai = useMemo(() => (ready?.target.road ? { mine: ruralAccess(ready, sel), all: ruralAccess(ready, null) } : null), [ready, sel])
  const sum = useMemo(() => (ready ? summarise(ready, threshold) : null), [ready, threshold])
  const eq = useMemo(() => (ready ? equity(ready, sel) : null), [ready, sel])
  const top = useMemo(() => (ready ? gaps(ready, threshold, scope === 'region' ? sel : null, 6).filter((g) => scope === 'region' || codes.includes(g.region)) : []), [ready, threshold, sel, scope, codes])
  const target = ACCESS_TARGETS.find((t) => t.id === targetId)!

  const mine = sum?.regions.find((r) => r.code === sel)
  const rows = sum ? sum.regions.filter((r) => codes.includes(r.code)).sort((a, b) => b.share - a.share) : []
  const maxShare = Math.max(0.0001, ...rows.map((r) => r.share))
  const rank = rows.findIndex((r) => r.code === sel) + 1

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_118px] gap-2">
        <Select label="To" value={targetId} onChange={setTargetId} options={ACCESS_TARGETS.map((t) => ({ value: t.id, label: t.label }))} className="w-full" />
        <Select label="Within" value={threshold} onChange={setThreshold} options={thresholdsFor(measure).map((k) => ({ value: k, label: fmtDist(k, measure) }))} className="w-full" />
      </div>
      {target.min ? (
        <Segmented<Measure>
          label="Measure access by"
          value={measure}
          onChange={setMeasure}
          options={[
            { value: 'min', label: 'Travel time' },
            { value: 'km', label: 'Straight line' },
          ]}
        />
      ) : null}
      <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
        {!sum || !mine || !eq ? (
          <p className="py-6 text-center text-[12.5px] text-muted">{measure === 'min' ? 'Loading travel times for 56,842 grid cells…' : 'Measuring distance from 56,842 grid cells…'}</p>
        ) : (
          <>
            <Reading className="text-[13px] leading-5">
              {measure === 'min' ? (
                <>
                  <b>{people(mine.beyond)}</b> people in {sel} ({pct(mine.share)}) live more than {T} by road and ferry from {target.short}, against {pct(sum.national.share)} nationally. The average resident is {fmt(mine.mean)} away
                  {mine.noRoute >= 50 ? <>, and {people(mine.noRoute)} have no mapped road or ferry route to one</> : null}. {standing(rank, rows.length)}
                </>
              ) : (
                <>
                  <b>{people(mine.beyond)}</b> people in {sel} ({pct(mine.share)}) live more than {T} in a straight line from {target.short}, against {pct(sum.national.share)} nationally. The average resident is {fmt(mine.mean)}{' '}
                  away. {standing(rank, rows.length)}
                </>
              )}
            </Reading>

            {rai && (
              <div className="rounded-md bg-raised px-2.5 py-2 text-[12.5px] leading-[19px] text-ink-2">
                <p className="text-[12px] font-[550] text-ink">Rural Access Index (SDG 9.1.1)</p>
                <p>
                  <b className="num text-ink">{pct(rai.mine.index)}</b> of rural people in {sel} live within 2 km of an all-season road, against <b className="num text-ink">{pct(rai.all.index)}</b> nationally; {people(rai.mine.rural - rai.mine.near)}{' '}
                  rural people in {sel} do not.
                </p>
                <p className="mt-0.5 text-[11.5px] leading-4 text-muted">
                  Rural is a grid cell under {RURAL_DENSITY} people per km². All-season roads are every mapped road but tracks; OpenStreetMap does not record surface condition, so the index runs high.
                </p>
              </div>
            )}

            <div>
              <SubHead hint={`share beyond ${T}`}>By region</SubHead>
              <ul className="mt-1 space-y-px">
                {rows.map((r) => (
                  <li key={r.code}>
                    <button
                      type="button"
                      onClick={() => setRegion(r.code)}
                      title={`${r.code}: ${people(r.beyond)} of ${people(r.people)} people beyond ${T}; average ${fmt(r.mean)}`}
                      className={cx('grid w-full grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 rounded px-1 text-left text-[11.5px] leading-[17px] hover:bg-raised', r.code === sel ? 'font-[550] text-ink' : 'text-ink-2')}
                    >
                      <span>{r.code}</span>
                      <span className="h-[7px] rounded-r-[3px] bg-raised">
                        <span className="block h-full rounded-r-[3px]" style={{ width: `${(r.share / maxShare) * 100}%`, background: r.code === sel ? 'var(--color-accent)' : '#a7a7b0' }} />
                      </span>
                      <span className="num text-right">{pct(r.share)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <SubHead hint={`Gini ${eq.gini.toFixed(2)}`}>How evenly {measure === 'min' ? 'travel time' : 'distance'} falls in {sel}</SubHead>
              <div className="mt-2 flex items-start gap-3">
                <Lorenz curve={eq.curve} gini={eq.gini} />
                <p className="text-[12px] leading-[18px] text-ink-2">
                  The nearest fifth of residents are on average <b className="text-ink">{fmt(eq.nearFifth)}</b> from {target.short}; the farthest fifth, <b className="text-ink">{fmt(eq.farFifth)}</b>. The further the curve sags below the
                  diagonal, the more the {measure === 'min' ? 'travel time' : 'distance'} falls on a few.
                </p>
              </div>
            </div>

            <div>
              <SubHead
                hint={
                  <span className="inline-flex gap-2">
                    {(['region', 'set'] as const).map((s) => (
                      <button key={s} type="button" onClick={() => setScope(s)} className={cx('hover:text-ink', scope === s ? 'font-[550] text-ink' : 'text-muted')}>
                        {s === 'region' ? sel : d.set === 'National' ? 'All regions' : d.set}
                      </button>
                    ))}
                  </span>
                }
              >
                Largest gaps
              </SubHead>
              {top.length === 0 ? (
                <p className="mt-1.5 text-[12px] text-muted">Everyone is within {T}.</p>
              ) : (
                <ol className="mt-1">
                  {top.map((g, i) => (
                    <li key={g.key} className="flex items-center gap-2 border-b border-line py-1 text-[12px] last:border-0">
                      <span className="num w-3 text-muted">{i + 1}</span>
                      <span className="min-w-0 flex-1 text-ink-2">
                        <b className="font-[550] text-ink">{people(g.people)}</b> people, {fmt(g.mean)} on average
                        {scope === 'set' && <span className="text-muted"> · {g.region}</span>}
                      </span>
                      <button type="button" onClick={() => onZoom(g.lon, g.lat)} title="Zoom to this gap" aria-label={`Zoom to gap ${i + 1}`} className="text-muted hover:text-ink">
                        <Crosshair size={13} strokeWidth={1.75} />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-1 text-[11.5px] leading-4 text-muted">Underserved people grouped into areas of about 250 km².</p>
            </div>

            {measure === 'min' ? (
              <p className="text-[11.5px] leading-4 text-muted">
                Travel time is by the mapped road network at a set speed for each road class (80 km/h on expressways down to 20 km/h on residential streets and 12 km/h on tracks), with ferries at 20 km/h plus an hour of waiting per crossing,
                and walking at 5 km/h to and from the nearest road. No traffic, road condition or schedules. Cells marked no mapped route are on islands without a mapped ferry route or road to a facility. Site suggestions use
                straight-line distance: switch to Straight line to find sites.
              </p>
            ) : target.road ? (
              <p className="text-[11.5px] leading-4 text-muted">Straight-line distance from each grid cell's centre to the nearest mapped road other than a track, measured every 250 m along the roads.</p>
            ) : target.line ? (
              <p className="text-[11.5px] leading-4 text-muted">
                Distance to the {target.line.minKv > 69 ? `${target.line.minKv} kV and higher` : 'high-voltage'} grid backbone as mapped in OpenStreetMap{target.line.minKv <= 69 ? ' (69 kV and up, plus lines with no voltage tagged)' : ''}. It shows how far
                places are from transmission, not whether households have power: that depends on the local distribution network, which is barely mapped.
              </p>
            ) : (
            <div>
              <SubHead hint="greedy maximal coverage">Where to build next in {sel}</SubHead>
              <div className="mt-2 flex items-center gap-2">
                <Segmented<'1' | '3' | '5' | '10'>
                  label="Number of new sites"
                  value={k}
                  onChange={setK}
                  options={(['1', '3', '5', '10'] as const).map((v) => ({ value: v, label: v === '1' ? '1 site' : v }))}
                />
                <Button
                  variant="secondary"
                  className="h-8 px-2.5 text-[12.5px]"
                  disabled={finding || mine.beyond === 0}
                  onClick={() => {
                    setFinding(true)
                    // Let the button repaint before the search runs
                    setTimeout(() => {
                      onSuggest(Number(k))
                      setFinding(false)
                    }, 30)
                  }}
                >
                  {finding ? 'Finding…' : 'Suggest sites'}
                </Button>
              </div>
              {suggestion && suggestion.sites.length > 0 && (
                <>
                  <Reading className="mt-2 text-[12.5px] leading-[19px]">
                    {suggestion.sites.length === 1 ? 'One new site' : `${count(suggestion.sites.length).replace(/^./, (c) => c.toUpperCase())} new sites`} at the numbered points would bring{' '}
                    <b>{people(suggestion.sites.reduce((s2, x) => s2 + x.people, 0))}</b> people inside {T}, {pct(suggestion.sites.reduce((s2, x) => s2 + x.people, 0) / Math.max(1, suggestion.beyond))} of
                    those now left out in {sel}.
                  </Reading>
                  <ol className="mt-1">
                    {suggestion.sites.map((g, i) => (
                      <li key={`${g.lon},${g.lat}`} className="flex items-center gap-2 border-b border-line py-1 text-[12px] last:border-0">
                        <span className="grid size-4 shrink-0 place-items-center rounded-full bg-ink text-[10px] font-[600] text-white">{i + 1}</span>
                        <span className="min-w-0 flex-1 text-ink-2">
                          <b className="font-[550] text-ink">+{people(g.people)}</b> people
                          <span className="text-muted">
                            {' '}
                            · {g.lat.toFixed(3)}°N, {g.lon.toFixed(3)}°E
                          </span>
                          <HazardTags lon={g.lon} lat={g.lat} />
                        </span>
                        <button type="button" onClick={() => onZoom(g.lon, g.lat)} title="Zoom to this site" aria-label={`Zoom to site ${i + 1}`} className="text-muted hover:text-ink">
                          <Crosshair size={13} strokeWidth={1.75} />
                        </button>
                      </li>
                    ))}
                  </ol>
                  <Button variant="secondary" className="mt-2 h-7 px-2 text-[12px]" onClick={onAdopt}>
                    Add {suggestion.sites.length === 1 ? 'it' : 'them'} to the pipeline as proposals
                  </Button>
                </>
              )}
              {suggestion && suggestion.sites.length === 0 && <p className="mt-2 text-[12px] text-muted">No site reaches anyone left out.</p>}
              <p className="mt-1.5 text-[11.5px] leading-4 text-muted">
                Each site is chosen for the most people it adds after the ones before it. Check land, access roads, ownership and the official hazard maps (HazardHunterPH) before treating a point as a site.
              </p>
            </div>
            )}
          </>
        )}
      </div>
    </>
  )
}
