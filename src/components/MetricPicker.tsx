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
    <div className="flex flex-wrap items-center gap-2">
      <Select label="Level" value={value.level} onChange={(level) => set({ level })} options={LEVELS} />
      {value.level === 'index' ? (
        <Select
          label="Index"
          value={value.index}
          onChange={(index) => set({ index })}
          options={INDEXES.map((i) => ({ value: i, label: i }))}
        />
      ) : (
        <Select
          label="Sector"
          value={value.sector}
          onChange={(sector) => set({ sector })}
          options={SECTORS.map((s) => ({ value: s.key, label: s.name }))}
        />
      )}
      {value.level === 'dimension' && (
        <Select
          label="Dimension"
          value={value.dim}
          onChange={(dim) => set({ dim })}
          options={DIMENSIONS.map((d) => ({ value: d, label: d }))}
        />
      )}
    </div>
  )
}
