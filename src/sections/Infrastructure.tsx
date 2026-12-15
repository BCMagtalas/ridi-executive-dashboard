import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { Dashboard } from '../lib/state'
import { InfraMap, type Overlay, type Pick } from '../components/InfraMap'
import { MapSearch, type SearchHit } from '../components/infra/MapSearch'
import { FeatureCard } from '../components/infra/FeatureCard'
import { LayersTab, type Basis } from '../components/infra/LayersTab'
import { AccessTab } from '../components/infra/AccessTab'
import { ProjectsTab } from '../components/infra/ProjectsTab'
import { OutlookTab } from '../components/infra/OutlookTab'
import { CompareTab } from '../components/infra/CompareTab'
import { RiskTab } from '../components/infra/RiskTab'
import { SectorsTab } from '../components/infra/SectorsTab'
import { SECTORS } from '../lib/data'
import { SCORE_CLASSES, scorePaint, sectorGeoJSON, type SectorChoice } from '../lib/sectorAccess'
import { BridgesView } from '../components/infra/BridgesView'
import { CUT_COLOR, DETOUR_CLASSES, bridgesGeoJSON, bridgesPaint, fmtDetour, loadBridges, type Bridge, type BridgeData, type BridgeTarget } from '../lib/bridges'
import { HAZARD_CORNERS, hazard, hazardUrl, loadFaults, type HazardId } from '../lib/hazards'
import { EMPTY_CHAT, type Chat } from '../lib/chat'
// The assistant brings the Anthropic SDK; load it only when its tab opens
const AssistantTab = lazy(() => import('../components/infra/AssistantTab').then((m) => ({ default: m.AssistantTab })))
import { PROJECT_KINDS, circle, loadPipeline, newId, pipelineServed, projectFeature, projectImpact, projectKind, savePipeline, type Impact, type Project } from '../lib/projects'
import { Figure } from '../components/Figure'
import { ChartTooltipBox, Panel, Segmented, Select } from '../components/ui'
import { cx } from '../lib/cx'
import { POP_CLASSES } from '../lib/infraMapStyle'
import { GEOLIBRE_STORY_URL, GEOLIBRE_URL, INFRA_LAYERS, provinceLabUrl, provinceLabs, POP_YEAR, extractLabel, infraArea, regionGrowth, regionPop } from '../lib/infra'
import { ACCESS_CLASSES, NO_ROUTE_COLOR, accessGeoJSON, accessPaint, accessTarget, defaultThreshold, fmtDist, targetNoun, cellsGeoJSON, computeAccess, suggestSites, type Measure, type Site, fmtPeople as people, type Access } from '../lib/access'
import { loadLayer, loadPopulation } from '../lib/infraData'
import { FILTERS, filteredTotals, isActive, mapFilter, type Filters } from '../lib/infraFilters'
import type { FeatureCollection } from 'geojson'
import scheduled from '../data/scheduled-airports.json'

const nf = new Intl.NumberFormat('en-US')
type Tab = 'layers' | 'access' | 'sectors' | 'risk' | 'projects' | 'outlook' | 'compare' | 'ask'
const TABS: { id: Tab; label: string }[] = [
  { id: 'layers', label: 'Layers' },
  { id: 'access', label: 'Access' },
  { id: 'sectors', label: 'Sectors' },
  { id: 'risk', label: 'Risk' },
  { id: 'projects', label: 'Projects' },
  { id: 'outlook', label: 'Outlook' },
  { id: 'compare', label: 'Compare' },
  { id: 'ask', label: 'Ask' },
]
const INK = '#15171b'
const ACCENT = '#0038a8'
const NO_CODES: string[] = []
const EMPTY_IMPACTS = new Map<string, Impact | null>()
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
const impactKey = (p: Project, t: number) => `${p.kind}|${t}|${p.coords.map((c) => c.join(',')).join(';')}`

function AccessLegend({ threshold, measure }: { threshold: number; measure: Measure }) {
  return (
    <div className="pointer-events-none absolute bottom-9 left-2.5 z-10 rounded-md bg-card/95 px-2 py-1.5 text-[11px] text-ink-2 shadow-card">
      <p className="mb-1 font-[550] text-ink">{measure === 'min' ? 'Travel time to nearest' : 'Distance to nearest'}</p>
      {measure === 'min' && (
        <p className="flex items-center gap-1.5 leading-4">
          <span className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: NO_ROUTE_COLOR }} />
          No mapped route
        </p>
      )}
      {[...ACCESS_CLASSES].reverse().map((c) => (
        <p key={c.max} className="flex items-center gap-1.5 leading-4">
          <span className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: c.color }} />
          {c.label(threshold, measure)}
        </p>
      ))}
    </div>
  )
}

