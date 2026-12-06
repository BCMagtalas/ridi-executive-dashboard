import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AttributionControl,
  Map as MlMap,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type MapMouseEvent,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { FeatureCollection } from 'geojson'
import { POP_CLASSES, PH, REGION_BOUNDS, regions } from '../lib/infraMapStyle'
import { INFRA_LAYERS, infraTotal, type InfraLayer } from '../lib/infra'
import { loadLayer, loadPopulation, populationGeoJSON } from '../lib/infraData'
import { regionByCode } from '../lib/data'
import { TipLayer } from '../charts/kit'
import type { Tip } from '../charts/hooks'
import { INK } from '../charts/theme'
import { ChartTooltipBox } from './ui'

// The bundler moves MapLibre, so tell it where its worker file ended up
setWorkerUrl(workerUrl)

const BASEMAP = 'https://tiles.openfreemap.org/styles/positron'

const pointRadius = (size: number) => ['interpolate', ['linear'], ['zoom'], 4, size * 0.55, 8, size, 13, size * 1.9]
// Power plants matched to the DOE list grow with installed capacity: area roughly with MW, up to three times the base
const capacityRadius = (size: number) => {
  const k = ['+', 1, ['min', 2, ['/', ['sqrt', ['to-number', ['get', 'mw'], 0]], 15]]]
  return ['interpolate', ['linear'], ['zoom'], 4, ['*', size * 0.55, k], 8, ['*', size, k], 13, ['*', size * 1.9, k]]
}

export interface Pick {
  layer: InfraLayer
  props: Record<string, unknown>
  lon: number
  lat: number
}

/** Extra GeoJSON drawn on the map by the planning tools */
export interface Overlay {
  id: string
  data: FeatureCollection
  type: 'fill' | 'line' | 'circle' | 'symbol'
  paint?: Record<string, unknown>
  layout?: Record<string, unknown>
  /** under: below the infrastructure layers (area shading); over: above everything */
  place?: 'under' | 'over'
  /** Hover content for a feature of this overlay */
  tip?: (props: Record<string, unknown>) => ReactNode
}

function hoverTip(layer: InfraLayer, props: Record<string, unknown>) {
  const r = props.r ? regionByCode[String(props.r)] : null
  return (
    <ChartTooltipBox
      title={props.name ? String(props.name) : <span className="font-normal text-muted">No name in OpenStreetMap</span>}
      rows={[{ label: layer.name, value: r ? r.code : '' }, ...(props.mw ? [{ label: 'Installed, DOE', value: `${Number(props.mw).toLocaleString('en-US')} MW` }] : [])]}
    />
  )
}

