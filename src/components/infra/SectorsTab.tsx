import { useState } from 'react'
import { MiniTable, Reading, Select } from '../ui'
import { cx } from '../../lib/cx'
import { SECTORS, type SectorKey } from '../../lib/data'
import type { Dashboard } from '../../lib/state'
import { fmtPeople } from '../../lib/access'
import { SECTOR_ACCESS, SECTOR_SENSITIVITY as SENS, SERIES_YEARS, indicatorsOf, provinceSeries, sectorAccessProvinces, sectorAccessRegion, type SectorChoice } from '../../lib/sectorAccess'
import { SERIES_LIGHTS, SectorTrend, sectorChanges } from './SectorTrend'
import { BRIDGE_YEARS, DPWH_ASSETS as DA, ROAD_YEARS, bridgesIn, pavedPct, roadsIn } from '../../lib/dpwhAssets'
import { historyOf } from '../../lib/dpwhHistory'
import { CONDITION_YEARS, ROAD_CONDITION as RC, ROAD_ROUGHNESS as RR, conditionPoor, conditionRegion, poorShare, roughness2019, roughnessOffices, roughnessRegion } from '../../lib/roadRoughness'

const METHOD_URL = 'https://github.com/BCMagtalas/ridi-executive-dashboard/blob/main/docs/access-methods.md'
const score = (v: number | null) => (v === null ? '—' : String(Math.round(v * 100)))
const pct = (v: number | null) => (v === null ? 'not measured' : `${Math.round(v * 100)}%`)
const km = (n: number) => Math.round(n).toLocaleString()
const sectorName = (k: SectorKey) => SECTORS.find((s) => s.key === k)!.name
const sign = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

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
  const ranges = sector === 'overall' && SENS !== null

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
                      {k === 'TRN' && <Roughness code={code} />}
                      {k === 'TRN' && <Condition code={code} />}
                      {k === 'TRN' && <Assets code={code} />}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        </div>

        {SERIES_YEARS.length > 1 && (
          <>
            <SectorTrend code={code} name={d.selected.name} sector={sector} />
            <MiniTable
              caption={`By sector, ${SERIES_YEARS[0]} and ${SERIES_YEARS[SERIES_YEARS.length - 1]}`}
              head={['Sector', String(SERIES_YEARS[0]), String(SERIES_YEARS[SERIES_YEARS.length - 1]), 'Change']}
              rows={sectorChanges(code).map((r) => ({ key: r.key, strong: r.key === sector, cells: [r.name, score(r.first), score(r.last), r.change === null ? '—' : sign(r.change)] }))}
            />
          </>
        )}

        {provinces.length > 0 && (
          <MiniTable
            caption={`Provinces of ${d.selected.name}, lowest first`}
            head={SERIES_YEARS.length > 1 ? ['Province', 'Score', `Since ${SERIES_YEARS[0]}`, 'People'] : ['Province', 'Score', 'People']}
            rows={provinces.map((p) => {
              const ys = provinceSeries(p.slug, sector)
              const a = ys[0]
              const b = ys[ys.length - 1]
              const ch = a != null && b != null ? sign(Math.round((b - a) * 100)) : '—'
              return { key: p.slug, cells: SERIES_YEARS.length > 1 ? [p.name, score(valueOf(p)), ch, fmtPeople(p.people)] : [p.name, score(valueOf(p)), fmtPeople(p.people)] }
            })}
          />
        )}

        {sector === 'TRN' && <RoughnessTable code={code} />}

        <div>
          <div className="mt-1 flex items-baseline justify-between gap-2 border-b border-line pb-1">
            <h3 className="text-[12px] font-[550] text-ink">All regions</h3>
            <span className="text-[11.5px] text-muted">{label}</span>
          </div>
          {ranges && <p className="mt-1 text-[11.5px] leading-4 text-muted">Right: the rank under {SENS!.weights.draws.toLocaleString()} random weightings of the seven sectors, 5th to 95th percentile.</p>}
          <ul className="mt-1 space-y-px">
            {regions
              .sort(([, a], [, b]) => (valueOf(b) ?? 0) - (valueOf(a) ?? 0))
              .map(([c, r]) => (
                <li key={c}>
                  <button type="button" onClick={() => setRegion(c)} className={cx('grid w-full items-center gap-2 text-left text-[12px] text-ink-2 hover:text-ink', ranges ? 'grid-cols-[44px_minmax(0,1fr)_28px_40px]' : 'grid-cols-[44px_minmax(0,1fr)_28px]')}>
                    <span className={cx(c === code && 'font-[550] text-ink')}>{c}</span>
                    <Bar v={valueOf(r)} nat={null} on={c === code} />
                    <span className="num text-right">{score(valueOf(r))}</span>
                    {ranges && (
                      <span className="num text-right text-[11.5px] text-muted" title={`Rank ${SENS!.weights.regions[c].rank}; under random sector weights ${SENS!.weights.regions[c].p5} to ${SENS!.weights.regions[c].p95}; with every indicator weighted equally ${SENS!.weights.regions[c].byIndicator}`}>
                        {SENS!.weights.regions[c].p5 === SENS!.weights.regions[c].p95 ? SENS!.weights.regions[c].p5 : `${SENS!.weights.regions[c].p5}–${SENS!.weights.regions[c].p95}`}
                      </span>
                    )}
                  </button>
                </li>
              ))}
          </ul>
        </div>

        <p className="text-[11.5px] leading-4 text-muted">
          {SENS && (
            <>
              How firm: with a 30, 60 or 90 minute catchment, health facility availability is {[30, 60, 90].map((d) => Math.round(SENS!.catchment[d].national * 100)).join(', ')} nationally, and{' '}
              {((n) => (n === 0 ? 'no region changes rank overall' : `no region moves more than ${n === 1 ? 'one place' : `${n} places`} overall`))(Math.max(SENS.catchment[30].maxRankShift, SENS.catchment[90].maxRankShift))}.{' '}
            </>
          )}
          Measured from the map, not the illustrative index panel: each indicator per populated grid cell of about 5 km², weighted by people. Health and education use the DOH travel-time standard and floating catchments
          (E2SFCA) that share each facility among everyone who can reach it; transport uses the Rural Access Index (SDG 9.1.1); electrification uses night lights (HREA, 2020), internet speed tests (Ookla, late 2024) and the grid gridfinder&apos;s predicted lines. Water is modelled by province for 2020 (Greenwood et al. 2024): drinking water on premises and safely managed
          drinking water. Schools are reached on foot, within 30 minutes. Facilities are what OpenStreetMap has mapped, an undercount of clinics. {fmtPeople(N.people)} people.{' '}
          {SERIES_YEARS.length > 1 && (
            <>
              The {SERIES_YEARS[0]} to {SERIES_YEARS[SERIES_YEARS.length - 1]} series rebuilds every measure from the map as it stood at the end of each year, WorldPop&apos;s people for that year, that year&apos;s fourth-quarter speed tests and{' '}
              {SERIES_LIGHTS ? 'its night lights (NASA Black Marble)' : 'electrification held at 2020'}, with water held at 2020. Its people differ from Kontur&apos;s, and it still counts every airstrip for airport reach where today&apos;s figures count only airports with scheduled flights, so its transport and overall scores run higher than the figures above. Some of the change is mapping catching up, not building.{' '}
            </>
          )}
          <a href={METHOD_URL} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
            Method and sources
          </a>
        </p>
      </div>
    </div>
  )
}

