import { useState } from 'react'
import { MiniTable, Reading, Select } from '../ui'
import { cx } from '../../lib/cx'
import { SECTORS, type SectorKey } from '../../lib/data'
import type { Dashboard } from '../../lib/state'
import { fmtPeople } from '../../lib/access'
import { SECTOR_ACCESS, indicatorsOf, sectorAccessProvinces, sectorAccessRegion, type SectorChoice } from '../../lib/sectorAccess'

const METHOD_URL = 'https://github.com/BCMagtalas/ridi-executive-dashboard/blob/main/docs/access-methods.md'
const score = (v: number | null) => (v === null ? '—' : String(Math.round(v * 100)))
const pct = (v: number | null) => (v === null ? 'not measured' : `${Math.round(v * 100)}%`)
const sectorName = (k: SectorKey) => SECTORS.find((s) => s.key === k)!.name

function Bar({ v, nat, on }: { v: number | null; nat: number | null; on: boolean }) {
  return (
    <span className="relative block h-[7px] w-full rounded-r-[3px] bg-raised">
      {v !== null && <span className="block h-full rounded-r-[3px]" style={{ width: `${v * 100}%`, background: on ? 'var(--color-accent)' : '#a2a8b1' }} />}
      {nat !== null && <span className="absolute top-[-2px] h-[11px] w-px bg-ink" style={{ left: `${nat * 100}%` }} title="National" />}
    </span>
  )
}

/** Access by sector, measured from the map: the selected region against the country and its provinces */
export function SectorsTab({ d, sector, setSector, setRegion }: { d: Dashboard; sector: SectorChoice; setSector: (s: SectorChoice) => void; setRegion: (code: string) => void }) {
  const code = d.selected.code
  const R = sectorAccessRegion(code)
  const N = SECTOR_ACCESS.national
  const [open, setOpen] = useState<SectorKey | null>(sector === 'overall' ? null : sector)
  const regions = Object.entries(SECTOR_ACCESS.regions)
  const valueOf = (a: typeof R) => (sector === 'overall' ? a.overall : a.sectors[sector])
  const rank = 1 + regions.filter(([, r]) => (valueOf(r) ?? 0) > (valueOf(R) ?? 0)).length
  const keys = SECTORS.map((s) => s.key)
  const weakest = [...keys].sort((a, b) => (R.sectors[a] ?? 1) - (R.sectors[b] ?? 1))[0]
  const provinces = sectorAccessProvinces(code).sort((a, b) => (valueOf(a) ?? 0) - (valueOf(b) ?? 0))
  const label = sector === 'overall' ? 'all seven sectors' : sectorName(sector).toLowerCase()

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Select<SectorChoice>
        label="Map"
        value={sector}
        onChange={(s) => {
          setSector(s)
          if (s !== 'overall') setOpen(s)
        }}
        options={[{ value: 'overall', label: 'All seven sectors' }, ...SECTORS.map((s) => ({ value: s.key, label: s.name }))]}
        className="w-full"
      />
      <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
        <Reading className="text-[13px] leading-5">
          {d.selected.name} scores <b>{score(valueOf(R))}</b> of 100 on access to {label}, against <b>{score(valueOf(N))}</b> nationally: <b>{rank}</b> of 18 regions. Its weakest sector is{' '}
          <b>{sectorName(weakest).toLowerCase()}</b> ({score(R.sectors[weakest])}).
        </Reading>

        <div>
          <div className="mt-1 flex items-baseline justify-between gap-2 border-b border-line pb-1">
            <h3 className="text-[12px] font-[550] text-ink">By sector, score of 100</h3>
            <span className="text-[11.5px] text-muted">line: national</span>
          </div>
          <ul className="mt-1">
            {keys.map((k) => {
              const on = open === k
              return (
                <li key={k} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    onClick={() => setOpen(on ? null : k)}
                    aria-expanded={on}
                    className={cx('grid w-full grid-cols-[84px_minmax(0,1fr)_28px] items-center gap-2 py-1 text-left text-[12px]', on ? 'text-ink' : 'text-ink-2 hover:text-ink')}
                  >
                    <span className={cx(on && 'font-[550]')}>{sectorName(k)}</span>
                    <Bar v={R.sectors[k]} nat={N.sectors[k]} on={sector === k || on} />
                    <span className="num text-right">{score(R.sectors[k])}</span>
                  </button>
                  {on && (
                    <ul className="mb-1.5 space-y-1 pl-1 text-[11.5px] leading-4 text-ink-2">
                      {indicatorsOf(k).map((x) => (
                        <li key={x.id}>
                          {x.subsector && <span className="text-muted">{x.subsector} · </span>}
                          <span className="font-[550] text-ink">{x.name}</span>{' '}
                          <span className="num">
                            {x.kind === 'gap' ? 'not measured' : x.kind === 'ratio' ? `${score(R.indicators[x.id])} of 100` : pct(R.indicators[x.id])}
                            {x.kind !== 'gap' && <span className="text-muted"> · national {x.kind === 'ratio' ? score(N.indicators[x.id]) : pct(N.indicators[x.id])}</span>}
                          </span>
                          <span className="block text-muted">
                            {x.what}
                            {x.id === 'hlt_avail' && `. Here ${R.ratios.hlt_avail} per 10,000.`}
                            {x.id === 'edu_avail' && `. Here ${R.ratios.edu_avail} per 10,000.`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        </div>

        {provinces.length > 0 && (
          <MiniTable
            caption={`Provinces of ${d.selected.name}, lowest first`}
            head={['Province', 'Score', 'People']}
            rows={provinces.map((p) => ({ key: p.slug, cells: [p.name, score(valueOf(p)), fmtPeople(p.people)] }))}
          />
        )}

        <div>
          <div className="mt-1 flex items-baseline justify-between gap-2 border-b border-line pb-1">
            <h3 className="text-[12px] font-[550] text-ink">All regions</h3>
            <span className="text-[11.5px] text-muted">{label}</span>
          </div>
          <ul className="mt-1 space-y-px">
            {regions
              .sort(([, a], [, b]) => (valueOf(b) ?? 0) - (valueOf(a) ?? 0))
              .map(([c, r]) => (
                <li key={c}>
                  <button type="button" onClick={() => setRegion(c)} className="grid w-full grid-cols-[44px_minmax(0,1fr)_28px] items-center gap-2 text-left text-[12px] text-ink-2 hover:text-ink">
                    <span className={cx(c === code && 'font-[550] text-ink')}>{c}</span>
                    <Bar v={valueOf(r)} nat={null} on={c === code} />
                    <span className="num text-right">{score(valueOf(r))}</span>
                  </button>
                </li>
              ))}
          </ul>
        </div>

        <p className="text-[11.5px] leading-4 text-muted">
          Measured from the map, not the illustrative index panel: each indicator per populated grid cell of about 5 km², weighted by people. Health and education use the DOH travel-time standard and floating catchments
          (E2SFCA) that share each facility among everyone who can reach it; transport uses the Rural Access Index (SDG 9.1.1); electrification uses night lights (HREA, 2020), internet speed tests (Ookla, late 2024) and the grid gridfinder&apos;s predicted lines. Water measures nearness to mapped works, not connection, and safely managed water is not
          measured. Facilities are what OpenStreetMap has mapped, an undercount of clinics. {fmtPeople(N.people)} people.{' '}
          <a href={METHOD_URL} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
            Method and sources
          </a>
        </p>
      </div>
    </div>
  )
}
