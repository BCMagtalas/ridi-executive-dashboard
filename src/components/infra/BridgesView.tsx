import { useMemo } from 'react'
import { Segmented, Reading, Stat, StatStrip } from '../ui'
import { cx } from '../../lib/cx'
import type { Dashboard } from '../../lib/state'
import { fmtPeople } from '../../lib/access'
import { BRIDGE_TARGETS, fmtDetour, rankBridges, summariseBridges, type Bridge, type BridgeData, type BridgeTarget } from '../../lib/bridges'

const nf = new Intl.NumberFormat('en-US')
const share = (v: number) => (v > 0 && v < 0.01 ? 'under 1%' : `${Math.round(v * 100)}%`)
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : nf.format(Math.round(n)))

/** Bridges whose closure would cost the most travel time, region against country */
export function BridgesView({
  d,
  setRegion,
  data,
  target,
  setTarget,
  onPick,
}: {
  d: Dashboard
  setRegion: (code: string) => void
  data: BridgeData | null
  target: BridgeTarget
  setTarget: (t: BridgeTarget) => void
  onPick: (b: Bridge) => void
}) {
  const code = d.selected.code
  const noun = BRIDGE_TARGETS.find((t) => t.value === target)!.noun
  const view = useMemo(() => {
    if (!data) return null
    const s = summariseBridges(data, target, code)
    const nat = summariseBridges(data, target, null)
    const top = rankBridges(data, target, code, 12)
    const regions = d.rows
      .map((r) => {
        const x = summariseBridges(data, target, r.code)
        return { code: r.code, cuts: x.cuts, v: x.personHours }
      })
      .sort((a, b) => b.v - a.v)
    return { s, nat, top, regions }
  }, [data, target, code, d.rows])

  if (!data || !view) return <p className="text-[12px] text-muted">Loading the bridges…</p>
  const { s, nat, top, regions } = view
  const cap = data.detourCap
  const first = top[0]?.b
  const maxV = regions[0]?.v || 1

  return (
    <div className="space-y-3">
      <Segmented<BridgeTarget> label="Trips" value={target} onChange={setTarget} options={BRIDGE_TARGETS.map(({ value, label }) => ({ value, label }))} />
      <Reading>
        Of {code}’s <b className="num">{nf.format(s.bridges)}</b> mapped road bridges, <b className="num">{nf.format(s.used)}</b> carry someone’s fastest route to a {noun}.{' '}
        <b className="num">{nf.format(s.cuts)}</b> have no other road or ferry route within {cap / 60} hours, and {nf.format(s.long)} more add an hour or more if closed.
        {first && (
          <>
            {' '}
            The most critical is <b>{first.name ?? 'an unnamed bridge'}</b>: {fmtPeople(first.people[target])} people cross it, and closing it means{' '}
            {first.detour! < 0 ? 'no way round by road or ferry' : `a ${fmtDetour(first.detour, cap)} detour`}.
          </>
        )}
      </Reading>
      <StatStrip cols={3}>
        <Stat label="No way round" value={nf.format(s.cuts)} note={`${nf.format(nat.cuts)} in the country`} />
        <Stat label="Detour 1 h or more" value={nf.format(s.long)} note={`${nf.format(nat.long)} in the country`} />
        <Stat label="Person-hours at stake" value={short(s.personHours)} note={`${share(s.personHours / (nat.personHours || 1))} of the country`} />
      </StatStrip>

      <div>
        <p className="mb-1 text-[13px] text-ink-2">Most critical in {code}</p>
        <table className="w-full table-fixed border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-[11.5px] text-muted">
              <th scope="col" className="pb-1 text-left font-normal">
                Bridge
              </th>
              <th scope="col" className="w-[52px] pb-1 pl-2 text-right font-normal">
                People
              </th>
              <th scope="col" className="w-[96px] pb-1 pl-2 text-right font-normal">
                If closed
              </th>
            </tr>
          </thead>
          <tbody>
            {top.map(({ b }) => (
              <tr key={b.i} onClick={() => onPick(b)} title="Show on the map" className="cursor-pointer border-b border-line text-ink-2 last:border-0 hover:bg-raised">
                <td className="truncate py-1 text-left" title={`${b.name ?? 'Unnamed bridge'}, ${b.m} m, ${b.kind.replace(/_/g, ' ')} road`}>
                  <button type="button" className="text-left" onClick={(e) => (e.stopPropagation(), onPick(b))}>
                    {b.name ?? <span className="text-muted">Unnamed, {b.m} m</span>}
                  </button>
                </td>
                <td className="num py-1 pl-2 text-right">{short(b.people[target])}</td>
                <td className={cx('num py-1 pl-2 text-right whitespace-nowrap', b.detour! < 0 && 'font-[550] text-ink')}>{b.detour! < 0 ? 'No way round' : fmtDetour(b.detour, cap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!top.length && <p className="text-[12px] text-muted">No mapped bridge in {code} carries a fastest route.</p>}
      </div>

      <div>
        <p className="mb-1 text-[13px] text-ink-2">Person-hours at stake, by region</p>
        <ul className="space-y-px">
          {regions.map((r) => (
            <li key={r.code}>
              <button
                type="button"
                onClick={() => setRegion(r.code)}
                title={`${r.cuts} bridges with no way round`}
                className={cx('grid w-full grid-cols-[44px_minmax(0,1fr)_42px] items-center gap-2 rounded px-1 py-[3px] text-left text-[12px] hover:bg-raised', r.code === code ? 'font-[550] text-ink' : 'text-ink-2')}
              >
                <span>{r.code}</span>
                <span className="h-[6px] overflow-hidden rounded-full bg-raised">
                  <span className="block h-full rounded-full bg-[#c75a3c]" style={{ width: `${(r.v / maxV) * 100}%`, opacity: r.code === code ? 1 : 0.55 }} />
                </span>
                <span className="num text-right">{short(r.v)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-[11.5px] leading-[17px] text-muted">
        People are those whose fastest route to the nearest {noun}, by the travel-time model, crosses the bridge. The detour is the quickest way from one end to the
        other with the bridge closed, by road or ferry; it is the most a trip can lose, since some people would go to another {noun} instead. Person-hours multiply
        the two, counting a bridge with no way round at {cap / 60} hours. Only bridges on tertiary roads and above are in the bridges layer, and a missing road or
        ferry in OpenStreetMap makes a bridge look more critical than it is.
      </p>
    </div>
  )
}