/** DPWH's 2023 road roughness survey, beside the transport indicators: a reference, not scored */
function Roughness({ code }: { code: string | null }) {
  const r = roughnessRegion(code)
  const N = RR.national
  return (
    <li>
      <span className="text-muted">Road · </span>
      <span className="font-[550] text-ink">Road roughness, national roads</span>{' '}
      <span className="num">
        {r === null ? (
          'not surveyed'
        ) : (
          <>
            {Math.round(poorShare(r) * 100)}% poor or bad
            <span className="text-muted"> · national {Math.round(poorShare(N) * 100)}%</span>
          </>
        )}
      </span>
      <span className="block text-muted">
        {r === null
          ? `DPWH's ${RR.year} roughness survey has no figures here. Not scored.`
          : `Share of ${km(r.total)} km surveyed by DPWH in ${RR.year} with a roughness (IRI) over 5 m/km${r.iri !== null ? `; average ${r.iri} m/km against ${N.iri} nationally` : ''}. A reference, not scored: about 38% of national roads.`}{' '}
        {earlier(code)}
      </span>
    </li>
  )
}

/** DPWH's visual condition survey (VCI) of the whole network, 2023, with the national series: a reference, not scored */
function Condition({ code }: { code: string | null }) {
  const last = CONDITION_YEARS[CONDITION_YEARS.length - 1]
  const c = conditionRegion(code)
  const N = conditionRegion(null)!
  const p1 = (n: number) => `${n.toFixed(1)}%`
  return (
    <li>
      <span className="text-muted">Road · </span>
      <span className="font-[550] text-ink">Road condition, national roads</span>{' '}
      <span className="num">
        {c === null ? (
          'no figures'
        ) : (
          <>
            {Math.round(conditionPoor(c))}% poor or bad
            {code && <span className="text-muted"> · national {Math.round(conditionPoor(N))}%</span>}
          </>
        )}
      </span>
      <span className="block text-muted">
        {c === null
          ? `DPWH's ${last} visual survey reports Negros within Regions VI and VII. `
          : `Share of the region's national roads rated poor or bad on DPWH's ${last} visual survey (VCI 40 or under); ${Math.round(c.none)}% not assessed. A reference, not scored. `}
        {code && historyOf(code).some((r) => r.poorBad !== null && r.year < last) && (
          <>
            Here, poor or bad:{' '}
            {historyOf(code)
              .filter((r) => r.poorBad !== null)
              .map((r) => `${Math.round(r.poorBad! * 100)}% in ${r.year}`)
              .join(', ')}
            .{' '}
          </>
        )}
        Nationally, poor or bad: {CONDITION_YEARS.map((y) => `${p1(conditionPoor(RC.years[y]))} in ${y}`).join(', ')}.
      </span>
    </li>
  )
}

