import { useState } from 'react'
import type { Dashboard } from '../lib/state'
import { Figure } from '../components/Figure'
import { Heatmap, type Sort, type SortKey } from '../charts/Heatmap'

export function SectorMatrix({ d, setRegion }: { d: Dashboard; setRegion: (c: string) => void }) {
  const [sort, setSort] = useState<Sort>({ key: 'RIDI', dir: 'desc' })

  const rows = [...d.rows].sort((a, b) => {
    const dir = sort.dir === 'asc' ? 1 : -1
    if (sort.key === 'name') return a.name.localeCompare(b.name) * dir
    return (a[sort.key] - b[sort.key]) * dir
  })
  const onSort = (k: SortKey) =>
    setSort((s) => ({ key: k, dir: s.key === k ? (s.dir === 'desc' ? 'asc' : 'desc') : k === 'name' ? 'asc' : 'desc' }))

  return (
    <div className="lg:h-full">
      <Figure
        label="Figure 8"
        title={`Sector scores by region, ${d.year}`}
        subtitle={`${d.set === 'National' ? 'All 18 regions' : `${d.set} regions`}, sector scores 0–1; select a column heading to sort, a row to change region`}
        notes="# is the rank by RIDI within the comparison set; the last row is the unweighted mean of the regions shown. Classes: high 0.75 and above, moderate-high 0.60–0.74, moderate-low 0.45–0.59, low under 0.45."
        className="lg:h-full"
        bodyClassName="h-[640px] lg:h-auto"
      >
        <Heatmap rows={rows} selected={d.selected.code} sort={sort} onSort={onSort} onSelect={setRegion} rankOf={(r) => d.rows.indexOf(r) + 1} />
      </Figure>
    </div>
  )
}
