import { useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { INFRA_LAYERS, type InfraLayer } from '../../lib/infra'
import { REGIONS } from '../../lib/data'
import { cx } from '../../lib/cx'

type Item = [name: string, layer: number, lon: number, lat: number, region: string]
let index: Promise<{ layers: string[]; items: Item[] }> | null = null
const loadIndex = () => (index ??= fetch(`${import.meta.env.BASE_URL}infra/search.json`).then((r) => r.json()))

export interface SearchHit {
  name: string
  layer: InfraLayer
  lon: number
  lat: number
  region: string
}

/** Name search over every mapped facility and road, plus the region names */
export function MapSearch({ onFacility, onRegion }: { onFacility: (h: SearchHit) => void; onRegion: (code: string) => void }) {
  const [q, setQ] = useState('')
  const [data, setData] = useState<{ layers: string[]; items: Item[] } | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (s.length < 2) return []
    const regions = REGIONS.filter((r) => r.name.toLowerCase().includes(s) || r.code.toLowerCase() === s).map((r) => ({ kind: 'region' as const, code: r.code, name: r.name }))
    const hits: { kind: 'facility'; hit: SearchHit; rank: number }[] = []
    if (data)
      for (const it of data.items) {
        const n = it[0].toLowerCase()
        const at = n.indexOf(s)
        if (at < 0) continue
        hits.push({
          kind: 'facility',
          rank: at === 0 ? 0 : n[at - 1] === ' ' ? 1 : 2,
          hit: { name: it[0], layer: INFRA_LAYERS.find((l) => l.id === data.layers[it[1]])!, lon: it[2], lat: it[3], region: it[4] },
        })
        if (hits.length > 400) break
      }
    hits.sort((a, b) => a.rank - b.rank || a.hit.name.length - b.hit.name.length)
    return [...regions.slice(0, 2), ...hits.slice(0, 8 - Math.min(2, regions.length))]
  }, [q, data])

  const choose = (i: number) => {
    const r = results[i]
    if (!r) return
    if (r.kind === 'region') onRegion(r.code)
    else onFacility(r.hit)
    setOpen(false)
    input.current?.blur()
  }

  return (
    <div data-export-ignore className="absolute top-2.5 left-2.5 z-20 w-[min(300px,calc(100%-70px))]">
      <label className="flex h-8 items-center gap-2 rounded-lg bg-card px-2.5 shadow-card focus-within:ring-2 focus-within:ring-accent/30">
        <Search size={14} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onFocus={() => {
            setOpen(true)
            if (!data) loadIndex().then(setData)
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(results.length - 1, a + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(0, a - 1))
            } else if (e.key === 'Enter') choose(active)
            else if (e.key === 'Escape') setOpen(false)
          }}
          placeholder="Search facilities, roads, regions"
          aria-label="Search facilities, roads and regions"
          className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-muted"
        />
        {q && (
          <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="text-muted hover:text-ink">
            <X size={13} strokeWidth={1.75} />
          </button>
        )}
      </label>
      {open && q.trim().length >= 2 && (
        <ul role="listbox" className="mt-1 max-h-72 overflow-y-auto rounded-lg bg-card p-1 text-[12.5px] shadow-pop">
          {!data && <li className="px-2.5 py-1.5 text-muted">Loading the index…</li>}
          {data && results.length === 0 && <li className="px-2.5 py-1.5 text-muted">No match</li>}
          {results.map((r, i) => (
            <li key={r.kind === 'region' ? r.code : `${r.hit.name}${r.hit.lon}${r.hit.lat}`}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                onMouseEnter={() => setActive(i)}
                className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1 text-left', i === active && 'bg-raised')}
              >
                <span
                  aria-hidden
                  className={cx('size-2 shrink-0', r.kind === 'region' ? 'rounded-[2px] border border-ink' : 'rounded-full')}
                  style={r.kind === 'facility' ? { background: r.hit.layer.color } : undefined}
                />
                <span className="min-w-0 flex-1 truncate text-ink">{r.kind === 'region' ? r.name : r.hit.name}</span>
                <span className="shrink-0 text-[11.5px] text-muted">{r.kind === 'region' ? 'Region' : `${r.hit.layer.short}${r.hit.region ? ` · ${r.hit.region}` : ''}`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
