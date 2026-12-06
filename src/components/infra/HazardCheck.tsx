import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { HAZARDHUNTER_URL, HAZARDS, describeHazards, hazard, hazardsAlong, hazardsAt, type HazardId } from '../../lib/hazards'

const fmtKm = (d: number) => (d < 10 ? `${d.toFixed(1)} km` : `${Math.round(d)} km`)

function CopyValue({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      title={`Copy the ${label.toLowerCase()}`}
      onClick={() =>
        navigator.clipboard?.writeText(value).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1200)
        })
      }
      className="inline-flex items-center gap-1 rounded px-1 text-ink-2 hover:bg-raised hover:text-ink"
    >
      <span className="text-muted">{label}</span> <span className="num">{value}</span>
      {done ? <Check size={11} strokeWidth={2} aria-hidden /> : <Copy size={11} strokeWidth={1.75} aria-hidden className="text-muted" />}
    </button>
  )
}

/** Where to check a site with the official maps: HazardHunterPH takes coordinates in its Long-Lat tool */
export function HazardHunterLink({ lon, lat }: { lon: number; lat: number }) {
  return (
    <div className="space-y-0.5 text-[11.5px] leading-4">
      <a href={HAZARDHUNTER_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
        Check this site in HazardHunterPH <ExternalLink size={11} strokeWidth={1.75} aria-hidden />
      </a>
      <p className="flex flex-wrap items-center gap-x-1 text-muted">
        In its Long-Lat tool, enter
        <CopyValue label="Long" value={lon.toFixed(5)} />
        <CopyValue label="Lat" value={lat.toFixed(5)} />
      </p>
    </div>
  )
}

const dot = (id: HazardId, exposed: boolean) => (
  <span aria-hidden className="mt-[5px] size-2 shrink-0 rounded-full" style={{ background: exposed ? hazard(id).colors.at(-1) : 'var(--color-line, #d9d9de)' }} />
)

/** Mapped hazards at a point, or along a line, from the open global datasets */
export function HazardCheck({ coords }: { coords: number[][] }) {
  const key = JSON.stringify(coords)
  const [res, setRes] = useState<{ key: string; lines: { id: HazardId; text: string; exposed: boolean }[] } | null>(null)
  useEffect(() => {
    let live = true
    const pts = JSON.parse(key) as number[][]
    const job =
      pts.length === 1
        ? hazardsAt(pts[0][0], pts[0][1]).then(describeHazards)
        : hazardsAlong(pts).then(({ total, km }) =>
            HAZARDS.filter((h) => km[h.id] > 0.05).map((h) => ({ id: h.id, exposed: true, text: `${fmtKm(km[h.id])} of ${fmtKm(total)} ${h.exposed}` })),
          )
    job.then((lines) => live && setRes({ key, lines })).catch(() => live && setRes({ key, lines: [] }))
    return () => {
      live = false
    }
  }, [key])
  const ready = res?.key === key ? res : null
  const mid = coords[Math.floor(coords.length / 2)]

  return (
    <div className="space-y-1.5">
      {!ready ? (
        <p className="text-muted">Checking hazards…</p>
      ) : ready.lines.length === 0 ? (
        <p className="text-ink-2">None of the five mapped hazards reaches {coords.length === 1 ? 'this point' : 'this line'}.</p>
      ) : (
        <ul className="space-y-0.5">
          {ready.lines.map((l) => (
            <li key={l.id} className={l.exposed ? 'flex gap-1.5 text-ink' : 'flex gap-1.5 text-ink-2'}>
              {dot(l.id, l.exposed)}
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      )}
      {mid && <HazardHunterLink lon={mid[0]} lat={mid[1]} />}
    </div>
  )
}

/** The hazards a candidate site is exposed to, as a short inline note */
export function HazardTags({ lon, lat }: { lon: number; lat: number }) {
  const [tags, setTags] = useState<{ key: string; ids: HazardId[] } | null>(null)
  const key = `${lon},${lat}`
  useEffect(() => {
    let live = true
    hazardsAt(lon, lat).then((h) => live && setTags({ key, ids: describeHazards(h).filter((x) => x.exposed).map((x) => x.id) }))
    return () => {
      live = false
    }
  }, [lon, lat, key])
  if (!tags || tags.key !== key) return null
  if (!tags.ids.length) return <span className="block text-[11.5px] text-muted">No mapped hazard</span>
  return (
    <span className="flex flex-wrap gap-x-2 text-[11.5px] text-ink-2">
      {tags.ids.map((id) => (
        <span key={id} className="inline-flex items-center gap-1">
          <span aria-hidden className="size-1.5 rounded-full" style={{ background: hazard(id).colors.at(-1) }} />
          {hazard(id).label}
        </span>
      ))}
    </span>
  )
}
