import { useEffect, useRef, useState } from 'react'
import { AttributionControl, Map as MlMap, NavigationControl, ScaleControl, setWorkerUrl, type MapLayerMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { FeatureCollection } from 'geojson'
import regionsGeo from '../data/regions.geo.json'
import { INFRA_LAYERS, infraUrl, type InfraLayer } from '../lib/infra'
import { regionByCode } from '../lib/data'
import { TipLayer } from '../charts/kit'
import type { Tip } from '../charts/hooks'
import { INK } from '../charts/theme'
import { ChartTooltipBox } from './ui'

// The bundler moves MapLibre, so tell it where its worker file ended up
setWorkerUrl(workerUrl)

const regions = regionsGeo as FeatureCollection
// Plain longitude/latitude box; d3's spherical bounds misread the RFC 7946 ring order
const bbox = (c: unknown, b = [Infinity, Infinity, -Infinity, -Infinity]): number[] => {
  if (Array.isArray(c) && typeof c[0] === 'number') {
    b[0] = Math.min(b[0], c[0])
    b[1] = Math.min(b[1], c[1] as number)
    b[2] = Math.max(b[2], c[0])
    b[3] = Math.max(b[3], c[1] as number)
  } else if (Array.isArray(c)) for (const x of c) bbox(x, b)
  return b
}
const BOUNDS = Object.fromEntries(
  regions.features.map((f) => {
    const [x0, y0, x1, y1] = bbox((f.geometry as { coordinates: unknown }).coordinates)
    return [f.properties!.code as string, [[x0, y0], [x1, y1]]]
  }),
)
const PH: [[number, number], [number, number]] = [
  [116.9, 4.6],
  [126.6, 21.1],
]
const BASEMAP = 'https://tiles.openfreemap.org/styles/positron'

const pointRadius = (size: number) => ['interpolate', ['linear'], ['zoom'], 4, size * 0.55, 8, size, 13, size * 1.9]

function featureTip(layer: InfraLayer, props: Record<string, unknown>) {
  const rows: { label: string; value: string }[] = []
  const kind = props.kind ? String(props.kind) : null
  if (kind) rows.push({ label: 'Type', value: kind.replace(/_/g, ' ') })
  if (props.ref) rows.push({ label: 'Ref', value: String(props.ref) })
  if (props.voltage) rows.push({ label: 'Voltage', value: `${Math.round(Number(String(props.voltage).split(';')[0]) / 1000)} kV` })
  if (props.output) rows.push({ label: 'Output', value: String(props.output) })
  if (props.operator) rows.push({ label: 'Operator', value: String(props.operator) })
  const r = props.r ? regionByCode[String(props.r)] : null
  if (r) rows.push({ label: 'Region', value: r.code })
  return <ChartTooltipBox title={props.name ? String(props.name) : <span className="font-normal text-muted">No name in OpenStreetMap</span>} rows={[{ label: 'Layer', value: layer.name }, ...rows]} />
}

/** OpenStreetMap infrastructure on a MapLibre basemap; the selected region is outlined */
export function InfraMap({
  visible,
  selected,
  inSet,
  onSelect,
}: {
  visible: Record<string, boolean>
  selected: string
  inSet: string[]
  onSelect: (code: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState(0)
  const [tip, setTip] = useState<Tip | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const onSelectRef = useRef(onSelect)
  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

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
      maxZoom: 16,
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
      map.addSource('regions', { type: 'geojson', data: regions })
      map.addLayer({ id: 'region-fill', type: 'fill', source: 'regions', paint: { 'fill-color': '#000', 'fill-opacity': 0 } })
      map.addLayer({ id: 'region-out', type: 'fill', source: 'regions', paint: { 'fill-color': '#f7f7f8', 'fill-opacity': 0.78 }, filter: ['==', 'code', ''] })
      map.addLayer({ id: 'region-line', type: 'line', source: 'regions', paint: { 'line-color': '#9a9aa2', 'line-width': 0.6 } })
      map.addLayer({ id: 'region-sel', type: 'line', source: 'regions', paint: { 'line-color': INK, 'line-width': 1.75 }, filter: ['==', 'code', ''] })
      map.on('click', 'region-fill', (e) => {
        // A click on a feature belongs to the feature, not the region below it
        const hit = map.queryRenderedFeatures(e.point, { layers: INFRA_LAYERS.filter((l) => map.getLayer(l.id)).map((l) => l.id) })
        const code = e.features?.[0]?.properties?.code
        if (!hit.length && code) onSelectRef.current(code)
      })
      map.on('sourcedataloading', () => setLoading((n) => n + 1))
      // On narrow maps the credits fold into the (i) button; the figure source repeats them
      if (el.clientWidth < 520) el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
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
      if (!map.getSource(L.id)) {
        if (!on) continue
        map.addSource(L.id, { type: 'geojson', data: infraUrl(L.id) })
        if (L.geom === 'line') {
          map.addLayer(
            {
              id: L.id,
              type: 'line',
              source: L.id,
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': L.color,
                'line-width': ['interpolate', ['linear'], ['zoom'], 5, L.width ?? 1, 12, (L.width ?? 1) * 2.4],
                ...(L.dash ? { 'line-dasharray': [2, 1.5] } : {}),
              },
            },
            'region-sel',
          )
        } else {
          map.addLayer({
            id: L.id,
            type: 'circle',
            source: L.id,
            paint: {
              'circle-color': L.color,
              'circle-radius': pointRadius(L.size ?? 2) as never,
              'circle-stroke-color': '#ffffff',
              'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 10, 1] as never,
            },
          })
        }
        const show = (e: MapLayerMouseEvent) => {
          map.getCanvas().style.cursor = 'pointer'
          const f = e.features?.[0]
          if (f) setTip({ x: e.point.x, y: e.point.y, content: featureTip(L, f.properties ?? {}) })
        }
        map.on('mousemove', L.id, show)
        map.on('mouseleave', L.id, () => {
          map.getCanvas().style.cursor = ''
          setTip(null)
        })
      }
      map.setLayoutProperty(L.id, 'visibility', on ? 'visible' : 'none')
    }
    // Points always draw above lines; larger facilities above smaller ones
    for (const L of [...INFRA_LAYERS].filter((l) => l.geom === 'point' && map.getLayer(l.id)).sort((a, b) => (a.size ?? 0) - (b.size ?? 0))) map.moveLayer(L.id)
    // Regions outside the comparison set are veiled above the layers; the outlines stay on top
    map.moveLayer('region-out')
    map.moveLayer('region-line')
    map.moveLayer('region-sel')
  }, [visible, ready])

  // Outline the selected region, grey out regions outside the comparison set, and frame the region
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    map.setFilter('region-sel', ['==', ['get', 'code'], selected])
    map.setFilter('region-out', ['!', ['in', ['get', 'code'], ['literal', inSet]]])
    const b = BOUNDS[selected]
    if (b) map.fitBounds(b as [[number, number], [number, number]], { padding: 36, duration: 600, maxZoom: 10 })
  }, [selected, inSet, ready])

  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    const done = () => map.areTilesLoaded() && setLoading(0)
    map.on('idle', done)
    return () => {
      map.off('idle', done)
    }
  }, [ready])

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
      {loading > 0 && (
        <div data-export-ignore className="absolute top-2.5 left-2.5 z-10 rounded-md bg-card/90 px-2 py-1 text-[11.5px] text-ink-2 shadow-card">
          Loading layers…
        </div>
      )}
      <TipLayer tip={tip} width={size.w} height={size.h} />
    </div>
  )
}
