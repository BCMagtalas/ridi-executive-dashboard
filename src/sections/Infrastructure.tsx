import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { Dashboard } from '../lib/state'
import { InfraMap } from '../components/InfraMap'
import { Figure } from '../components/Figure'
import { Panel, Reading } from '../components/ui'
import { cx } from '../lib/cx'
import { GEOLIBRE_URL, INFRA_GROUPS, INFRA_LAYERS, densityFmt, extractLabel, infraArea, infraDensity, infraFmt, infraRegion, type InfraLayer } from '../lib/infra'

function Swatch({ layer }: { layer: InfraLayer }) {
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

export function Infrastructure({ d, setRegion }: { d: Dashboard; setRegion: (c: string) => void }) {
  const [visible, setVisible] = useState<Record<string, boolean>>(() => Object.fromEntries(INFRA_LAYERS.map((l) => [l.id, l.on])))
  const toggle = (ids: string[], on: boolean) => setVisible((v) => ({ ...v, ...Object.fromEntries(ids.map((id) => [id, on])) }))

  const sel = d.selected
  const codes = d.rows.map((r) => r.code)
  const n = codes.length
  // Ties share a rank; a region with none of a layer gets no rank
  const rankOf = (id: string) => {
    const v = infraDensity(sel.code, id)
    return v > 0 ? 1 + codes.filter((c) => infraDensity(c, id) > v).length : 0
  }
  const ranks = INFRA_LAYERS.map((l) => ({ l, rank: rankOf(l.id) })).filter((x) => x.rank > 0)
  const strong = ranks.filter((x) => x.rank <= Math.max(1, Math.round(n / 3)))
  const weak = ranks.filter((x) => x.rank > n - Math.max(1, Math.round(n / 3)))
  const list = (xs: typeof ranks) => {
    const names = xs.slice(0, 3).map((x) => x.l.short)
    if (xs.length > 3) names.push(`${xs.length - 3} more`)
    return names.join(', ').replace(/, ([^,]*)$/, ' and $1')
  }
  const area = infraArea(sel.code)
  const where = d.set === 'National' ? 'all 18 regions' : `the ${n} ${d.set} regions`

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_380px]">
      <Figure
        label="Map 1"
        title={`Infrastructure in OpenStreetMap, ${extractLabel().replace(/^\d+ /, '')}`}
        subtitle={`${sel.name} outlined. Switch layers on in the table; hover a feature for its name.`}
        controls={
          <a
            href={GEOLIBRE_URL}
            target="_blank"
            rel="noreferrer"
            title="Open these layers in GeoLibre, a free browser GIS, to filter, measure and analyse them"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-[500] text-ink-2 shadow-card transition-colors duration-150 hover:bg-raised hover:text-ink"
          >
            Open in GeoLibre <ExternalLink size={13} strokeWidth={1.75} aria-hidden />
          </a>
        }
        notes="Shows what volunteers have mapped, not an official inventory; coverage differs by region, so a gap can mean unmapped as well as absent. Mapped areas are drawn at an inside point. Regions outside the comparison set are greyed."
        source={`© OpenStreetMap contributors (ODbL), extract of ${extractLabel()} from download.openstreetmap.fr; basemap OpenFreeMap, © OpenMapTiles. Boundaries: philippines-json-maps (MIT).`}
        bodyClassName="h-[440px] lg:h-auto"
        vector={false}
      >
        <InfraMap visible={visible} selected={sel.code} inSet={codes} onSelect={setRegion} />
      </Figure>

      <Panel
        title={`${sel.code} infrastructure`}
        description={`${sel.name}, ${nf.format(area)} km² of land. Rank is by density among ${where}.`}
        className="flex min-h-0 flex-col"
        bodyClassName="flex min-h-0 flex-1 flex-col gap-3 pt-3"
      >
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <table className="w-full table-fixed border-collapse text-[12.5px]">
            <colgroup>
              <col />
              <col className="w-[68px]" />
              <col className="w-[66px]" />
              <col className="w-[44px]" />
            </colgroup>
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-line text-[11.5px] text-muted">
                <th scope="col" className="pb-1 text-left font-normal">
                  Layer
                </th>
                <th scope="col" className="pb-1 pl-2 text-right font-normal">
                  {sel.code}
                </th>
                <th scope="col" className="pb-1 pl-2 text-right font-normal whitespace-nowrap" title="Count or length per 1,000 km² of land">
                  Per 1k km²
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
                        <td className="num pl-2 text-right whitespace-nowrap">{densityFmt(infraDensity(sel.code, l.id))}</td>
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
        <Reading className="text-[13px] leading-5">
          {strong.length > 0 && (
            <>
              By density, {sel.code} is in the top third for <b>{list(strong)}</b>
              .{' '}
            </>
          )}
          {weak.length > 0 && (
            <>
              It is in the bottom third for <b>{list(weak)}</b>
              .
            </>
          )}
          {!strong.length && !weak.length && <>By density, {sel.code} sits in the middle third on every layer.</>}
        </Reading>
      </Panel>
    </div>
  )
}
