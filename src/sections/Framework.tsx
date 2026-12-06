import { useState } from 'react'
import { DIMENSIONS, SECTORS, dimensionScore, sectorByKey, type SectorKey } from '../lib/data'
import type { Dashboard } from '../lib/state'
import { fmt } from '../lib/format'
import { Delta, Select, Stat, StatStrip } from '../components/ui'
import { Figure } from '../components/Figure'
import { FrameworkTree } from '../charts/FrameworkTree'

export function Framework({ d }: { d: Dashboard }) {
  const [sectorKey, setSectorKey] = useState<SectorKey>('ENR')
  const sel = d.selected
  const sector = sectorByKey[sectorKey]
  const score = sel[sectorKey]
  const avg = d.sectorAvgs[sectorKey]
  const dims = DIMENSIONS.map((dim) => ({ dim, score: dimensionScore(sel, sectorKey, dim) }))
  const strongest = dims.reduce((a, b) => (b.score > a.score ? b : a))
  const weakest = dims.reduce((a, b) => (b.score < a.score ? b : a))

  return (
    <div className="grid gap-3 lg:h-full lg:grid-rows-[min-content_minmax(420px,1fr)]">
      <StatStrip cols={4} flush>
        <Stat label={`${sector.name} score, ${sel.code}`} value={fmt(score)} note={`${sector.pillar} infrastructure`} />
        <Stat label="Against average" value={<Delta quiet value={score - avg} />} note={`Average ${fmt(avg)}, ${d.setLabel}`} />
        <Stat label="Strongest dimension" value={strongest.dim} note={fmt(strongest.score)} />
        <Stat label="Weakest dimension" value={weakest.dim} note={fmt(weakest.score)} />
      </StatStrip>

      <Figure
        label="Figure 10"
        title="Structure of the Regional Infrastructure Development Index"
        subtitle={`Scores for ${sel.name}, ${d.year}; ${sector.name.toLowerCase()} opened to its dimensions and indicators. Select a sector to open it.`}
        controls={<Select label="Sector" value={sectorKey} onChange={setSectorKey} options={SECTORS.map((s) => ({ value: s.key, label: s.name }))} />}
        notes="RIDI is the mean of EIDI and SIDI. Each of the seven sectors is assessed on the same five dimensions, two indicators each, so the index rests on 70 indicators."
        bodyClassName="h-[560px] lg:h-auto"
      >
        <FrameworkTree row={sel} sector={sectorKey} onSector={setSectorKey} />
      </Figure>
    </div>
  )
}
