import { Fragment, useState } from 'react'
import {
  DIMENSIONS,
  DIMENSION_WEIGHT,
  INDEX_NAMES,
  INDICATORS,
  SECTORS,
  dimensionScore,
  indicatorScore,
  mean,
  sectorByKey,
  type Pillar,
  type SectorKey,
} from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt } from '../lib/format'
import { Delta, Meter, Panel, RegionTag, Select, Stat, StatStrip } from '../components/ui'
import { cx } from '../lib/cx'

const clamp = (v: number) => Math.max(0, Math.min(1, v))

export function Framework({ d }: { d: Dashboard }) {
  const [sectorKey, setSectorKey] = useState<SectorKey>('ENR')
  const sel = d.selected

  const pillars: { pillar: Pillar; key: 'EIDI' | 'SIDI'; tone: 'accent' | 'social' }[] = [
    { pillar: 'Economic', key: 'EIDI', tone: 'accent' },
    { pillar: 'Social', key: 'SIDI', tone: 'social' },
  ]

  const sector = sectorByKey[sectorKey]
  const sectorScore = sel[sectorKey]
  const sectorAvg = d.sectorAvgs[sectorKey]
  const dims = DIMENSIONS.map((dim) => ({ dim, score: dimensionScore(sel, sectorKey, dim) }))
  const strongest = dims.reduce((a, b) => (b.score > a.score ? b : a))
  const weakest = dims.reduce((a, b) => (b.score < a.score ? b : a))

  return (
    <div className="space-y-4">
      <Panel
        title="How RIDI is built"
        description="One composite index, two sub-indices, seven sectors, five dimensions per sector, two indicators per dimension"
        actions={
          <span className="flex items-center gap-2 text-[13px] text-ink-2">
            Showing <RegionTag code={sel.code} selected /> {d.year}
          </span>
        }
      >
        <div className="rounded-lg border border-line">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
            <div>
              <span className="font-medium text-ink">RIDI</span>
              <span className="ml-2 text-[13px] text-ink-2">{INDEX_NAMES.RIDI}</span>
            </div>
            <span className="num font-mono text-[18px] text-ink">{fmt(sel.RIDI)}</span>
          </div>
          <div className="grid md:grid-cols-2">
            {pillars.map(({ pillar, key, tone }, i) => (
              <div key={key} className={cx('p-4', i === 1 && 'border-t border-line md:border-t-0 md:border-l')}>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-medium text-ink">{key}</span>
                    <span className="ml-2 text-[13px] text-ink-2">{pillar} infrastructure</span>
                  </div>
                  <span className="num font-mono text-ink">{fmt(sel[key])}</span>
                </div>
                <ul className="mt-3 border-l border-line-strong pl-4">
                  {SECTORS.filter((s) => s.pillar === pillar).map((s) => (
                    <li key={s.key}>
                      <button
                        type="button"
                        onClick={() => setSectorKey(s.key)}
                        className={cx(
                          'grid w-full grid-cols-[minmax(0,1fr)_minmax(40px,96px)_48px_56px] items-center gap-2 sm:gap-3 rounded-md px-2 py-2 text-left transition-colors duration-150',
                          s.key === sectorKey ? 'bg-raised' : 'hover:bg-raised/60',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2 text-ink">
                          <span className="truncate">{s.name}</span>
                          <span className="font-mono text-[11px] text-muted">{s.key}</span>
                        </span>
                        <Meter value={sel[s.key]} tone={tone} />
                        <span className="num text-right font-mono text-[13px] text-ink">{fmt(sel[s.key])}</span>
                        <Delta quiet value={sel[s.key] - d.sectorAvgs[s.key]} className="text-right font-mono text-[12px]" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="border-t border-line px-4 py-3">
            <p className="text-[13px] text-ink-2">Dimensions assessed in every sector, mean across the seven sectors</p>
            <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-5">
              {DIMENSIONS.map((dim) => (
                <div key={dim}>
                  <div className="text-[13px] text-ink">{dim}</div>
                  <div className="num font-mono text-[13px] text-ink-2">{fmt(mean(SECTORS.map((s) => dimensionScore(sel, s.key, dim))))}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <p className="mt-3 text-[12px] leading-4 text-muted">Margins are against the comparison average for {d.setLabel}. Select a sector to see its indicators.</p>
      </Panel>

      <Panel
        title={`${sector.name} indicators`}
        description={`${sector.pillar} infrastructure · ${sel.name}`}
        actions={
          <Select
            label="Sector"
            value={sectorKey}
            onChange={setSectorKey}
            options={SECTORS.map((s) => ({ value: s.key, label: s.name }))}
          />
        }
      >
        <StatStrip cols={4}>
          <Stat label="Sector score" value={fmt(sectorScore)} />
          <Stat label="Against average" value={<Delta quiet value={sectorScore - sectorAvg} />} note={`Average ${fmt(sectorAvg)}`} />
          <Stat label="Strongest dimension" value={strongest.dim} note={fmt(strongest.score)} />
          <Stat label="Weakest dimension" value={weakest.dim} note={fmt(weakest.score)} />
        </StatStrip>

        <div className="-mx-5 mt-6 overflow-x-auto">
          <table className="w-full min-w-[620px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-ink-2">
                <th className="w-40 py-2 pl-5 font-normal">Dimension</th>
                <th className="py-2 font-normal">Indicator</th>
                <th className="w-44 py-2 font-normal" />
                <th className="w-20 py-2 text-right font-normal">Score</th>
                <th className="w-24 py-2 pr-5 text-right font-normal">Gap</th>
              </tr>
            </thead>
            <tbody>
              {DIMENSIONS.map((dim) => (
                <Fragment key={dim}>
                  {INDICATORS[sectorKey][dim].map((name, i) => {
                    const v = indicatorScore(sel, sectorKey, dim, i as 0 | 1)
                    const ref = clamp(sectorAvg * DIMENSION_WEIGHT[dim] * (i ? 0.97 : 1.03))
                    return (
                      <tr key={name} className={cx('hover:bg-raised/60', i === 1 && 'border-b border-line')}>
                        <td className="py-2 pl-5 align-top text-ink-2">{i === 0 ? dim : ''}</td>
                        <td className="py-2 text-ink">{name}</td>
                        <td className="py-2 pr-4">
                          <Meter value={v} tone={sector.pillar === 'Economic' ? 'accent' : 'social'} />
                        </td>
                        <td className="num py-2 text-right font-mono text-ink">{fmt(v)}</td>
                        <td className="py-2 pr-5 text-right font-mono">
                          <Delta quiet value={v - ref} />
                        </td>
                      </tr>
                    )
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}
