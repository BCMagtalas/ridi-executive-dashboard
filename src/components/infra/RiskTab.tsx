import { Select, MiniTable, Reading } from '../ui'
import { cx } from '../../lib/cx'
import type { Dashboard } from '../../lib/state'
import { infraFmt } from '../../lib/infra'
import { fmtPeople } from '../../lib/access'
import { HAZARDHUNTER_URL, HAZARDS, HAZARD_LAYERS, exposedShare, hazard, regionHazards, type HazardId } from '../../lib/hazards'

const pct = (v: number) => (v === 0 ? '0%' : v < 0.001 ? '<0.1%' : v < 0.1 ? `${(v * 100).toFixed(1)}%` : `${Math.round(v * 100)}%`)
const kmh = (ms: number) => `${Math.round(ms * 3.6)} km/h`

/** People and infrastructure in the reach of each mapped hazard, region against country */
export function RiskTab({ d, hazardId, setHazardId, setRegion }: { d: Dashboard; hazardId: HazardId; setHazardId: (id: HazardId) => void; setRegion: (code: string) => void }) {
  const code = d.selected.code
  const h = hazard(hazardId)
  const R = regionHazards(code)
  const share = exposedShare(code, hazardId)
  const nat = exposedShare('PH', hazardId)
  const color = h.colors.at(-1)!
  const ranked = d.rows.map((r) => ({ code: r.code, v: exposedShare(r.code, hazardId) })).sort((a, b) => b.v - a.v)
  const top = ranked[0]?.v || 1

  return (
    <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
      <Select<HazardId> label="Hazard" value={hazardId} onChange={setHazardId} options={HAZARDS.map((x) => ({ value: x.id, label: x.label }))} className="w-full" />
      <Reading>
        <b>{pct(share)}</b> of {code}’s people, <b>{fmtPeople(R[hazardId].pop)}</b>, live {h.exposed}; across the country, {pct(nat)}.
        {hazardId === 'wind' && (
          <>
            {' '}
            Where people live in {code}, the 100-year wind averages <b>{kmh(R.windMean)}</b>, against {kmh(regionHazards('PH').windMean)} nationally.
          </>
        )}
      </Reading>

      <MiniTable
        caption="Infrastructure in the same zone"
        head={['', 'Exposed', code, 'Country']}
        rows={HAZARD_LAYERS.map((l) => ({
          key: l.id,
          cells: [l.name, infraFmt(l, R[hazardId][l.id] ?? 0), pct(exposedShare(code, hazardId, l.id)), pct(exposedShare('PH', hazardId, l.id))],
        }))}
      />

      <div>
        <p className="mb-1 text-[13px] text-ink-2">People exposed, by region</p>
        <ul className="space-y-px">
          {ranked.map((r) => (
            <li key={r.code}>
              <button
                type="button"
                onClick={() => setRegion(r.code)}
                className={cx('grid w-full grid-cols-[44px_minmax(0,1fr)_42px] items-center gap-2 rounded px-1 py-[3px] text-left text-[12px] hover:bg-raised', r.code === code ? 'font-[550] text-ink' : 'text-ink-2')}
              >
                <span>{r.code}</span>
                <span className="h-[6px] overflow-hidden rounded-full bg-raised">
                  <span className="block h-full rounded-full" style={{ width: `${(r.v / top) * 100}%`, background: color, opacity: r.code === code ? 1 : 0.55 }} />
                </span>
                <span className="num text-right">{pct(r.v)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-[11.5px] leading-[17px] text-muted">
        {h.what}, from global models on a 1 km grid
        {hazardId === 'fault' ? '; fault traces are mapped at regional scale and can be off by a kilometre or more' : ''}. They show where hazard is likely, not
        what will happen at a given site. For a site decision, use{' '}
        <a href={HAZARDHUNTER_URL} target="_blank" rel="noreferrer" className="text-accent hover:underline">
          HazardHunterPH
        </a>
        , which carries the PHIVOLCS, MGB and PAGASA maps; any facility or project card gives its coordinates.
      </p>
    </div>
  )
}
