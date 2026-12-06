import { DIMENSIONS, INDEXES, SECTORS, type MetricChoice, type MetricLevel } from '../lib/data'
import { Select } from './ui'

const LEVELS: { value: MetricLevel; label: string }[] = [
  { value: 'index', label: 'Index' },
  { value: 'sector', label: 'Sector' },
  { value: 'dimension', label: 'Dimension' },
]

/** Level, then metric or sector, then dimension. Shared by map, trajectory and ranking. */
export function MetricPicker({ value, onChange }: { value: MetricChoice; onChange: (m: MetricChoice) => void }) {
  const set = (patch: Partial<MetricChoice>) => onChange({ ...value, ...patch })
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Select label="Level" value={value.level} onChange={(level) => set({ level })} options={LEVELS} className="w-32" />
      {value.level === 'index' ? (
        <Select
          label="Index"
          value={value.index}
          onChange={(index) => set({ index })}
          options={INDEXES.map((i) => ({ value: i, label: i }))}
          className="w-28"
        />
      ) : (
        <Select
          label="Sector"
          value={value.sector}
          onChange={(sector) => set({ sector })}
          options={SECTORS.map((s) => ({ value: s.key, label: s.name }))}
          className="w-36"
        />
      )}
      {value.level === 'dimension' && (
        <Select
          label="Dimension"
          value={value.dim}
          onChange={(dim) => set({ dim })}
          options={DIMENSIONS.map((d) => ({ value: d, label: d }))}
          className="w-40"
        />
      )}
    </div>
  )
}
