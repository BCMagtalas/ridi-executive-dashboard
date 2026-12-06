import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { Dashboard } from '../lib/state'
import { InfraMap, type Overlay, type Pick } from '../components/InfraMap'
import { MapSearch, type SearchHit } from '../components/infra/MapSearch'
import { FeatureCard } from '../components/infra/FeatureCard'
import { LayersTab, type Basis } from '../components/infra/LayersTab'
import { AccessTab } from '../components/infra/AccessTab'
import { Figure } from '../components/Figure'
import { ChartTooltipBox, Panel, Segmented } from '../components/ui'
import { cx } from '../lib/cx'
import { POP_CLASSES } from '../lib/infraMapStyle'
import { GEOLIBRE_URL, INFRA_LAYERS, POP_YEAR, extractLabel, infraArea, regionGrowth, regionPop } from '../lib/infra'
import { ACCESS_CLASSES, accessGeoJSON, accessPaint, accessTarget, computeAccess, fmtKm, fmtPeople as people, type Access } from '../lib/access'
import type { FeatureCollection } from 'geojson'

const nf = new Intl.NumberFormat('en-US')
type Tab = 'layers' | 'access'
const TABS: { id: Tab; label: string }[] = [
  { id: 'layers', label: 'Layers' },
  { id: 'access', label: 'Access' },
]

function AccessLegend({ threshold }: { threshold: number }) {
  return (
    <div className="pointer-events-none absolute bottom-9 left-2.5 z-10 rounded-md bg-card/95 px-2 py-1.5 text-[11px] text-ink-2 shadow-card">
      <p className="mb-1 font-[550] text-ink">Distance to nearest</p>
      {[...ACCESS_CLASSES].reverse().map((c) => (
        <p key={c.max} className="flex items-center gap-1.5 leading-4">
          <span className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: c.color }} />
          {c.label(threshold)}
        </p>
      ))}
    </div>
  )
}

