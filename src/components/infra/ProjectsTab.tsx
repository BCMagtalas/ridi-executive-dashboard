import { useRef, useState, type ReactNode } from 'react'
import { Download, MapPin, Plus, Undo2, Upload } from 'lucide-react'
import { Button, Reading, Select } from '../ui'
import { cx } from '../../lib/cx'
import { fmtKm, fmtPeople } from '../../lib/access'
import { INFRA_LAYERS } from '../../lib/infra'
import { HazardCheck } from './HazardCheck'
import { PROJECT_KINDS, STATUSES, lengthKm, newId, peso, pipelineGeoJSON, projectKind, projectsFromGeoJSON, type Impact, type Project } from '../../lib/projects'

const nf = new Intl.NumberFormat('en-US')
const YEARS = Array.from({ length: 12 }, (_, i) => 2026 + i)


function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex h-8 min-w-0 items-center gap-1.5 rounded-lg bg-card px-2.5 text-[13px] shadow-card focus-within:ring-2 focus-within:ring-accent/30', className)}>
      <span className="shrink-0 text-muted">{label}</span>
      {children}
    </label>
  )
}

const inputCls = 'min-w-0 flex-1 bg-transparent font-[500] text-ink outline-none placeholder:font-normal placeholder:text-muted'

function KindMark({ kind }: { kind: string }) {
  const k = projectKind(kind)
  const color = INFRA_LAYERS.find((l) => l.id === k.id)?.color ?? 'var(--color-ink)'
  return k.geom === 'line' ? (
    <span aria-hidden className="inline-block w-3 shrink-0" style={{ borderTop: `2.5px solid ${color}` }} />
  ) : (
    <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
  )
}