/** DPWH's national road length, paved share and bridges over the years, per region as each year had them */
function Assets({ code }: { code: string | null }) {
  const h = historyOf(code)
  const roads = h.filter((r) => r.km !== null)
  const counts = h.filter((r) => r.bridges !== null)
  const a = roads[0]
  const z = roads[roads.length - 1]
  const p1 = (v: number) => `${(v >= 1 ? 100 : Math.min(Math.round(v * 1000) / 10, 99.9)).toFixed(1)}%`
  const latest = BRIDGE_YEARS.map((y) => ({ y, b: bridgesIn(code, y) })).filter((x) => x.b !== null).pop()
  const NEGROS = code === 'NIR' ? ' Negros had its own rows only in 2015, 2016 and 2024; otherwise DPWH counts it in Regions VI and VII.' : ''
  return (
    <>
      <li>
        <span className="text-muted">Road · </span>
        <span className="font-[550] text-ink">National roads, paved</span>{' '}
        <span className="num">{z ? `${p1(z.paved!)} of ${km(z.km!)} km` : 'no figures'}</span>
        <span className="block text-muted">
          {z
            ? `${a.year === z.year ? '' : `From ${p1(a.paved!)} of ${km(a.km!)} km in ${a.year}; `}DPWH's length of national roads with concrete or asphalt, ${z.year}. Regions as each year had them, so early years can include land the region later lost, and part of a change is roads newly converted to national. A reference, not scored.${NEGROS}`
            : 'DPWH reports Negros within Regions VI and VII.'}
        </span>
      </li>
      <li>
        <span className="text-muted">Road · </span>
        <span className="font-[550] text-ink">National bridges</span>{' '}
        <span className="num">{counts.length ? `${counts[counts.length - 1].bridges!.toLocaleString()} in ${counts[counts.length - 1].year}` : 'no figures'}</span>
        <span className="block text-muted">
          {counts.length
            ? `${counts.length > 1 ? `From ${counts[0].bridges!.toLocaleString()} in ${counts[0].year}. ` : ''}${latest ? `In ${latest.y}, ${km(latest.b!.metres / 1000)} km of bridges, ${latest.b!.temporary === 0 ? 'none' : latest.b!.temporary} temporary (Bailey or timber). ` : ''}DPWH's inventory of bridges on national roads.${NEGROS}`
            : 'DPWH reports Negros within Regions VI and VII.'}
        </span>
      </li>
    </>
  )
}