export function Infrastructure({ d, setRegion }: { d: Dashboard; setRegion: (c: string) => void }) {
  const [tab, setTab] = useState<Tab>('layers')
  const [visible, setVisible] = useState<Record<string, boolean>>(() => Object.fromEntries(INFRA_LAYERS.map((l) => [l.id, l.on])))
  const [population, setPopulation] = useState(false)
  const [heat, setHeat] = useState<string | null>(null)
  const [basis, setBasis] = useState<Basis>('people')
  const [picked, setPicked] = useState<Pick | null>(null)
  const [focus, setFocus] = useState<{ lon: number; lat: number; zoom: number; key: number } | null>(null)
  const toggle = (ids: string[], on: boolean) => setVisible((v) => ({ ...v, ...Object.fromEntries(ids.map((id) => [id, on])) }))

  // Access analysis: distances are computed once per facility kind; the threshold only restyles
  const [targetId, setTargetIdRaw] = useState('hospitals')
  const [threshold, setThreshold] = useState(accessTarget('hospitals').km)
  const setTargetId = (id: string) => {
    setTargetIdRaw(id)
    setThreshold(accessTarget(id).km)
  }
  const [access, setAccess] = useState<{ a: Access; geo: FeatureCollection } | null>(null)
  useEffect(() => {
    if (tab !== 'access') return
    let live = true
    computeAccess(targetId)
      .then(async (a) => ({ a, geo: await accessGeoJSON(a) }))
      .then((r) => live && setAccess(r))
    return () => {
      live = false
    }
  }, [tab, targetId])

  const accessTip = useCallback(
    (p: Record<string, unknown>) => (
      <ChartTooltipBox
        title={`${people(Number(p.p))} people`}
        rows={[
          { label: `To nearest ${accessTarget(targetId).label.toLowerCase()}`, value: fmtKm(Number(p.km)) },
          { label: 'Region', value: String(p.r) },
        ]}
      />
    ),
    [targetId],
  )
  const overlays = useMemo<Overlay[]>(
    () => (tab === 'access' && access && access.a.target.id === targetId ? [{ id: 'access', data: access.geo, type: 'fill', paint: accessPaint(threshold), place: 'under', tip: accessTip }] : []),
    [tab, access, targetId, threshold, accessTip],
  )
  // In access mode the map shows only the facilities being measured, over major roads for context
  const mapVisible = useMemo(
    () => (tab === 'access' ? Object.fromEntries(INFRA_LAYERS.map((l) => [l.id, accessTarget(targetId).layers.includes(l.id) || (l.id === 'roads' && !!visible.roads)])) : visible),
    [tab, targetId, visible],
  )

  const fly = useCallback((lon: number, lat: number, zoom: number) => setFocus({ lon, lat, zoom, key: Math.random() }), [])
  const onSearch = (h: SearchHit) => {
    if (!visible[h.layer.id]) toggle([h.layer.id], true)
    setPicked({ layer: h.layer, props: { name: h.name, r: h.region }, lon: h.lon, lat: h.lat })
    if (h.region && h.region !== d.selected.code) setRegion(h.region)
    fly(h.lon, h.lat, h.layer.geom === 'line' ? 12 : 14)
  }

  const sel = d.selected
  const codes = d.rows.map((r) => r.code)
  const pop = regionPop(sel.code)
  const area = infraArea(sel.code)

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_380px]">
      <Figure
        label="Map 1"
        title={tab === 'access' ? `Distance to the nearest ${accessTarget(targetId).label.toLowerCase()}, people in ${POP_YEAR}` : `Infrastructure in OpenStreetMap, ${extractLabel().replace(/^\d+ /, '')}`}
        subtitle={tab === 'access' ? `${sel.name} outlined. Shading is straight-line distance to the nearest ${accessTarget(targetId).label.toLowerCase()}; hover a cell for its people.` : `${sel.name} outlined. Search or click any feature for details; switch layers on in the table.`}
        controls={
          <a
            href={GEOLIBRE_URL}
            target="_blank"
            rel="noreferrer"
            title="Open these layers in GeoLibre, a free browser GIS, to filter, measure and analyse them"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-[500] text-ink-2 shadow-card transition-colors duration-150 hover:bg-raised hover:text-ink"
          >
            Open in GeoLibre <ExternalLink size={13} strokeWidth={1.75} aria-hidden />
          </a>
        }
        notes="Shows what volunteers have mapped, not an official inventory; coverage differs by region, so a gap can mean unmapped as well as absent. Distances are straight-line. Regions outside the comparison set are greyed."
        source={`© OpenStreetMap contributors (ODbL), extract of ${extractLabel()}; population: Kontur Population ${POP_YEAR} (CC BY 4.0); basemap OpenFreeMap, © OpenMapTiles. Boundaries: philippines-json-maps (MIT).`}
        bodyClassName="h-[460px] lg:h-auto"
        vector={false}
      >
        <InfraMap
          visible={mapVisible}
          population={population && tab === 'layers'}
          heat={tab === 'layers' ? heat : null}
          overlays={overlays}
          selected={sel.code}
          inSet={codes}
          onSelect={setRegion}
          onPick={setPicked}
          picked={picked}
          focus={focus}
        >
          <MapSearch onFacility={onSearch} onRegion={setRegion} />
          {picked && <FeatureCard key={`${picked.layer.id}${picked.lon}${picked.lat}`} pick={picked} onClose={() => setPicked(null)} onZoom={() => fly(picked.lon, picked.lat, 15)} />}
          {tab === 'access' && <AccessLegend threshold={threshold} />}
          {population && tab === 'layers' && (
            <div className="pointer-events-none absolute bottom-9 left-2.5 z-10 rounded-md bg-card/95 px-2 py-1.5 text-[11px] text-ink-2 shadow-card">
              <p className="mb-1 font-[550] text-ink">People per km², {POP_YEAR}</p>
              {[...POP_CLASSES].reverse().map((c) => (
                <p key={c.min} className="flex items-center gap-1.5 leading-4">
                  <span className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: c.color }} />
                  {c.label}
                </p>
              ))}
            </div>
          )}
        </InfraMap>
      </Figure>
      <Panel
        title={`${sel.code} infrastructure`}
        description={`${people(pop)} people (${POP_YEAR}), growing ${(regionGrowth(sel.code) * 100).toFixed(1)}% a year; ${nf.format(area)} km² of land.`}
        actions={
          tab === 'layers' ? (
            <Segmented<Basis>
              label="Rate basis"
              value={basis}
              onChange={setBasis}
              options={[
                { value: 'people', label: 'Per person' },
                { value: 'area', label: 'Per area' },
              ]}
            />
          ) : undefined
        }
        className="flex min-h-0 flex-col"
        bodyClassName="flex min-h-0 flex-1 flex-col gap-2.5 pt-2"
      >
        <div role="tablist" aria-label="Planning tools" className="-mx-1 flex gap-4 border-b border-line px-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cx(
                '-mb-px border-b-2 pb-1.5 text-[12.5px] transition-colors',
                tab === t.id ? 'border-accent font-[550] text-ink' : 'border-transparent text-muted hover:text-ink',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'layers' && (
          <LayersTab d={d} basis={basis} visible={visible} toggle={toggle} population={population} setPopulation={setPopulation} heat={heat} setHeat={setHeat} />
        )}
        {tab === 'access' && (
          <AccessTab
            d={d}
            setRegion={setRegion}
            targetId={targetId}
            setTargetId={setTargetId}
            threshold={threshold}
            setThreshold={setThreshold}
            access={access?.a ?? null}
            onZoom={(lon, lat) => fly(lon, lat, 10)}
          />
        )}
      </Panel>
    </div>
  )
}
