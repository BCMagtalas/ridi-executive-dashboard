import { useState } from 'react'
import { SECTORS, type SectorKey } from '../../lib/data'
import { SERIES_LIGHTS, SERIES_YEARS, seriesOf, seriesYear, type SectorChoice } from '../../lib/sectorAccess'

const W = 320
const H = 132
const L = 30
const R = W - 34
const T = 10
const B = H - 20
const s100 = (v: number | null) => (v === null ? '—' : String(Math.round(v * 100)))

/** The chosen access score, end of 2021 to 2025: the selected region against the country */
export function SectorTrend({ code, name, sector }: { code: string | null; name: string; sector: SectorChoice }) {
  const [hover, setHover] = useState<number | null>(null)
  if (SERIES_YEARS.length < 2) return null
  const own = seriesOf(code, sector)
  const nat = seriesOf(null, sector)
  const vals = [...own, ...nat].map((p) => p.v).filter((v): v is number => v !== null)
  const lo = Math.max(0, Math.floor((Math.min(...vals) * 100 - 3) / 5) * 5)
  const hi = Math.min(100, Math.ceil((Math.max(...vals) * 100 + 3) / 5) * 5)
  const y0 = SERIES_YEARS[0]
  const y1 = SERIES_YEARS[SERIES_YEARS.length - 1]
  const x = (yr: number) => L + ((yr - y0) / (y1 - y0)) * (R - L)
  const y = (v: number) => B - ((v * 100 - lo) / (hi - lo)) * (B - T)
  const line = (pts: { year: number; v: number | null }[]) =>
    pts
      .filter((p) => p.v !== null)
      .map((p, i) => `${i ? 'L' : 'M'}${x(p.year).toFixed(1)},${y(p.v!).toFixed(1)}`)
      .join('')
  const step = hi - lo > 30 ? 10 : 5
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step)
  const first = own[0].v
  const last = own[own.length - 1].v
  const change = first !== null && last !== null ? Math.round((last - first) * 100) : null
  const natChange = nat[0].v !== null && nat[nat.length - 1].v !== null ? Math.round((nat[nat.length - 1].v! - nat[0].v!) * 100) : null
  const label = sector === 'overall' ? 'all seven sectors' : SECTORS.find((s) => s.key === sector)!.name.toLowerCase()
  const hv = hover === null ? null : { own: own.find((p) => p.year === hover)!.v, nat: nat.find((p) => p.year === hover)!.v }
  const endOwn = last ?? 0
  const endNat = nat[nat.length - 1].v ?? 0
  const sign = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

  return (
    <div>
      <div className="mt-1 flex items-baseline justify-between gap-2 border-b border-line pb-1">
        <h3 className="text-[12px] font-[550] text-ink">
          {y0} to {y1}, {label}
        </h3>
        <span className="text-[11.5px] text-muted">end of each year</span>
      </div>
      <p className="mt-1 text-[12px] leading-4 text-ink-2">
        {name} {change === null ? '' : change === 0 ? 'held level' : <>moved <b className="num">{sign(change)}</b> points</>} since {y0}
        {code && natChange !== null && <>, the country {natChange === 0 ? 'held level' : <span className="num">{sign(natChange)}</span>}</>}.
      </p>
      <svg
        width="100%"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Access score for ${label}, ${name} and the Philippines, ${y0} to ${y1}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const px = ((e.clientX - r.left) / r.width) * W
          let best = y0
          for (const yr of SERIES_YEARS) if (Math.abs(x(yr) - px) < Math.abs(x(best) - px)) best = yr
          setHover(best)
        }}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={R} y1={y(v / 100)} y2={y(v / 100)} stroke="var(--color-line)" />
            <text x={L - 6} y={y(v / 100)} textAnchor="end" dominantBaseline="central" fontSize={10.5} fill="var(--color-muted)">
              {v}
            </text>
          </g>
        ))}
        {SERIES_YEARS.map((yr) => (
          <text key={yr} x={x(yr)} y={H - 5} textAnchor="middle" fontSize={10.5} fill={yr === hover ? 'var(--color-ink)' : 'var(--color-muted)'}>
            {yr}
          </text>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={B} stroke="var(--color-line-strong)" />}
        {code && <path d={line(nat)} fill="none" stroke="#a2a8b1" strokeWidth={2} strokeLinejoin="round" />}
        <path d={line(own)} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinejoin="round" />
        {own.map((p) => p.v !== null && <circle key={p.year} cx={x(p.year)} cy={y(p.v)} r={p.year === hover ? 4 : 2.5} fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth={1.5} />)}
        <text x={R + 6} y={y(endOwn)} dominantBaseline="central" fontSize={11} fontWeight={600} fill="var(--color-ink)">
          {code ?? 'PH'}
        </text>
        {code && (
          <text x={R + 6} y={y(endNat) + (Math.abs(y(endNat) - y(endOwn)) < 13 ? (y(endNat) > y(endOwn) ? 8 : -8) : 0)} dominantBaseline="central" fontSize={11} fill="var(--color-ink-2)">
            PH
          </text>
        )}
      </svg>
      <p className="h-4 text-[11.5px] text-muted">
        {hover !== null && hv ? (
          <>
            {hover}: {code ?? 'PH'} <b className="num text-ink">{s100(hv.own)}</b>
            {code && (
              <>
                , PH <span className="num">{s100(hv.nat)}</span>
              </>
            )}
            {' · '}map of {seriesYear(hover).osm}
          </>
        ) : (
          'Hover a year for its scores.'
        )}
      </p>
    </div>
  )
}

/** Each sector's score in the first and last years of the series, and the change */
export function sectorChanges(code: string | null) {
  return SECTORS.map((s) => {
    const p = seriesOf(code, s.key as SectorKey)
    const a = p[0]?.v ?? null
    const b = p[p.length - 1]?.v ?? null
    return { key: s.key as SectorKey, name: s.name, first: a, last: b, change: a !== null && b !== null ? Math.round((b - a) * 100) : null }
  })
}
export { SERIES_LIGHTS }