function ScoreLegend({ label }: { label: string }) {
  return (
    <div className="pointer-events-none absolute bottom-9 left-2.5 z-10 rounded-md bg-card/95 px-2 py-1.5 text-[11px] text-ink-2 shadow-card">
      <p className="mb-1 font-[550] text-ink">Access score, {label}</p>
      {[...SCORE_CLASSES].reverse().map((c) => (
        <p key={c.min} className="flex items-center gap-1.5 leading-4">
          <span className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: c.color }} />
          {c.label}
        </p>
      ))}
    </div>
  )
}

function BridgeLegend() {
  return (
    <div className="pointer-events-none absolute bottom-9 left-2.5 z-10 rounded-md bg-card/95 px-2 py-1.5 text-[11px] text-ink-2 shadow-card">
      <p className="mb-1 font-[550] text-ink">Detour if the bridge closes</p>
      <p className="flex items-center gap-1.5 leading-4">
        <span className="inline-block size-2.5 rounded-full" style={{ background: CUT_COLOR }} />
        No way round
      </p>
      {[...DETOUR_CLASSES].reverse().map((c) => (
        <p key={c.label} className="flex items-center gap-1.5 leading-4">
          <span className="inline-block size-2.5 rounded-full" style={{ background: c.color }} />
          {c.label}
        </p>
      ))}
      <p className="mt-1 text-muted">Size: people crossing</p>
    </div>
  )
}

function HazardLegend({ id }: { id: HazardId }) {
  const h = hazard(id)
  return (
    <div className="pointer-events-none absolute bottom-9 left-2.5 z-10 rounded-md bg-card/95 px-2 py-1.5 text-[11px] text-ink-2 shadow-card">
      <p className="mb-1 font-[550] text-ink">{h.what.replace(/ \(.*\)$/, '')}</p>
      {h.classes.map((c, i) => ({ c, color: h.colors[i] }))
        .reverse()
        .map(({ c, color }) => (
          <p key={c} className="flex items-center gap-1.5 leading-4">
            {id === 'fault' ? <span className="inline-block w-3.5 border-t-2" style={{ borderColor: color }} /> : <span className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: color }} />}
            {c}
          </p>
        ))}
    </div>
  )
}