/** OpenStreetMap infrastructure and the population grid on a MapLibre basemap */
export function InfraMap({
  visible,
  population,
  heat,
  selected,
  inSet,
  onSelect,
  onPick,
  picked,
  focus,
  overlays = [],
  filters = {},
  also = [],
  clickMode,
  onMapClick,
  raster = null,
  children,
}: {
  visible: Record<string, boolean>
  population: boolean
  /** Point layer drawn as a heatmap instead of dots */
  heat: string | null
  selected: string
  inSet: string[]
  onSelect: (code: string) => void
  onPick: (p: Pick | null) => void
  picked: Pick | null
  focus: { lon: number; lat: number; zoom: number; key: number } | null
  overlays?: Overlay[]
  /** MapLibre filter per infrastructure layer; null or missing shows everything */
  filters?: Record<string, unknown[] | null>
  /** Regions outlined as comparisons, dashed */
  also?: string[]
  /** When set, clicks go to onMapClick instead of picking features */
  clickMode?: boolean
  onMapClick?: (lon: number, lat: number) => void
  /** An image over the land, such as a hazard map: its URL and corners (north-west first) */
  raster?: { url: string; corners: [number, number][]; opacity?: number } | null
  children?: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState<string[]>([])
  const [tip, setTip] = useState<Tip | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  // Loading notes are set from promise callbacks, never synchronously inside an effect
  const track = useCallback((id: string, p: Promise<unknown>) => {
    queueMicrotask(() => setLoading((l) => [...l, id]))
    p.finally(() => setLoading((l) => l.filter((x) => x !== id)))
  }, [])
  const handlers = useRef({ onSelect, onPick, onMapClick, clickMode })
  useEffect(() => {
    handlers.current = { onSelect, onPick, onMapClick, clickMode }
  }, [onSelect, onPick, onMapClick, clickMode])

  useEffect(() => {
    const el = box.current!
    const map = new MlMap({
      container: el,
      style: BASEMAP,
      bounds: PH,
      fitBoundsOptions: { padding: 12 },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxZoom: 17,
      minZoom: 4,
      // Keeps the canvas readable for the PNG export
      canvasContextAttributes: { preserveDrawingBuffer: true },
    })
    map.touchZoomRotate.disableRotation()
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.addControl(new ScaleControl({ unit: 'metric', maxWidth: 90 }), 'bottom-left')
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    mapRef.current = map

    map.on('load', () => {
      // Quiet the basemap so the layers carry the colour
      for (const l of map.getStyle().layers ?? []) {
        if (l.type === 'symbol' && /poi|housenumber|road/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', 'none')
      }
      // Warm the basemap to the page's paper, with a quiet indigo-grey sea
      const tint: Record<string, [string, string]> = {
        background: ['background-color', '#f3ecdd'],
        road_area_pier: ['fill-color', '#f3ecdd'],
        water: ['fill-color', '#c9d4d6'],
        park: ['fill-color', '#e7e3cd'],
        landcover_wood: ['fill-color', '#e1ddc5'],
        landuse_residential: ['fill-color', '#ede4d1'],
        building: ['fill-color', '#e9e0cc'],
      }
      for (const [id, [prop, colour]] of Object.entries(tint)) if (map.getLayer(id)) map.setPaintProperty(id, prop as never, colour as never)
      const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }
      map.addSource('population', { type: 'geojson', data: empty })
      map.addLayer({
        id: 'population',
        type: 'fill',
        source: 'population',
        layout: { visibility: 'none' },
        paint: {
          'fill-color': ['step', ['get', 'd'], ...POP_CLASSES.flatMap((c, i) => (i === 0 ? [c.color] : [c.min, c.color]))] as never,
          'fill-opacity': 0.72,
        },
      })
      // Anchors that keep layer order stable as layers load: population < overlays under < lines < infra points < veil < over
      map.addLayer({ id: 'anchor-lines', type: 'background', paint: { 'background-opacity': 0 } })
      map.addLayer({ id: 'anchor-infra', type: 'background', paint: { 'background-opacity': 0 } })
      map.addSource('regions', { type: 'geojson', data: regions })
      map.addLayer({ id: 'region-fill', type: 'fill', source: 'regions', paint: { 'fill-color': '#000', 'fill-opacity': 0 } })
      map.addLayer({ id: 'region-out', type: 'fill', source: 'regions', paint: { 'fill-color': '#f3ecdd', 'fill-opacity': 0.78 }, filter: ['==', 'code', ''] })
      map.addLayer({ id: 'region-line', type: 'line', source: 'regions', paint: { 'line-color': '#a39882', 'line-width': 0.6 } })
      map.addLayer({ id: 'region-also', type: 'line', source: 'regions', paint: { 'line-color': INK, 'line-width': 1.5, 'line-dasharray': [2, 1.5] }, filter: ['==', 'code', ''] })
      map.addLayer({ id: 'region-sel', type: 'line', source: 'regions', paint: { 'line-color': INK, 'line-width': 1.75 }, filter: ['==', 'code', ''] })
      map.addSource('picked', { type: 'geojson', data: empty })
      map.addLayer({
        id: 'picked',
        type: 'circle',
        source: 'picked',
        paint: { 'circle-radius': 9, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': INK, 'circle-stroke-width': 2 },
      })

      map.on('click', (e: MapMouseEvent) => {
        const h = handlers.current
        if (h.clickMode) {
          h.onMapClick?.(e.lngLat.lng, e.lngLat.lat)
          return
        }
        const ids = INFRA_LAYERS.filter((l) => map.getLayer(l.id)).map((l) => l.id)
        const box: [[number, number], [number, number]] = [
          [e.point.x - 4, e.point.y - 4],
          [e.point.x + 4, e.point.y + 4],
        ]
        const hit = map.queryRenderedFeatures(box, { layers: ids })[0]
        if (hit) {
          const layer = INFRA_LAYERS.find((l) => l.id === hit.layer.id)!
          const c = hit.geometry.type === 'Point' ? (hit.geometry.coordinates as number[]) : [e.lngLat.lng, e.lngLat.lat]
          h.onPick({ layer, props: hit.properties ?? {}, lon: c[0], lat: c[1] })
          return
        }
        h.onPick(null)
        const region = map.queryRenderedFeatures(e.point, { layers: ['region-fill'] })[0]
        const code = region?.properties?.code
        if (code) h.onSelect(code)
      })
      setReady(true)
    })

    const ro = new ResizeObserver(([entry]) => {
      map.resize()
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height })
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      map.remove()
      mapRef.current = null
    }
  }, [])

  // Layers load the first time they are switched on
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    for (const L of INFRA_LAYERS) {
      const on = !!visible[L.id]
      if (map.getSource(L.id)) {
        const show = on && heat !== L.id
        map.setLayoutProperty(L.id, 'visibility', show ? 'visible' : 'none')
        if (map.getLayer(`${L.id}-heat`)) map.setLayoutProperty(`${L.id}-heat`, 'visibility', on && heat === L.id ? 'visible' : 'none')
        continue
      }
      if (!on) continue
      map.addSource(L.id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      if (L.geom === 'line') {
        const w = L.width ?? 1
        // Road class and line voltage set the stroke weight
        const weight =
          L.id === 'roads'
            ? ['match', ['get', 'kind'], 'motorway', 2.2, 'trunk', 1.5, 1]
            : L.id === 'power_lines'
              ? ['step', ['to-number', ['get', 'voltage'], 0], 1, 100000, 1.5, 300000, 2.2]
              : 1
        map.addLayer(
          {
            id: L.id,
            type: 'line',
            source: L.id,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': L.color,
              'line-width': ['interpolate', ['linear'], ['zoom'], 5, ['*', w, weight], 12, ['*', w * 2.4, weight]] as never,
              ...(L.dash ? { 'line-dasharray': [2, 1.5] } : {}),
            },
          },
          'anchor-infra',
        )
      } else {
        map.addLayer(
          {
            id: L.id,
            type: 'circle',
            source: L.id,
            paint: {
              'circle-color': L.color,
              'circle-radius': (L.id === 'power_plants' ? capacityRadius(L.size ?? 2) : pointRadius(L.size ?? 2)) as never,
              'circle-stroke-color': '#ffffff',
              'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 10, 1] as never,
            },
          },
          'region-fill',
        )
        map.addLayer(
          {
            id: `${L.id}-heat`,
            type: 'heatmap',
            source: L.id,
            layout: { visibility: 'none' },
            paint: {
              // Dense layers (50,000 schools) would saturate into one blanket: weight each point down by the layer's size
              'heatmap-weight': Math.min(1, (250 / Math.max(1, infraTotal(L.id))) ** 0.3),
              'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 5, 9, 14, 13, 26] as never,
              'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 12, 2.5] as never,
              'heatmap-opacity': 0.85,
              'heatmap-color': [
                'interpolate',
                ['linear'],
                ['heatmap-density'],
                0,
                'rgba(255,255,255,0)',
                0.15,
                `${L.color}33`,
                0.5,
                `${L.color}99`,
                1,
                L.color,
              ] as never,
            },
          },
          'anchor-infra',
        )
      }
      const show = (e: MapLayerMouseEvent) => {
        if (handlers.current.clickMode) return
        map.getCanvas().style.cursor = 'pointer'
        const f = e.features?.[0]
        if (f) setTip({ x: e.point.x, y: e.point.y, content: hoverTip(L, f.properties ?? {}) })
      }
      map.on('mousemove', L.id, show)
      map.on('mouseleave', L.id, () => {
        map.getCanvas().style.cursor = handlers.current.clickMode ? 'crosshair' : ''
        setTip(null)
      })
      track(
        L.id,
        loadLayer(L.id).then((fc) => (map.getSource(L.id) as GeoJSONSource | undefined)?.setData(fc)),
      )
      map.setLayoutProperty(L.id, 'visibility', heat === L.id ? 'none' : 'visible')
      if (map.getLayer(`${L.id}-heat`)) map.setLayoutProperty(`${L.id}-heat`, 'visibility', heat === L.id ? 'visible' : 'none')
    }
    // Points draw above lines; larger facilities above smaller ones
    for (const L of [...INFRA_LAYERS].filter((l) => l.geom === 'point' && map.getLayer(l.id)).sort((a, b) => (a.size ?? 0) - (b.size ?? 0)))
      map.moveLayer(L.id, 'region-out')
  }, [visible, heat, ready, track])

  // Population grid, loaded the first time it is shown
  const popLoaded = useRef(false)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    map.setLayoutProperty('population', 'visibility', population ? 'visible' : 'none')
    const src = map.getSource('population') as GeoJSONSource
    if (population && !popLoaded.current) {
      popLoaded.current = true
      track(
        'population',
        loadPopulation()
          .then(populationGeoJSON)
          .then((fc) => src.setData(fc)),
      )
    }
  }, [population, ready, track])

  // A raster image under the overlays, drawn cell by cell so its classes stay crisp
  const rasterKey = raster ? `${raster.url}|${raster.opacity ?? 0.75}` : ''
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    if (map.getLayer('raster')) map.removeLayer('raster')
    if (map.getSource('raster')) map.removeSource('raster')
    if (!raster) return
    map.addSource('raster', { type: 'image', url: raster.url, coordinates: raster.corners as never })
    map.addLayer({ id: 'raster', type: 'raster', source: 'raster', paint: { 'raster-opacity': raster.opacity ?? 0.75, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, 'anchor-lines')
    // the key holds everything about the raster that changes the map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rasterKey, ready])

  // Overlays from the planning tools
  const shown = useRef(new Set<string>())
  const overlayTips = useRef(new Map<string, Overlay['tip']>())
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    for (const o of overlays) overlayTips.current.set(`ov-${o.id}`, o.tip)
    const want = new Set(overlays.map((o) => `ov-${o.id}`))
    for (const id of shown.current)
      if (!want.has(id)) {
        if (map.getLayer(id)) map.removeLayer(id)
        if (map.getSource(id)) map.removeSource(id)
        shown.current.delete(id)
      }
    for (const o of overlays) {
      const id = `ov-${o.id}`
      const src = map.getSource(id) as GeoJSONSource | undefined
      if (src) src.setData(o.data)
      else {
        map.addSource(id, { type: 'geojson', data: o.data })
        map.addLayer(
          { id, type: o.type, source: id, paint: (o.paint ?? {}) as never, layout: (o.layout ?? {}) as never } as never,
          o.place === 'under' ? 'anchor-lines' : 'picked',
        )
        shown.current.add(id)
        map.on('mousemove', id, (e: MapLayerMouseEvent) => {
          const tip = overlayTips.current.get(id)
          if (!tip || handlers.current.clickMode) return
          // Leave the tooltip to whatever is drawn above the overlay
          const top = map.queryRenderedFeatures(e.point).find((f) => f.layer.id.startsWith('ov-') || INFRA_LAYERS.some((l) => l.id === f.layer.id))
          if (top && top.layer.id !== id) return
          const f = e.features?.[0]
          if (f) setTip({ x: e.point.x, y: e.point.y, content: tip(f.properties ?? {}) })
        })
        map.on('mouseleave', id, () => setTip(null))
      }
      if (o.paint) for (const [k, v] of Object.entries(o.paint)) map.setPaintProperty(id, k as never, v as never)
    }
  }, [overlays, ready])

  // Attribute filters; a layer added later picks its filter up when this runs again
  const filterKey = JSON.stringify(filters)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    for (const L of INFRA_LAYERS) {
      const f = (filters[L.id] ?? null) as never
      if (map.getLayer(L.id)) map.setFilter(L.id, f)
      if (map.getLayer(`${L.id}-heat`)) map.setFilter(`${L.id}-heat`, f)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, ready, visible])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    map.setFilter('region-also', ['in', ['get', 'code'], ['literal', also]])
  }, [also, ready])

  // Outline the selected region, veil regions outside the comparison set, and frame the region
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    map.setFilter('region-sel', ['==', ['get', 'code'], selected])
    map.setFilter('region-out', ['!', ['in', ['get', 'code'], ['literal', inSet]]])
    const b = REGION_BOUNDS[selected]
    if (b) map.fitBounds(b, { padding: 36, duration: 600, maxZoom: 10 })
  }, [selected, inSet, ready])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    ;(map.getSource('picked') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: picked ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [picked.lon, picked.lat] } }] : [],
    })
  }, [picked, ready])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !focus) return
    map.flyTo({ center: [focus.lon, focus.lat], zoom: focus.zoom, duration: 900 })
  }, [focus, ready])

  useEffect(() => {
    const map = mapRef.current
    if (map) map.getCanvas().style.cursor = clickMode ? 'crosshair' : ''
  }, [clickMode])

  const reset = () => mapRef.current?.fitBounds(PH, { padding: 12, duration: 500 })

  return (
    <div className="absolute inset-0 overflow-hidden rounded-lg bg-raised" data-plot-host>
      <div ref={box} className="h-full w-full" />
      <button
        type="button"
        data-export-ignore
        onClick={reset}
        className="absolute top-[78px] right-[10px] z-10 rounded-md bg-card px-2 py-1 text-[11.5px] text-ink-2 shadow-card transition-colors hover:text-ink"
      >
        Whole country
      </button>
      {loading.length > 0 && (
        <div data-export-ignore className="absolute right-[10px] bottom-9 z-10 rounded-md bg-card/90 px-2 py-1 text-[11.5px] text-ink-2 shadow-card">
          Loading {loading.length === 1 ? (INFRA_LAYERS.find((l) => l.id === loading[0])?.short ?? loading[0]) : `${loading.length} layers`}…
        </div>
      )}
      {children}
      <TipLayer tip={tip} width={size.w} height={size.h} />
    </div>
  )
}
