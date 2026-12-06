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
      let lane = lanes.findIndex((last) => px - last > 1.8)
      if (lane === -1) lane = lanes.indexOf(Math.min(...lanes))
      lanes[lane] = px
      return { r, px, lane }
    })

  const avgX = x(d.average)
  const sel = d.selected
  const selX = x(sel.RIDI)
  const BASE = 64 // y of the axis line

  return (
    <div className="px-1 pt-2">
      <div className="relative h-[124px]">
        {/* band between lowest and highest */}
        <div
          className="absolute h-[34px] rounded-full bg-raised"
          style={{ left: `calc(${x(d.bottom.RIDI)}% - 10px)`, width: `calc(${x(d.top.RIDI) - x(d.bottom.RIDI)}% + 20px)`, top: BASE - 44 }}
        />

        {/* axis */}
        <div className="absolute inset-x-0 h-px bg-line-strong" style={{ top: BASE }} />
        {ticks.map((t) => (
          <div key={t} className="absolute" style={{ left: `${x(t)}%`, top: BASE }}>
            <div className="h-1 w-px bg-line-strong" />
            {Math.abs(x(t) - selX) > 4 && (
              <div className="num absolute top-2.5 -translate-x-1/2 font-mono text-[10.5px] text-muted">{t.toFixed(1)}</div>
            )}
          </div>
        ))}

        {/* comparison average */}
        <div className="absolute border-l border-dashed border-ink/35" style={{ left: `${avgX}%`, top: BASE - 52, height: 52 }}>
          <span className="absolute -top-0.5 left-1.5 text-[11px] whitespace-nowrap text-muted">
            avg <span className="num font-mono">{fmt(d.average)}</span>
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
              className="group absolute z-10 -translate-x-1/2 -translate-y-1/2 p-1"
              style={{ left: `${px}%`, top: BASE - 14 - lane * 11 }}
            >
              <span
                className={cx(
                  'block rounded-full transition-[background-color,transform] duration-150 group-hover:scale-125',
                  isSel ? 'size-3 bg-accent shadow-[0_0_0_3px_#fff,0_0_0_6px_rgb(28_79_143/0.18)]' : 'size-2 bg-ink/25 group-hover:bg-ink/60',
                )}
              />
            </button>
          )
        })}

        {/* leader from the selected mark down to its label */}
        <div className="absolute w-px bg-ink/70" style={{ left: `${selX}%`, top: BASE - 8, height: 42 }} />

        {/* selected label, kept inside the frame */}
        <div
          className="pointer-events-none absolute z-20 whitespace-nowrap"
          style={{
            left: `${selX}%`,
            top: BASE + 34,
            transform: `translateX(${selX > 88 ? '-100%' : selX < 12 ? '0' : '-50%'})`,
          }}
        >
          <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md bg-ink px-2 text-[11.5px] text-white shadow-pop">
            <span className="font-mono font-[550]">{sel.code}</span>
            <span className="num font-mono text-white/70">{fmt(sel.RIDI)}</span>
          </span>
        </div>
      </div>
      <div className="mt-1 flex justify-between text-[11.5px] text-muted">
        <span>
          Lowest {d.bottom.code} <span className="num font-mono">{fmt(d.bottom.RIDI)}</span>
        </span>
        <span>
          Highest {d.top.code} <span className="num font-mono">{fmt(d.top.RIDI)}</span>
        </span>
      </div>
    </div>
  )
}
