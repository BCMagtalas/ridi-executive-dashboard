import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Select } from '../ui'
import { cx } from '../../lib/cx'
import type { Dashboard } from '../../lib/state'
import { INDEXES, PANEL, REGIONS, mean } from '../../lib/data'
import { accessTarget, computeAccess, fmtPeople, summarise } from '../../lib/access'
import { HAZARDS, exposedShare, regionHazards } from '../../lib/hazards'
import { POWER, RESOURCE, installed, mwPer100k, nationalInstalled, pipelineBy, regionPower, renewableShare } from '../../lib/power'
import { INFRA_LAYERS, NATIONAL_GROWTH, NATIONAL_POP, densityFmt, infraArea, infraTotal, perCapita, regionGrowth, regionPop } from '../../lib/infra'

const ACCESS_ROWS = ['hospitals', 'health', 'schools']
const SHORT: Record<string, string> = { health: 'Health facility' }
type Better = 'high' | 'low' | null
interface Row {
  label: string
  title?: string
  better: Better
  value: (code: string | null) => number
  fmt: (v: number) => string
}

const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`
const totalArea = () => REGIONS.reduce((s, r) => s + infraArea(r.code), 0)

/** The selected region beside two others and the country, on people, index, access and infrastructure per person */
export function CompareTab({ d, others, setOthers }: { d: Dashboard; others: string[]; setOthers: (codes: string[]) => void }) {
  const sel = d.selected.code
  const [shares, setShares] = useState<Record<string, { regions: Record<string, number>; national: number }>>({})
  useEffect(() => {
    let live = true
    Promise.all(ACCESS_ROWS.map(async (id) => [id, summarise(await computeAccess(id), accessTarget(id).km)] as const)).then((rows) => {
      if (live) setShares(Object.fromEntries(rows.map(([id, s]) => [id, { regions: Object.fromEntries(s.regions.map((r) => [r.code, r.share])), national: s.national.share }])))
    })
    return () => {
      live = false
    }
  }, [])

  const yearRows = PANEL.filter((r) => r.year === d.year)
  const groups: { title: ReactNode; rows: Row[] }[] = [
    {
      title: 'People',
      rows: [
        { label: 'Population, 2023', better: null, value: (c) => (c ? regionPop(c) : NATIONAL_POP), fmt: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : fmtPeople(v)) },
        { label: 'Growth a year', better: null, value: (c) => (c ? regionGrowth(c) : NATIONAL_GROWTH), fmt: (v) => `${(v * 100).toFixed(1)}%` },
        { label: 'People per km²', better: null, value: (c) => (c ? regionPop(c) / Math.max(1, infraArea(c)) : NATIONAL_POP / totalArea()), fmt: (v) => Math.round(v).toLocaleString('en-US') },
      ],
    },
    {
      title: `Index, ${d.year}`,
      rows: INDEXES.map((k) => ({
        label: k,
        better: 'high' as const,
        value: (c: string | null) => (c ? (yearRows.find((r) => r.code === c)?.[k] ?? 0) : mean(yearRows.map((r) => r[k]))),
        fmt: (v: number) => v.toFixed(3),
      })),
    },
    {
      title: 'People beyond, straight-line',
      rows: ACCESS_ROWS.map((id) => {
        const t = accessTarget(id)
        return {
          label: `${SHORT[id] ?? t.label}, ${t.km} km`,
          title: `Share of people more than ${t.km} km in a straight line from ${t.short}`,
          better: 'low' as const,
          value: (c: string | null) => (shares[id] ? (c ? (shares[id].regions[c] ?? 0) : shares[id].national) : NaN),
          fmt: (v: number) => (Number.isNaN(v) ? '…' : pct(v)),
        }
      }),
    },
    {
      title: 'Power, DOE lists',
      rows: [
        { label: 'Installed MW per 100k', title: 'Installed generating capacity, grid and off-grid, per 100,000 people', better: 'high' as const, value: (c: string | null) => mwPer100k(c), fmt: (v: number) => Math.round(v).toLocaleString('en-US') },
        { label: 'Renewable share', title: 'Share of installed generating capacity (storage left out) that is renewable', better: 'high' as const, value: (c: string | null) => renewableShare(c ? installed(c) : nationalInstalled()), fmt: pct },
        { label: 'Solar PV, kWh/kWp', title: 'Average yearly PV output over land, Global Solar Atlas', better: 'high' as const, value: (c: string | null) => (c ? (RESOURCE.solar.regions[c]?.mean ?? NaN) : RESOURCE.solar.national.mean), fmt: (v: number) => (Number.isNaN(v) ? '—' : Math.round(v).toLocaleString('en-US')) },
        { label: 'Land with wind ≥ 7 m/s', title: 'Share of land with mean wind speed of 7 m/s or more at 100 m, Global Wind Atlas', better: 'high' as const, value: (c: string | null) => (c ? (RESOURCE.wind.regions[c]?.good ?? NaN) : RESOURCE.wind.national.good), fmt: (v: number) => (Number.isNaN(v) ? '—' : pct(v)) },
        {
          label: 'Committed by 2030, MW/100k',
          title: 'Committed projects with a target operation date by 2030, MW per 100,000 people',
          better: 'high' as const,
          value: (c: string | null) =>
            c ? pipelineBy(regionPower(c).committed, 2030) / (regionPop(c) / 1e5) : Object.keys(POWER.regions).reduce((a, r) => a + pipelineBy(regionPower(r).committed, 2030), 0) / (NATIONAL_POP / 1e5),
          fmt: (v: number) => Math.round(v).toLocaleString('en-US'),
        },
      ],
    },
    {
      title: 'Hazards, people exposed',
      rows: [
        ...HAZARDS.filter((h) => h.id !== 'wind').map((h) => ({
          label: h.label,
          title: `Share of people living ${h.exposed}`,
          better: 'low' as const,
          value: (c: string | null) => exposedShare(c ?? 'PH', h.id),
          fmt: pct,
        })),
        {
          label: 'Typhoon wind, 100-year',
          title: 'Strongest typhoon wind expected once in 100 years, averaged over where people live (STORM, 10-minute sustained)',
          better: 'low' as const,
          value: (c: string | null) => regionHazards(c ?? 'PH').windMean * 3.6,
          fmt: (v: number) => `${Math.round(v)} km/h`,
        },
      ],
    },
    {
      title: 'Per 100,000 people',
      rows: INFRA_LAYERS.map((l) => ({
        label: l.geom === 'line' ? `${l.name}, km` : l.name,
        better: 'high' as const,
        value: (c: string | null) => (c ? perCapita(c, l.id) : (infraTotal(l.id) / NATIONAL_POP) * 1e5),
        fmt: densityFmt,
      })),
    },
  ]

  const cols: (string | null)[] = [sel, ...others, null]
  const regionOptions = REGIONS.filter((r) => r.code !== sel).map((r) => ({ value: r.code, label: `${r.code} · ${r.name}` }))

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {others.map((c, i) => (
          <Select
            key={i}
            label={i === 0 ? 'With' : 'and'}
            value={c}
            onChange={(v) => setOthers(others.map((x, j) => (j === i ? v : x)))}
            options={regionOptions.filter((o) => o.value === c || !others.includes(o.value))}
            className="w-full"
          />
        ))}
      </div>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <table className="w-full table-fixed border-collapse text-[12px]">
          <colgroup>
            <col />
            <col className="w-[52px]" />
            <col className="w-[52px]" />
            <col className="w-[52px]" />
            <col className="w-[52px]" />
          </colgroup>
          <thead className="sticky top-0 z-[1] bg-card">
            <tr className="border-b border-line text-[11.5px]">
              <th className="pb-1 text-left font-normal text-muted" />
              {cols.map((c, i) => (
                <th key={i} scope="col" className={cx('pb-1 text-right', c === sel ? 'font-[550] text-ink' : 'font-normal text-ink-2')}>
                  {c ?? <span className="text-muted">PH</span>}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g, gi) => (
            <tbody key={gi}>
              <tr>
                <th colSpan={5} scope="colgroup" className="pt-2 pb-0.5 text-left text-[11.5px] font-[550] text-ink">
                  {g.title}
                </th>
              </tr>
              {g.rows.map((r) => {
                const vals = cols.map((c) => r.value(c))
                const regional = vals.slice(0, -1).filter((v) => !Number.isNaN(v))
                const best = r.better === 'high' ? Math.max(...regional) : r.better === 'low' ? Math.min(...regional) : NaN
                return (
                  <Fragment key={r.label}>
                    <tr className="border-b border-line">
                      <td className="truncate py-0.5 text-ink-2" title={r.title ?? r.label}>
                        {r.label}
                      </td>
                      {vals.map((v, i) => (
                        <td
                          key={i}
                          className={cx(
                            'num py-0.5 text-right',
                            i === vals.length - 1 ? 'text-muted' : 'text-ink-2',
                            i < vals.length - 1 && r.better && v === best && new Set(regional).size > 1 && 'font-[600] text-ink',
                          )}
                        >
                          {r.fmt(v)}
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                )
              })}
            </tbody>
          ))}
        </table>
        <p className="mt-2 text-[11.5px] leading-4 text-muted">Bold marks the strongest of the three regions on each row. PH is the national figure (the mean of regions for the index).</p>
      </div>
    </>
  )
}
