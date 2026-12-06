import { Reading, Select } from '../ui'
import { cx } from '../../lib/cx'
import { POP_CLASSES } from '../../lib/infraMapStyle'
import type { Dashboard } from '../../lib/state'
import {
  INFRA_GROUPS,
  INFRA_LAYERS,
  NATIONAL_POP,
  POP_YEAR,
  densityFmt,
  infraDensity,
  infraFmt,
  infraRegion,
  infraTotal,
  perCapita,
  regionPop,
  type InfraLayer,
} from '../../lib/infra'

export type Basis = 'people' | 'area'

export function Swatch({ layer }: { layer: InfraLayer }) {
  if (layer.geom === 'line')
    return (
      <span
        aria-hidden
        className="inline-block w-3.5 shrink-0"
        style={{ borderTop: `${Math.max(2, layer.width ?? 1)}px ${layer.dash ? 'dashed' : 'solid'} ${layer.color}` }}
      />
    )
  const s = Math.round(4 + (layer.size ?? 2) * 1.5)
  return (
    <span className="grid w-3.5 shrink-0 place-items-center" aria-hidden>
      <span className="rounded-full ring-1 ring-white" style={{ width: s, height: s, background: layer.color }} />
    </span>
  )
}

const nf = new Intl.NumberFormat('en-US')
const roundTo = (v: number) => (v >= 10000 ? Math.round(v / 1000) * 1000 : Math.round(v / 100) * 100)