/** What the draft changes, in words */
function ImpactReading({ draft, impact, pending }: { draft: Project; impact: Impact | null; pending: boolean }) {
  const kind = projectKind(draft.kind)
  const need = kind.geom === 'point' ? 1 : 2
  if (draft.coords.length < need) return null
  if (pending || !impact) return <p className="text-[12.5px] text-muted">Measuring…</p>
  const perPerson = draft.cost && impact.servedPeople > 0 ? (draft.cost * 1e6) / impact.servedPeople : null
  const where = impact.regions.length > 1 ? impact.regions.join(', ') : impact.region
  return (
    <div className="space-y-2">
      {kind.geom === 'point' ? (
        <>
          {kind.target && (
            <Reading className="text-[13px] leading-5">
              {impact.servedPeople > 0 ? (
                <>
                  Brings <b>{fmtPeople(impact.servedPeople)}</b> people inside {impact.threshold} km of {kind.id === 'airports' ? 'an airport with scheduled flights' : `${kind.label.toLowerCase().startsWith('a') ? 'an' : 'a'} ${kind.label.toLowerCase()}`} for the first time
                </>
              ) : (
                <>Everyone within {impact.threshold} km already has one nearer, so it adds capacity rather than reach</>
              )}
              {where ? ` (${where})` : ''}.
            </Reading>
          )}
          {impact.grid && (
            <Reading className="text-[13px] leading-5">
              <b>{fmtKm(impact.grid.line)}</b> from the nearest mapped transmission line and <b>{fmtKm(impact.grid.substation)}</b> from a substation: the length of grid connection to budget for.
            </Reading>
          )}
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 text-[12px]">
            <dt className="text-ink-2">People within 2 / 5 / 10 km</dt>
            <dd className="num text-right text-ink">{impact.near.map((n) => fmtPeople(n)).join(' / ')}</dd>
          </dl>
        </>
      ) : (
        <>
          <Reading className="text-[13px] leading-5">
            <b>{fmtKm(impact.lengthKm ?? 0)}</b> long. <b>{fmtPeople(impact.corridorPeople ?? 0)}</b> people live within {impact.threshold} km of it;{' '}
            <b>{fmtPeople(impact.servedPeople)}</b> of them are now more than {impact.threshold} km from any mapped {NETWORK[kind.id] ?? kind.label.toLowerCase()}
            {where ? ` (${where})` : ''}.
          </Reading>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 text-[12px]">
            {impact.facilities?.map((f) => (
              <div key={f.id} className="contents">
                <dt className="text-ink-2">{f.label} within {impact.threshold} km</dt>
                <dd className="num text-right text-ink">{nf.format(f.n)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {perPerson !== null && (
        <p className="text-[12px] text-ink-2">
          <span className="num font-[550] text-ink">₱{nf.format(Math.round(perPerson))}</span> per person newly served.
        </p>
      )}
    </div>
  )
}

/** Draw a proposed project, see what it changes, and keep a pipeline of them */
export function ProjectsTab({
  pipeline,
  setPipeline,
  draft,
  setDraft,
  placing,
  setPlacing,
  impact,
  impactPending,
  served,
  impacts,
  onZoom,
}: {
  pipeline: Project[]
  setPipeline: (ps: Project[]) => void
  draft: Project | null
  setDraft: (p: Project | null) => void
  placing: boolean
  setPlacing: (on: boolean) => void
  impact: Impact | null
  impactPending: boolean
  /** people newly served across the pipeline, by facility kind, overlaps counted once */
  served: Map<string, number>
  impacts: Map<string, Impact | null>
  onZoom: (p: Project) => void
}) {
  const file = useRef<HTMLInputElement>(null)
  const [importNote, setImportNote] = useState<string | null>(null)

  if (draft) {
    const kind = projectKind(draft.kind)
    const editing = pipeline.some((p) => p.id === draft.id)
    const need = kind.geom === 'point' ? 1 : 2
    const placed = draft.coords.length >= need
    const set = (patch: Partial<Project>) => setDraft({ ...draft, ...patch })
    const save = () => {
      const p = { ...draft, name: draft.name.trim() || `New ${kind.label.toLowerCase()}` }
      setPipeline(editing ? pipeline.map((q) => (q.id === p.id ? p : q)) : [...pipeline, p])
      setDraft(null)
      setPlacing(false)
    }
    return (
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 pb-1">
        <Field label="Name">
          <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={`New ${kind.label.toLowerCase()}`} className={inputCls} />
        </Field>
        <Select
          label="Type"
          value={draft.kind}
          onChange={(v) => set({ kind: v, coords: projectKind(v).geom === kind.geom ? draft.coords : [] })}
          options={PROJECT_KINDS.map((k) => ({ value: k.id, label: k.label }))}
          className="w-full"
        />
        <div className="grid grid-cols-2 gap-2">
          <Select label="Status" value={draft.status} onChange={(v) => set({ status: v })} options={STATUSES.map((s) => ({ value: s, label: s }))} className="w-full" />
          <Select<number> label="Opens" value={draft.year ?? 0} onChange={(v) => set({ year: v || null })} options={[{ value: 0, label: 'Not set' }, ...YEARS.map((y) => ({ value: y, label: String(y) }))]} className="w-full" />
        </div>
        <Field label="Cost, ₱ million">
          <input
            inputMode="decimal"
            value={draft.cost ?? ''}
            onChange={(e) => {
              const v = e.target.value.replace(/[^\d.]/g, '')
              set({ cost: v === '' ? null : Number(v) })
            }}
            placeholder="Optional"
            className={cx(inputCls, 'num text-right')}
          />
        </Field>

        <div className={cx('rounded-lg px-2.5 py-2 text-[12.5px]', placing ? 'bg-accent-soft text-ink' : 'bg-raised text-ink-2')}>
          <div className="flex items-center gap-2">
            <MapPin size={14} strokeWidth={1.75} className={placing ? 'text-accent' : 'text-muted'} aria-hidden />
            <span className="min-w-0 flex-1">
              {placing
                ? kind.geom === 'point'
                  ? `Click the map where the ${kind.label.toLowerCase()} would go.`
                  : draft.coords.length === 0
                    ? `Click the map to start the ${kind.label.toLowerCase()}.`
                    : `${draft.coords.length} points, ${fmtKm(lengthKm(draft.coords))}. Keep clicking to extend it.`
                : placed
                  ? kind.geom === 'point'
                    ? `Placed at ${draft.coords[0][1].toFixed(3)}°N, ${draft.coords[0][0].toFixed(3)}°E.`
                    : `${draft.coords.length} points, ${fmtKm(lengthKm(draft.coords))}.`
                  : 'Not placed yet.'}
            </span>
          </div>
          <div className="mt-1.5 flex gap-1.5">
            {kind.geom === 'line' && placing ? (
              <>
                <Button variant="secondary" className="h-7 px-2 text-[12px]" disabled={!draft.coords.length} onClick={() => set({ coords: draft.coords.slice(0, -1) })}>
                  <Undo2 size={13} strokeWidth={1.75} aria-hidden /> Undo point
                </Button>
                <Button variant="secondary" className="h-7 px-2 text-[12px]" disabled={draft.coords.length < 2} onClick={() => setPlacing(false)}>
                  Finish line
                </Button>
              </>
            ) : (
              !placing && (
                <Button
                  variant="secondary"
                  className="h-7 px-2 text-[12px]"
                  onClick={() => {
                    if (kind.geom === 'line') set({ coords: [] })
                    setPlacing(true)
                  }}
                >
                  {placed ? (kind.geom === 'point' ? 'Move it' : 'Redraw') : 'Place on map'}
                </Button>
              )
            )}
          </div>
        </div>

        <ImpactReading draft={draft} impact={impact} pending={impactPending} />
        {placed && (
          <div className="text-[12px]">
            <p className="mb-1 text-[11.5px] text-muted">Hazards {kind.geom === 'point' ? 'at the site' : 'along the route'}, open global maps</p>
            <HazardCheck coords={draft.coords} />
          </div>
        )}

        <div className="mt-auto flex gap-2 pt-1">
          <Button variant="primary" onClick={save} disabled={!placed}>
            {editing ? 'Save changes' : 'Add to pipeline'}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(null)
              setPlacing(false)
            }}
          >
            Cancel
          </Button>
          {editing && (
            <Button
              variant="ghost"
              className="ml-auto text-neg hover:text-neg"
              onClick={() => {
                setPipeline(pipeline.filter((p) => p.id !== draft.id))
                setDraft(null)
                setPlacing(false)
              }}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
    )
  }

  const totalCost = pipeline.reduce((s, p) => s + (p.cost ?? 0), 0)
  const costed = pipeline.filter((p) => p.cost).length
  const servedRows = [...served.entries()].filter(([, n]) => n > 0)

  return (
    <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-1 pb-1">
      <Select<string>
        label="New project"
        value=""
        onChange={(v) => {
          if (!v) return
          setDraft({ id: newId(), name: '', kind: v, status: 'Proposed', cost: null, year: null, coords: [] })
          setPlacing(true)
        }}
        options={[{ value: '', label: 'choose a type' }, ...PROJECT_KINDS.map((k) => ({ value: k.id, label: k.label }))]}
        className="w-full"
      />

      {pipeline.length === 0 ? (
        <div className="rounded-lg bg-raised px-3 py-3 text-[12.5px] leading-[19px] text-ink-2">
          <p className="flex items-center gap-1.5 font-[550] text-ink">
            <Plus size={14} strokeWidth={1.75} aria-hidden /> No projects yet
          </p>
          <p className="mt-1">
            Choose a type, then click the map to place a facility or trace a road, railway or transmission line. You will see who it reaches before you add it to the pipeline. The pipeline stays in this browser; export it to share.
          </p>
        </div>
      ) : (
        <>
          <Reading className="text-[13px] leading-5">
            <b>{pipeline.length}</b> {pipeline.length === 1 ? 'project' : 'projects'}
            {costed > 0 && (
              <>
                , <b>{peso(totalCost)}</b>
                {costed < pipeline.length ? ` for the ${costed} costed` : ''}
              </>
            )}
            .
            {servedRows.length > 0 && (
              <>
                {' '}
                Together they newly connect{' '}
                {servedRows.map(([k, n], i) => (
                  <span key={k}>
                    {i > 0 && (i === servedRows.length - 1 ? ' and ' : ', ')}
                    <b>{fmtPeople(n)}</b>
                    {i === 0 ? ' people' : ''} {SERVED_LABEL[k] ?? k}
                  </span>
                ))}
                , each person counted once per kind.
              </>
            )}
          </Reading>
          <ul className="border-t border-line">
            {pipeline.map((p) => {
              const im = impacts.get(p.id)
              return (
                <li key={p.id} className="border-b border-line">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(p)
                      onZoom(p)
                    }}
                    className="grid w-full grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-2 py-1.5 text-left hover:bg-raised"
                  >
                    <KindMark kind={p.kind} />
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] font-[500] text-ink">{p.name}</span>
                      <span className="block truncate text-[11.5px] text-muted">
                        {[projectKind(p.kind).label, p.status, p.year, im?.region].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="num block text-[12px] text-ink">{p.cost ? peso(p.cost) : '—'}</span>
                      <span className="num block text-[11.5px] text-muted">{im ? (im.servedPeople ? `+${fmtPeople(im.servedPeople)}` : '') : '…'}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {importNote && <p className="text-[12px] text-ink-2">{importNote}</p>}
      <div className="mt-auto flex gap-2 pt-1">
        <Button
          variant="secondary"
          className="h-7 px-2 text-[12px]"
          disabled={!pipeline.length}
          onClick={() => {
            const blob = new Blob([JSON.stringify(pipelineGeoJSON(pipeline), null, 1)], { type: 'application/geo+json' })
            const a = document.createElement('a')
            a.href = URL.createObjectURL(blob)
            a.download = 'ridi-pipeline.geojson'
            a.click()
            URL.revokeObjectURL(a.href)
          }}
        >
          <Download size={13} strokeWidth={1.75} aria-hidden /> Export GeoJSON
        </Button>
        <Button variant="secondary" className="h-7 px-2 text-[12px]" onClick={() => file.current?.click()}>
          <Upload size={13} strokeWidth={1.75} aria-hidden /> Import
        </Button>
        <input
          ref={file}
          type="file"
          accept=".geojson,.json,application/geo+json,application/json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              const added = projectsFromGeoJSON(JSON.parse(await f.text()))
              if (added.length) setPipeline([...pipeline, ...added])
              setImportNote(added.length ? `Added ${added.length} ${added.length === 1 ? 'project' : 'projects'} from ${f.name}.` : `No points or lines found in ${f.name}.`)
            } catch {
              setImportNote(`${f.name} is not valid GeoJSON.`)
            }
          }}
        />
      </div>
    </div>
  )
}

const NETWORK: Record<string, string> = { roads: 'major road', rail: 'railway', power_lines: 'transmission line' }

const SERVED_LABEL: Record<string, string> = {
  hospitals: 'to a hospital',
  health: 'to a hospital or clinic',
  schools: 'to a school',
  universities: 'to a university',
  ports: 'to a port',
  airports: 'to an airport with scheduled flights',
  substations: 'to a substation',
  water_works: 'to water treatment',
  telecom: 'to a telecom tower',
  roads: 'to a major road',
  rail: 'to a railway',
  power_lines: 'to a transmission line',
}