/** The 2019 round in a sentence: other roads, so beside 2023, not a trend */
function earlier(code: string | null) {
  if (code === 'NIR') return 'In 2019 Negros was surveyed within Regions VI and VII.'
  const e = roughness2019(code)
  if (e === null) return 'Not surveyed in 2019.'
  const as2019 = code === 'R06' || code === 'R07' ? ' (the region as it was, Negros included)' : ''
  return `In 2019${as2019}: ${Math.round(poorShare(e) * 100)}% poor or bad of ${km(e.total)} km, average ${e.iri}; a different set of roads, so not a trend.`
}

function RoughnessTable({ code }: { code: string | null }) {
  const offices = code ? roughnessOffices(code).map((o) => ({ key: o.name, cells: [o.name, km(o.total), `${Math.round(poorShare(o) * 100)}%`] })) : []
  const regions = Object.entries(RR.regions)
    .sort(([, a], [, b]) => poorShare(b) - poorShare(a))
    .map(([c, r]) => {
      const e = roughness2019(c)
      return { key: c, strong: c === code, cells: [c, km(r.total), `${Math.round(poorShare(r) * 100)}%`, e ? km(e.total) : '—', e ? `${Math.round(poorShare(e) * 100)}%` : '—'] }
    })
  const note = 'text-[11.5px] leading-4 text-muted'
  return (
    <div className="space-y-3">
      {code && (
        <div>
          {offices.length === 0 ? (
            <p className="mb-1 text-[13px] text-ink-2">Road roughness by district office, {RR.year}</p>
          ) : (
            <MiniTable caption={`Road roughness by district office, ${RR.year}, roughest first`} head={['District office', 'Surveyed km', 'Poor or bad']} rows={offices} />
          )}
          <p className={cx('mt-1', note)}>
            {offices.length === 0 ? `DPWH's ${RR.year} survey has no figures for this region. ` : ''}
            Poor or bad is a roughness (IRI) over 5 m/km. The 2019 round gave no district office figures.
          </p>
        </div>
      )}
      <div>
        <MiniTable
          caption={`${code ?? 'Philippines'}: national roads and bridges over the years`}
          head={['Year', 'Km', 'Paved', 'Poor or bad', 'Bridges']}
          rows={historyOf(code).map((r) => ({
            key: String(r.year),
            cells: [String(r.year), r.km === null ? '—' : km(r.km), r.paved === null ? '—' : `${(r.paved >= 1 ? 100 : Math.min(Math.round(r.paved * 1000) / 10, 99.9)).toFixed(1)}%`, r.poorBad === null ? '—' : `${Math.round(r.poorBad * 100)}%`, r.bridges === null ? '—' : r.bridges.toLocaleString()],
          }))}
        />
        <p className={cx('mt-1', note)}>
          DPWH's historical archive of road and bridge tables, with 2023 roads from the Atlas write-up. Regions as each year listed them: the Cordillera counts in Regions I and II until 1985, Caraga in X until 1994, ARMM and BARMM in IX and XII in the years
          without their own row, and Negros in VI and VII except 2015, 2016 and 2024. Poor or bad is DPWH's visual rating (VCI 40 or under), regional from 2016. 2003 and 2004 repeat 2002 in the archive and are left out; 2006 to 2012 have no
          regional road figures.
        </p>
      </div>
      <div>
        <MiniTable
          caption={`National roads and bridges by region, ${ROAD_YEARS[0]} to ${ROAD_YEARS[ROAD_YEARS.length - 1]}`}
          head={['Region', `Km ${ROAD_YEARS[0]}`, `Km ${ROAD_YEARS[ROAD_YEARS.length - 1]}`, `Paved ${ROAD_YEARS[0]}`, `Paved ${ROAD_YEARS[ROAD_YEARS.length - 1]}`, `Bridges ${BRIDGE_YEARS[0]}`, `Bridges ${BRIDGE_YEARS[BRIDGE_YEARS.length - 1]}`]}
          rows={Object.keys(DA.roads.years[ROAD_YEARS[ROAD_YEARS.length - 1]].regions).map((c) => {
            const a = roadsIn(c, ROAD_YEARS[0])
            const b = roadsIn(c, ROAD_YEARS[ROAD_YEARS.length - 1])!
            const ba = bridgesIn(c, BRIDGE_YEARS[0])
            const bb = bridgesIn(c, BRIDGE_YEARS[BRIDGE_YEARS.length - 1])
            return { key: c, strong: c === code, cells: [c, a ? km(a.total) : '—', km(b.total), a ? pavedPct(a) : '—', pavedPct(b), ba ? ba.number.toLocaleString() : '—', bb ? bb.number.toLocaleString() : '—'] }
          })}
        />
        <p className={cx('mt-1', note)}>
          DPWH Atlas write-ups, each year as published then; regions as they were, so BARMM starts in 2022 and Negros is inside VI and VII. Paved is concrete or asphalt. The 2020 to 2022 road lengths come from chart labels and add up to
          the national tables within 10 km. Bridges are counted for {BRIDGE_YEARS.join(', ')}; the write-ups give no regional bridge figures for other years, and none on bridge condition.
        </p>
      </div>
      <div>
        <MiniTable
          caption="Road condition of national roads, visual survey (% of length)"
          head={['Year', 'Good', 'Fair', 'Poor', 'Bad', 'Not assessed']}
          rows={[
            ...CONDITION_YEARS.map((y) => ({ key: String(y), cells: [String(y), ...(['good', 'fair', 'poor', 'bad', 'none'] as const).map((k) => RC.years[y][k].toFixed(1))] })),
            ...(code && RC.regions[code] ? [{ key: code, strong: true, cells: [`${code}, ${CONDITION_YEARS[CONDITION_YEARS.length - 1]}`, ...(['good', 'fair', 'poor', 'bad', 'none'] as const).map((k) => RC.regions[code][k].toFixed(1))] }] : []),
          ]}
        />
        <p className={cx('mt-1', note)}>
          DPWH rates every national road by eye each year (Visual Condition Index: good over 70, fair over 40, poor over 20, bad 20 or under), so unlike roughness the years form a series. The network grew from 33,120 km in 2020 to 34,352
          km in 2022, and 5.6 to 7.4% of it went unassessed each year. Regions only for 2023, with Negros inside VI and VII.
        </p>
      </div>
      <div>
        <MiniTable caption={`Road roughness by region, ${RR.year} and 2019`} head={['Region', '2023 km', 'Poor or bad', '2019 km', 'Poor or bad']} rows={regions} />
        <p className={cx('mt-1', note)}>
          National roads only, about 38% of them surveyed in each round. The rounds surveyed different roads (all primary roads and a cycle of secondary ones), so the two years differ in what was measured, not only in
          condition: read them side by side, not as a trend. 2023 counts the Negros offices in NIR; 2019 is per region as it was, so VI and VII include Negros. No MIMAROPA in either, no BARMM in 2019.{' '}
          <a href={RR.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-ink">
            DPWH Atlas
          </a>
        </p>
      </div>
    </div>
  )
}