export function Infrastructure({ d, setRegion }: { d: Dashboard; setRegion: (c: string) => void }) {
  const [tab, setTab] = useState<Tab>('layers')
  const [chat, setChat] = useState<Chat>(EMPTY_CHAT)
  const [hazardId, setHazardId] = useState<HazardId>('river')
  const [faults, setFaults] = useState<FeatureCollection | null>(null)
  useEffect(() => {
    if (tab !== 'risk' || hazardId !== 'fault' || faults) return
    loadFaults().then((f) => setFaults(f.fc))
  }, [tab, hazardId, faults])
  // The Risk tab shows hazard exposure or bridge criticality
  const [riskMode, setRiskMode] = useState<'hazard' | 'bridges'>('hazard')
  const [bridgeTarget, setBridgeTarget] = useState<BridgeTarget>('hospitals')
  const [bridges, setBridges] = useState<BridgeData | null>(null)
  const showBridges = tab === 'risk' && riskMode === 'bridges'
  useEffect(() => {
    if (!showBridges || bridges) return
    loadBridges().then(setBridges)
  }, [showBridges, bridges])
  const bridgeGeo = useMemo(() => (bridges ? bridgesGeoJSON(bridges, bridgeTarget) : null), [bridges, bridgeTarget])
  const raster = useMemo(() => (tab === 'risk' && riskMode === 'hazard' && hazardId !== 'fault' ? { url: hazardUrl(hazardId), corners: HAZARD_CORNERS, opacity: 0.72 } : null), [tab, riskMode, hazardId])
  const [visible, setVisible] = useState<Record<string, boolean>>(() => Object.fromEntries(INFRA_LAYERS.map((l) => [l.id, l.on])))
  const [population, setPopulation] = useState(false)
  const [heat, setHeat] = useState<string | null>(null)
  const [basis, setBasis] = useState<Basis>('people')
  const [picked, setPicked] = useState<Pick | null>(null)
  const [focus, setFocus] = useState<{ lon: number; lat: number; zoom: number; key: number } | null>(null)
  const toggle = (ids: string[], on: boolean) => setVisible((v) => ({ ...v, ...Object.fromEntries(ids.map((id) => [id, on])) }))

  // Regions to compare with: the user's picks, or the two nearest on RIDI this year
  const [othersRaw, setOthers] = useState<string[] | null>(null)
  const peers = d.rows
    .filter((r) => r.code !== d.selected.code)
    .sort((a, b) => Math.abs(a.RIDI - d.selected.RIDI) - Math.abs(b.RIDI - d.selected.RIDI))
    .slice(0, 2)
    .map((r) => r.code)
  const others = othersRaw && !othersRaw.includes(d.selected.code) ? othersRaw : peers

  // Attribute filters, with per-region totals recomputed for the filtered layers
  const [filters, setFilters] = useState<Filters>({})
  const [filtered, setFiltered] = useState<{ key: string; totals: Record<string, Record<string, number>> }>({ key: '{}', totals: {} })
  const filterKey = JSON.stringify(filters)
  useEffect(() => {
    let live = true
    const active = FILTERS.filter((f) => isActive(filters, f.layer))
    Promise.all(active.map(async (f) => [f.layer, await filteredTotals(f.layer, INFRA_LAYERS.find((l) => l.id === f.layer)!.geom, filters)] as const)).then((rows) => {
      if (live) setFiltered({ key: filterKey, totals: Object.fromEntries(rows) })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey])
  // Access analysis: distances are computed once per facility kind; the threshold only restyles
  // Straight-line km, or minutes by road and ferry; the Outlook tab always works in km
  const [targetId, setTargetIdRaw] = useState('hospitals')
  const [measureRaw, setMeasureRaw] = useState<Measure>('km')
  const [thresholdRaw, setThresholdRaw] = useState(accessTarget('hospitals').km)
  const measure: Measure = tab === 'access' && accessTarget(targetId).min ? measureRaw : 'km'
  const threshold = measure === measureRaw ? thresholdRaw : defaultThreshold(accessTarget(targetId), measure)
  const setThreshold = setThresholdRaw
  const setTargetId = (id: string) => {
    const t = accessTarget(id)
    const m = t.min ? measureRaw : 'km'
    setTargetIdRaw(id)
    setMeasureRaw(m)
    setThresholdRaw(defaultThreshold(t, m))
  }
  const setMeasure = (m: Measure) => {
    setMeasureRaw(m)
    setThresholdRaw(defaultThreshold(accessTarget(targetId), m))
  }
  const [access, setAccess] = useState<{ a: Access; geo: FeatureCollection } | null>(null)
  useEffect(() => {
    if (tab !== 'access' && tab !== 'outlook') return
    let live = true
    computeAccess(targetId, measure)
      .then(async (a) => ({ a, geo: await accessGeoJSON(a) }))
      .then((r) => live && setAccess(r))
    return () => {
      live = false
    }
  }, [tab, targetId, measure])
  const accessReady = access && access.a.target.id === targetId && access.a.measure === measure ? access : null

  // Access by sector: the chosen sector's score per cell
  const [sector, setSector] = useState<SectorChoice>('overall')
  const [sectorGeo, setSectorGeo] = useState<{ s: SectorChoice; geo: FeatureCollection } | null>(null)
  useEffect(() => {
    if (tab !== 'sectors') return
    let live = true
    sectorGeoJSON(sector).then((geo) => live && setSectorGeo({ s: sector, geo }))
    return () => {
      live = false
    }
  }, [tab, sector])
  const sectorReady = sectorGeo && sectorGeo.s === sector ? sectorGeo.geo : null
  const sectorLabel = sector === 'overall' ? 'all seven sectors' : SECTORS.find((s) => s.key === sector)!.name.toLowerCase()

  // Projects: a pipeline kept in this browser, and the one being drawn or edited
  const [pipeline, setPipeline] = useState<Project[]>(loadPipeline)
  const [draft, setDraft] = useState<Project | null>(null)
  const [placing, setPlacing] = useState(false)
  useEffect(() => savePipeline(pipeline), [pipeline])
  const thresholdFor = useCallback((t: string) => (t === targetId && measure === 'km' ? threshold : accessTarget(t).km), [targetId, threshold, measure])
  const tOf = (p: Project) => thresholdFor(projectKind(p.kind).target ?? '')

  const [draftImpact, setDraftImpact] = useState<{ key: string; impact: Impact | null; cells: FeatureCollection } | null>(null)
  const draftKey = draft ? impactKey(draft, tOf(draft)) : ''
  useEffect(() => {
    if (!draft || !draftKey) return
    let live = true
    projectImpact(draft, thresholdFor).then(async (impact) => {
      const cells = impact?.served.size ? await cellsGeoJSON(await loadPopulation(), impact.served.keys()) : EMPTY
      if (live) setDraftImpact({ key: draftKey, impact, cells })
    })
    return () => {
      live = false
    }
    // draftKey captures every field of the draft that changes the impact
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, thresholdFor])
  const draftReady = draftImpact && draftImpact.key === draftKey ? draftImpact : null

  const [pipeImpacts, setPipeImpacts] = useState<{ key: string; impacts: Map<string, Impact | null>; served: Map<string, number> } | null>(null)
  const pipeKey = pipeline.map((p) => `${p.id}:${impactKey(p, tOf(p))}`).join('/')
  useEffect(() => {
    if (!pipeline.length) return
    let live = true
    Promise.all(pipeline.map(async (p) => ({ p, impact: await projectImpact(p, thresholdFor) }))).then(async (items) => {
      const served = await pipelineServed(items)
      if (live) setPipeImpacts({ key: pipeKey, impacts: new Map(items.map((x) => [x.p.id, x.impact])), served })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipeKey])

  // Site suggestions, valid only for the facility kind, threshold and region they were made for
  const [suggestion, setSuggestion] = useState<{ key: string; sites: Site[]; beyond: number; k: number } | null>(null)
  const suggestKey = `${targetId}|${measure}|${threshold}|${d.selected.code}`
  const liveSuggestion = suggestion && suggestion.key === suggestKey ? suggestion : null
  const onSuggest = (k: number) => {
    if (!accessReady || measure !== 'km') return
    setSuggestion({ key: suggestKey, k, ...suggestSites(accessReady.a, threshold, d.selected.code, k) })
  }
  const onAdopt = () => {
    if (!liveSuggestion) return
    const kind = PROJECT_KINDS.find((k) => k.target === targetId)
    if (!kind) return
    const added: Project[] = liveSuggestion.sites.map((g, i) => ({
      id: newId(),
      name: `Suggested ${kind.label.toLowerCase()} ${i + 1}, ${d.selected.code}`,
      kind: kind.id,
      status: 'Proposed',
      cost: null,
      year: null,
      coords: [[Math.round(g.lon * 1e5) / 1e5, Math.round(g.lat * 1e5) / 1e5]],
    }))
    setPipeline((ps) => [...ps, ...added])
    setSuggestion(null)
    setTab('projects')
  }

  const onMapClick = useCallback(
    (lon: number, lat: number) => {
      if (!draft) return
      const r = (v: number) => Math.round(v * 1e5) / 1e5
      if (projectKind(draft.kind).geom === 'point') {
        setDraft({ ...draft, coords: [[r(lon), r(lat)]] })
        setPlacing(false)
      } else setDraft({ ...draft, coords: [...draft.coords, [r(lon), r(lat)]] })
    },
    [draft],
  )

  const accessTip = useCallback(
    (p: Record<string, unknown>) => (
      <ChartTooltipBox
        title={`${people(Number(p.p))} people`}
        rows={[
          { label: `To nearest ${targetNoun(accessTarget(targetId))}`, value: fmtDist(Number(p.km), measure) },
          { label: 'Region', value: String(p.r) },
        ]}
      />
    ),
    [targetId, measure],
  )
  const projectTip = useCallback(
    (p: Record<string, unknown>) => <ChartTooltipBox title={String(p.name)} rows={[{ label: String(p.kind), value: String(p.status) }]} />,
    [],
  )
  const overlays = useMemo<Overlay[]>(() => {
    const out: Overlay[] = []
    if (tab === 'sectors' && sectorReady)
      out.push({
        id: 'sectors',
        data: sectorReady,
        type: 'fill',
        paint: scorePaint(),
        place: 'under',
        tip: (p) => <ChartTooltipBox title={`${people(Number(p.p))} people`} rows={[{ label: `Access score, ${sectorLabel}`, value: `${p.s} of 100` }, { label: 'Region', value: String(p.r) }]} />,
      })
    if (tab === 'access' && accessReady) out.push({ id: 'access', data: accessReady.geo, type: 'fill', paint: accessPaint(threshold), place: 'under', tip: accessTip })
    if (tab === 'access' && liveSuggestion?.sites.length) {
      const data: FeatureCollection = {
        type: 'FeatureCollection',
        features: liveSuggestion.sites.map((g, i) => ({ type: 'Feature', properties: { n: String(i + 1) }, geometry: { type: 'Point', coordinates: [g.lon, g.lat] } })),
      }
      out.push({
        id: 'sites-reach',
        data: { type: 'FeatureCollection', features: liveSuggestion.sites.map((g) => circle(g.lon, g.lat, threshold)) },
        type: 'line',
        paint: { 'line-color': INK, 'line-width': 1.25, 'line-dasharray': [3, 2] },
      })
      out.push({ id: 'sites', data, type: 'circle', paint: { 'circle-radius': 9, 'circle-color': INK, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      out.push({
        id: 'sites-n',
        data,
        type: 'symbol',
        layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'text-color': '#fff' },
      })
    }
    if (showBridges && bridgeGeo && bridges)
      out.push({
        id: 'bridges-critical',
        data: bridgeGeo,
        type: 'circle',
        paint: bridgesPaint(),
        tip: (p) => (
          <ChartTooltipBox
            title={String(p.name || 'Unnamed bridge')}
            rows={[
              { label: 'People crossing', value: people(Number(p.p)) },
              { label: 'If closed', value: Number(p.d) < 0 ? 'No way round' : fmtDetour(Number(p.d), bridges.detourCap) },
              { label: 'Length', value: `${nf.format(Number(p.m))} m` },
            ]}
          />
        ),
      })
    if (tab === 'risk' && riskMode === 'hazard' && hazardId === 'fault' && faults)
      out.push({
        id: 'faults',
        data: faults,
        type: 'line',
        paint: { 'line-color': hazard('fault').colors[0], 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.2, 10, 2.5] },
        tip: (p) => <ChartTooltipBox title={String(p.name || 'Active fault')} rows={p.slip ? [{ label: 'Slip', value: String(p.slip) }] : []} />,
      })
    const saved = pipeline.filter((p) => p.id !== draft?.id && p.coords.length)
    const fc = (ps: Project[], geom: 'point' | 'line'): FeatureCollection => ({
      type: 'FeatureCollection',
      features: ps.filter((p) => projectKind(p.kind).geom === geom && p.coords.length >= (geom === 'point' ? 1 : 2)).map(projectFeature),
    })
    out.push({ id: 'pipe-lines', data: fc(saved, 'line'), type: 'line', paint: { 'line-color': INK, 'line-width': 3, 'line-dasharray': [2, 1] }, layout: { 'line-cap': 'round' }, tip: projectTip })
    out.push({
      id: 'pipe-points',
      data: fc(saved, 'point'),
      type: 'circle',
      paint: { 'circle-radius': 6.5, 'circle-color': INK, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
      tip: projectTip,
    })
    if (tab === 'projects' && draft) {
      const kind = projectKind(draft.kind)
      const T = tOf(draft)
      out.push({ id: 'draft-served', data: draftReady?.cells ?? EMPTY, type: 'fill', paint: { 'fill-color': ACCENT, 'fill-opacity': 0.32 }, place: 'under' })
      out.push({
        id: 'draft-reach',
        data: kind.geom === 'point' && kind.target && draft.coords.length ? { type: 'FeatureCollection', features: [circle(draft.coords[0][0], draft.coords[0][1], T)] } : EMPTY,
        type: 'line',
        paint: { 'line-color': ACCENT, 'line-width': 1.5, 'line-dasharray': [3, 2] },
      })
      out.push({
        id: 'draft-line',
        data: kind.geom === 'line' && draft.coords.length >= 2 ? { type: 'FeatureCollection', features: [projectFeature(draft)] } : EMPTY,
        type: 'line',
        paint: { 'line-color': ACCENT, 'line-width': 3.5 },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      })
      out.push({
        id: 'draft-points',
        data: {
          type: 'FeatureCollection',
          features: draft.coords.map((c, i) => ({ type: 'Feature', properties: { end: kind.geom === 'point' || i === 0 || i === draft.coords.length - 1 ? 1 : 0 }, geometry: { type: 'Point', coordinates: c } })),
        },
        type: 'circle',
        paint: {
          'circle-radius': ['case', ['==', ['get', 'end'], 1], kind.geom === 'point' ? 7 : 4.5, 3],
          'circle-color': ACCENT,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 2,
        },
      })
    }
    return out
    // tOf reads thresholdFor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, accessReady, targetId, threshold, accessTip, pipeline, draft, draftReady, projectTip, thresholdFor, liveSuggestion, hazardId, faults, showBridges, bridgeGeo, bridges, riskMode, sectorReady, sectorLabel])
  // In access mode the map shows only the facilities being measured, over major roads for context
  const mapVisible = useMemo(
    () =>
      tab === 'access'
        ? Object.fromEntries(INFRA_LAYERS.map((l) => [l.id, accessTarget(targetId).layers.includes(l.id) || (l.id === 'roads' && !!visible.roads)]))
        : showBridges
          ? Object.fromEntries(INFRA_LAYERS.map((l) => [l.id, l.id === 'bridges' || l.id === 'roads']))
          : visible,
    [tab, targetId, visible, showBridges],
  )

  const fly = useCallback((lon: number, lat: number, zoom: number) => setFocus({ lon, lat, zoom, key: Math.random() }), [])
  const pickBridge = (b: Bridge) => {
    const layer = INFRA_LAYERS.find((l) => l.id === 'bridges')!
    setPicked({ layer, props: { name: b.name ?? undefined, kind: b.kind, m: b.m, r: b.r }, lon: b.lon, lat: b.lat })
    if (b.r !== d.selected.code) setRegion(b.r)
    fly(b.lon, b.lat, 13)
  }
  const onSearch = (h: SearchHit) => {
    if (!visible[h.layer.id]) toggle([h.layer.id], true)
    setPicked({ layer: h.layer, props: { name: h.name, r: h.region }, lon: h.lon, lat: h.lat })
    // The search index keeps only names; fetch the point's full attributes (capacity, kind) for its card
    if (h.layer.geom === 'point')
      loadLayer(h.layer.id).then((fc) => {
        const f = fc.features.find((x) => {
          const c = x.geometry.type === 'Point' ? x.geometry.coordinates : null
          return c && x.properties?.name === h.name && Math.abs(c[0] - h.lon) < 1e-4 && Math.abs(c[1] - h.lat) < 1e-4
        })
        if (f) setPicked((cur) => (cur && cur.lon === h.lon && cur.lat === h.lat ? { ...cur, props: { ...f.properties } } : cur))
      })
    if (h.region && h.region !== d.selected.code) setRegion(h.region)
    fly(h.lon, h.lat, h.layer.geom === 'line' ? 12 : 14)
  }

  // On the Access tab, a transmission line target shows only the lines it measures to
  const lineTarget = tab === 'access' ? accessTarget(targetId).line : undefined
  const mapFilters = useMemo(() => {
    const out: Record<string, unknown[] | null> = Object.fromEntries(FILTERS.map((f) => [f.layer, mapFilter(filters, f.layer)]))
    if (lineTarget) {
      const atLeast = ['>=', ['to-number', ['get', 'kv'], 0], lineTarget.minKv]
      out[lineTarget.layer] = lineTarget.minKv <= 69 ? ['any', ['!', ['has', 'kv']], atLeast] : atLeast
    }
    // and an airport target only the airports with scheduled flights
    if (tab === 'access' && targetId === 'airports')
      out.airports = ['any', ['in', ['get', 'ref'], ['literal', scheduled.iata]], ['in', ['get', 'name'], ['literal', scheduled.names]]]
    return out
  }, [filters, lineTarget, tab, targetId])

  const sel = d.selected
  const codes = d.rows.map((r) => r.code)
  const pop = regionPop(sel.code)
  const area = infraArea(sel.code)

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[minmax(0,1fr)_380px]">
      <Figure
        label="Map 1"
        title={showBridges ? `Road bridges by the detour if closed, sized by the people whose fastest route to a ${bridgeTarget === 'hospitals' ? 'hospital' : 'town centre'} crosses them` : tab === 'risk' ? `${hazard(hazardId).what.replace(/ \(.*\)$/, '')}, with infrastructure in OpenStreetMap` : tab === 'access' ? `${measure === 'min' ? 'Travel time by road and ferry' : 'Distance'} to the nearest ${targetNoun(accessTarget(targetId))}, people in ${POP_YEAR}` : tab === 'sectors' ? `Access score out of 100, ${sectorLabel}, people in ${POP_YEAR}` : `Infrastructure in OpenStreetMap, ${extractLabel().replace(/^\d+ /, '')}`}
        subtitle={tab === 'compare' ? `${sel.name} outlined; ${others.join(' and ')} dashed.` : tab === 'projects' && placing ? 'Click the map to place the project.' : showBridges ? `${sel.name} outlined. Hover a bridge for its people and detour; click one, or a row in the list, for its card.` : tab === 'risk' ? `${sel.name} outlined. Click any facility for the hazards at its site and its coordinates for HazardHunterPH.` : tab === 'sectors' ? `${sel.name} outlined. Darker cells score lower; hover a cell for its score and people.` : tab === 'access' ? `${sel.name} outlined. Shading is ${measure === 'min' ? 'travel time by road and ferry' : 'straight-line distance'} to the nearest ${targetNoun(accessTarget(targetId))}; hover a cell for its people.` : `${sel.name} outlined. Search or click any feature for details; switch layers on in the table.`}
        controls={
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {provinceLabs(sel.code).length > 0 && (
              <Select
                label={`Road network lab for a province in ${sel.code}, opens in GeoLibre`}
                hideLabel
                value=""
                options={[{ value: '', label: 'Province lab' }, ...provinceLabs(sel.code).map((p) => ({ value: p.slug, label: p.name }))]}
                onChange={(v) => v && window.open(provinceLabUrl(v), '_blank', 'noopener,noreferrer')}
                className="shrink-0 shadow-none"
              />
            )}
            <a
              href={GEOLIBRE_STORY_URL}
              target="_blank"
              rel="noreferrer"
              title="A guided story in GeoLibre: who is far from a hospital, the bridges and hazards in the way, and where new hospitals would reach the most people"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-[500] whitespace-nowrap text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink"
            >
              Story <ExternalLink size={13} strokeWidth={1.75} aria-hidden />
            </a>
            <a
              href={GEOLIBRE_URL}
              target="_blank"
              rel="noreferrer"
              title="Open the regional analysis, access, planning, hazards and infrastructure in GeoLibre, a free browser GIS, with controls to set travel times, new hospitals and hazards, charts, and a printable report"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-[500] whitespace-nowrap text-ink-2 shadow-card transition-colors duration-150 hover:bg-raised hover:text-ink"
            >
              Open in GeoLibre <ExternalLink size={13} strokeWidth={1.75} aria-hidden />
            </a>
          </div>
        }
        notes={`Shows what volunteers have mapped, not an official inventory; coverage differs by region, so a gap can mean unmapped as well as absent. ${measure === 'min' ? 'Travel times are modelled over the mapped roads and ferry routes at set speeds by road class, with no traffic or road condition.' : 'Distances are straight-line.'} Regions outside the comparison set are greyed.`}
        source={`© OpenStreetMap contributors (ODbL), extract of ${extractLabel()}; population: Kontur Population ${POP_YEAR} (CC BY 4.0); power capacity: Department of Energy plant and project lists, October 2026; solar and wind resource: Global Solar Atlas 2.0 (Solargis, World Bank/ESMAP) and Global Wind Atlas 3.0 (DTU, World Bank/ESMAP), CC BY 4.0; hazards: Aqueduct Floods (WRI, CC BY 4.0), NASA Global Landslide Susceptibility, STORM typhoon wind (Bloemendaal et al., CC0), GEM Global Active Faults (CC BY-SA 4.0); basemap OpenFreeMap, © OpenMapTiles. Boundaries: philippines-json-maps (MIT).`}
        bodyClassName="h-[460px] lg:h-auto"
        vector={false}
      >
        <InfraMap
          visible={mapVisible}
          population={population && tab === 'layers'}
          heat={tab === 'layers' ? heat : null}
          overlays={overlays}
          filters={mapFilters}
          also={tab === 'compare' ? others : NO_CODES}
          clickMode={tab === 'projects' && placing}
          onMapClick={onMapClick}
          raster={raster}
          selected={sel.code}
          inSet={codes}
          onSelect={setRegion}
          onPick={setPicked}
          picked={picked}
          focus={focus}
        >
          <MapSearch onFacility={onSearch} onRegion={setRegion} />
          {picked && <FeatureCard key={`${picked.layer.id}${picked.lon}${picked.lat}`} pick={picked} onClose={() => setPicked(null)} onZoom={() => fly(picked.lon, picked.lat, 15)} />}
          {tab === 'access' && <AccessLegend threshold={threshold} measure={measure} />}
          {tab === 'risk' && (showBridges ? <BridgeLegend /> : <HazardLegend id={hazardId} />)}
          {tab === 'sectors' && <ScoreLegend label={sectorLabel} />}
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
        <div role="tablist" aria-label="Planning tools" className="-mx-1 flex gap-3.5 border-b border-line px-1">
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
          <LayersTab d={d} basis={basis} visible={visible} toggle={toggle} population={population} setPopulation={setPopulation} heat={heat} setHeat={setHeat} filters={filters} setFilters={setFilters} filtered={filtered.key === filterKey ? filtered.totals : {}} />
        )}
        {tab === 'access' && (
          <AccessTab
            d={d}
            setRegion={setRegion}
            targetId={targetId}
            setTargetId={setTargetId}
            threshold={threshold}
            setThreshold={setThreshold}
            measure={measure}
            setMeasure={setMeasure}
            access={accessReady?.a ?? null}
            onZoom={(lon, lat) => fly(lon, lat, 10)}
            suggestion={liveSuggestion}
            onSuggest={onSuggest}
            onAdopt={onAdopt}
          />
        )}
        {tab === 'risk' && (
          <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
            <Segmented<'hazard' | 'bridges'>
              label="Risk view"
              value={riskMode}
              onChange={setRiskMode}
              options={[
                { value: 'hazard', label: 'Hazard exposure' },
                { value: 'bridges', label: 'Critical bridges' },
              ]}
            />
            {riskMode === 'hazard' ? (
              <RiskTab d={d} hazardId={hazardId} setHazardId={setHazardId} setRegion={setRegion} />
            ) : (
              <BridgesView d={d} setRegion={setRegion} data={bridges} target={bridgeTarget} setTarget={setBridgeTarget} onPick={pickBridge} />
            )}
          </div>
        )}
        {tab === 'sectors' && <SectorsTab d={d} sector={sector} setSector={setSector} setRegion={setRegion} />}
        {tab === 'compare' && <CompareTab d={d} others={others} setOthers={setOthers} />}
        {tab === 'ask' && (
          <Suspense fallback={<p className="text-[12px] text-muted">Loading…</p>}>
            <AssistantTab
              d={d}
              chat={chat}
              setChat={setChat}
              pipeline={pipeline}
              impacts={pipeImpacts?.key === pipeKey ? pipeImpacts.impacts : EMPTY_IMPACTS}
              setRegion={setRegion}
              fly={fly}
            />
          </Suspense>
        )}
        {tab === 'outlook' && (
          <OutlookTab
            d={d}
            access={accessReady && measure === 'km' ? accessReady.a : null}
            threshold={threshold}
            pipeline={pipeline}
            impacts={pipeImpacts?.key === pipeKey ? pipeImpacts.impacts : EMPTY_IMPACTS}
          />
        )}
        {tab === 'projects' && (
          <ProjectsTab
            pipeline={pipeline}
            setPipeline={setPipeline}
            draft={draft}
            setDraft={setDraft}
            placing={placing}
            setPlacing={setPlacing}
            impact={draftReady?.impact ?? null}
            impactPending={!!draft && !draftReady}
            served={pipeImpacts?.key === pipeKey ? pipeImpacts.served : new Map()}
            impacts={pipeImpacts?.key === pipeKey ? pipeImpacts.impacts : new Map()}
            onZoom={(p) => {
              const c = p.coords[Math.floor(p.coords.length / 2)]
              if (c) fly(c[0], c[1], projectKind(p.kind).geom === 'point' ? 12 : 10)
            }}
          />
        )}
      </Panel>
    </div>
  )
}
