import type { Dashboard } from '../lib/state'
import { fmt } from '../lib/format'
import { cx } from '../lib/cx'

/** All regions of the comparison set on one RIDI axis, the selected one marked */
export function PositionStrip({ d, setRegion }: { d: Dashboard; setRegion: (c: string) => void }) {
  const values = d.rows.map((r) => r.RIDI)
  const lo = Math.floor(Math.min(...values) * 10) / 10
  const hi = Math.min(1, Math.ceil(Math.max(...values) * 10) / 10)
  const x = (v: number) => ((v - lo) / (hi - lo)) * 100
  const ticks: number[] = []
  for (let t = lo; t <= hi + 1e-9; t += 0.1) ticks.push(+t.toFixed(1))

  // Spread close marks over three lanes so none hide each other
  const lanes: number[] = [-Infinity, -Infinity, -Infinity]
  const placed = [...d.rows]
    .sort((a, b) => a.RIDI - b.RIDI)
    .map((r) => {
      const px = x(r.RIDI)
      let lane = lanes.findIndex((last) => px - last > 2.6)
      if (lane === -1) lane = lanes.indexOf(Math.min(...lanes))
      lanes[lane] = px
      return { r, px, lane }
    })

  const avgX = x(d.average)
  const sel = d.selected

  return (
    <div className="px-2 pt-10 pb-2">
      <div className="relative h-20">
        {/* axis */}
        <div className="absolute inset-x-0 top-[60px] h-px bg-line-strong" />
        {ticks.map((t) => (
          <div key={t} className="absolute top-[60px]" style={{ left: `${x(t)}%` }}>
            <div className="h-1.5 w-px bg-line-strong" />
            <div className="num absolute top-3 -translate-x-1/2 font-mono text-[11px] text-muted">{t.toFixed(1)}</div>
          </div>
        ))}

        {/* comparison average */}
        <div className="absolute top-0 h-[60px] border-l border-dashed border-ink-2/50" style={{ left: `${avgX}%` }}>
          <span className="absolute -top-6 -translate-x-1/2 text-[12px] whitespace-nowrap text-ink-2">
            Average <span className="num font-mono">{fmt(d.average)}</span>
          </span>
        </div>

        {placed.map(({ r, px, lane }) => {
          const isSel = r.code === sel.code
          return (
            <button
              key={r.code}
              type="button"
              onClick={() => setRegion(r.code)}
              aria-label={`${r.name}, RIDI ${fmt(r.RIDI)}`}
              title={`${r.code} · ${r.name} · ${fmt(r.RIDI)}`}
              className="group absolute -translate-x-1/2 -translate-y-1/2 p-1"
              style={{ left: `${px}%`, top: 48 - lane * 14 }}
            >
              <span
                className={cx(
                  'block rounded-full transition-colors duration-150',
                  isSel
                    ? 'size-3.5 bg-accent ring-2 ring-card'
                    : 'size-2.5 bg-ink-2/35 group-hover:bg-ink-2',
                )}
              />
            </button>
          )
        })}

        {/* selected label */}
        <div
          className="pointer-events-none absolute -top-10 -translate-x-1/2 whitespace-nowrap"
          style={{ left: `${Math.min(94, Math.max(6, x(sel.RIDI)))}%` }}
        >
          <span className="inline-flex h-6 items-center gap-1.5 rounded-md bg-accent px-2 text-[12px] text-white">
            <span className="font-mono font-medium">{sel.code}</span>
            <span className="num font-mono opacity-80">{fmt(sel.RIDI)}</span>
          </span>
        </div>
      </div>
      <div className="mt-6 flex justify-between text-[12px] text-muted">
        <span>
          Lowest: {d.bottom.code} <span className="num font-mono">{fmt(d.bottom.RIDI)}</span>
        </span>
        <span>
          Highest: {d.top.code} <span className="num font-mono">{fmt(d.top.RIDI)}</span>
        </span>
      </div>
    </div>
  )
}