/** Layer switches with each layer's count, rate and rank for the selected region */
export function LayersTab({
  d,
  basis,
  visible,
  toggle,
  population,
  setPopulation,
  heat,
  setHeat,
}: {
  d: Dashboard
  basis: Basis
  visible: Record<string, boolean>
  toggle: (ids: string[], on: boolean) => void
  population: boolean
  setPopulation: (on: boolean) => void
  heat: string | null
  setHeat: (id: string | null) => void
}) {
  const sel = d.selected
  const codes = d.rows.map((r) => r.code)
  const n = codes.length
  const metric = (code: string, id: string) => (basis === 'people' ? perCapita(code, id) : infraDensity(code, id))
  // Ties share a rank; a region with none of a layer gets no rank
  const rankOf = (id: string) => {
    const v = metric(sel.code, id)
    return v > 0 ? 1 + codes.filter((c) => metric(c, id) > v).length : 0
  }
  const ranks = INFRA_LAYERS.map((l) => ({ l, rank: rankOf(l.id) })).filter((x) => x.rank > 0)
  const third = Math.max(1, Math.round(n / 3))
  const strong = ranks.filter((x) => x.rank <= third)
  const weak = ranks.filter((x) => x.rank > n - third)
  const list = (xs: typeof ranks) => {
    const names = xs.slice(0, 3).map((x) => x.l.short)
    if (xs.length > 3) names.push(`${xs.length - 3} more`)
    return names.join(', ').replace(/, ([^,]*)$/, ' and $1')
  }
  const pop = regionPop(sel.code)
  const where = d.set === 'National' ? 'all 18 regions' : `the ${n} ${d.set} regions`
  const hospitals = infraRegion(sel.code)?.hospitals ?? 0
  const perHospital = hospitals ? pop / hospitals : 0
  const nationalPerHospital = NATIONAL_POP / Math.max(1, infraTotal('hospitals'))
  const pointLayers = INFRA_LAYERS.filter((l) => l.geom === 'point')

  return (
    <>
      <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-ink">
        <input type="checkbox" checked={population} onChange={(e) => setPopulation(e.target.checked)} className="size-3.5 accent-[var(--color-accent)]" />
        <span aria-hidden className="h-2.5 w-3.5 rounded-[2px]" style={{ background: `linear-gradient(90deg, ${POP_CLASSES[1].color}, ${POP_CLASSES[5].color})` }} />
        Population density
        <span className="ml-auto text-[11.5px] text-muted">Kontur grid, {POP_YEAR}</span>
      </label>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <table className="w-full table-fixed border-collapse text-[12.5px]">
          <colgroup>
            <col />
            <col className="w-[68px]" />
            <col className="w-[66px]" />
            <col className="w-[44px]" />
          </colgroup>
          <thead className="sticky top-0 z-[1] bg-card">
            <tr className="border-b border-line text-[11.5px] text-muted">
              <th scope="col" className="pb-1 text-left font-normal">
                Layer
              </th>
              <th scope="col" className="pb-1 pl-2 text-right font-normal">
                {sel.code}
              </th>
              <th
                scope="col"
                className="pb-1 pl-2 text-right font-normal whitespace-nowrap"
                title={basis === 'people' ? 'Count or length per 100,000 people' : 'Count or length per 1,000 km² of land'}
              >
                {basis === 'people' ? 'Per 100k' : 'Per 1k km²'}
              </th>
              <th scope="col" className="pb-1 pl-2 text-right font-normal">
                Rank
              </th>
            </tr>
          </thead>
          {INFRA_GROUPS.map((g) => {
            const layers = INFRA_LAYERS.filter((l) => l.group === g.id)
            const allOn = layers.every((l) => visible[l.id])
            return (
              <tbody key={g.id}>
                <tr>
                  <th colSpan={4} scope="colgroup" className="pt-1 pb-0 text-left font-normal">
                    <button
                      type="button"
                      onClick={() => toggle(layers.map((l) => l.id), !allOn)}
                      className="inline-flex items-center gap-1.5 text-[12px] font-[550] text-ink transition-colors hover:text-accent"
                      title={allOn ? `Hide all ${g.name.toLowerCase()} layers` : `Show all ${g.name.toLowerCase()} layers`}
                    >
                      <span aria-hidden className="size-2 rounded-[2px]" style={{ background: g.color }} />
                      {g.name}
                    </button>
                  </th>
                </tr>
                {layers.map((l) => {
                  const v = infraRegion(sel.code)?.[l.id] ?? 0
                  const rank = rankOf(l.id)
                  return (
                    <tr key={l.id} className={cx('border-b border-line', visible[l.id] ? 'text-ink-2' : 'text-muted')}>
                      <td className="py-0">
                        <label className="flex min-w-0 cursor-pointer items-center gap-2 leading-5" title={l.desc}>
                          <input
                            type="checkbox"
                            checked={!!visible[l.id]}
                            onChange={(e) => toggle([l.id], e.target.checked)}
                            className="size-3.5 shrink-0 accent-[var(--color-accent)]"
                          />
                          <Swatch layer={l} />
                          <span className={cx('truncate', visible[l.id] && 'text-ink')}>{l.name}</span>
                        </label>
                      </td>
                      <td className="num pl-2 text-right whitespace-nowrap">{infraFmt(l, v)}</td>
                      <td className="num pl-2 text-right whitespace-nowrap">{densityFmt(metric(sel.code, l.id))}</td>
                      <td className="num pl-2 text-right whitespace-nowrap">
                        {rank ? (
                          <>
                            {rank}
                            <span className="text-muted">/{n}</span>
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            )
          })}
        </table>
      </div>
      <Select
        label="Heatmap"
        value={heat ?? ''}
        onChange={(v) => {
          setHeat(v || null)
          if (v) toggle([v], true)
        }}
        options={[{ value: '', label: 'Off, show points' }, ...pointLayers.map((l) => ({ value: l.id, label: l.name }))]}
        className="w-full"
      />
      <Reading className="text-[13px] leading-5">
        {hospitals > 0 && (
          <>
            One hospital for every <b>{nf.format(roundTo(perHospital))}</b> people, against one per {nf.format(roundTo(nationalPerHospital))} nationally.{' '}
          </>
        )}
        {strong.length > 0 && (
          <>
            {basis === 'people' ? 'Per person' : 'By area'}, {sel.code} is in the top third of {where} for <b>{list(strong)}</b>
            {weak.length > 0 ? '; ' : '.'}
          </>
        )}
        {weak.length > 0 && (
          <>
            {strong.length > 0 ? 'bottom third' : `${basis === 'people' ? 'Per person' : 'By area'}, ${sel.code} is in the bottom third of ${where}`} for{' '}
            <b>{list(weak)}</b>.
          </>
        )}
      </Reading>
    </>
  )
}
