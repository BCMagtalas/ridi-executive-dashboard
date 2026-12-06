import { Suspense, lazy, useEffect, useState, type ComponentType } from 'react'
import {
  Download,
  Grid3x3,
  Layers,
  LayoutList,
  ListOrdered,
  Map as MapIcon,
  Network,
  NotebookText,
  Radar as RadarIcon,
  ScatterChart,
  TrendingUp,
  Waypoints,
  type LucideProps,
} from 'lucide-react'
import { COMPARISON_SETS, DEFAULT_METRIC, SECTORS, YEARS, regionByCode, type MetricChoice } from './lib/data'
import { VIEWS, regionsInSet, useDashboard, useGlobalState, type View } from './lib/state'
import { downloadCsv } from './lib/csv'
import { Button, Segmented, Select } from './components/ui'
import { cx } from './lib/cx'
import { Overview } from './sections/Overview'
import { MapSection } from './sections/MapSection'
import { Trajectory } from './sections/Trajectory'
import { Radar } from './sections/Radar'
import { Ranking } from './sections/Ranking'
import { Positioning } from './sections/Positioning'
import { SectorMatrix } from './sections/SectorMatrix'
import { IslandGroups } from './sections/IslandGroups'
import { Framework } from './sections/Framework'

// MapLibre is large; load it only when the infrastructure view opens
const Methods = lazy(() => import('./sections/Methods').then((m) => ({ default: m.Methods })))
const Infrastructure = lazy(() => import('./sections/Infrastructure').then((m) => ({ default: m.Infrastructure })))

const ICONS: Record<View, ComponentType<LucideProps>> = {
  overview: LayoutList,
  map: MapIcon,
  infrastructure: Layers,
  trajectory: TrendingUp,
  radar: RadarIcon,
  ranking: ListOrdered,
  positioning: ScatterChart,
  sectors: Grid3x3,
  island: Waypoints,
  framework: Network,
  methods: NotebookText,
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-6 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="5" fill="#b33a22" />
      <g fill="#ffffff">
        <rect x="8" y="18" width="4" height="7" rx="1" />
        <rect x="14" y="13" width="4" height="12" rx="1" />
        <rect x="20" y="7" width="4" height="18" rx="1" />
      </g>
    </svg>
  )
}

export default function App() {
  const [state, update] = useGlobalState()
  const [, setFontsReady] = useState(false)
  useEffect(() => {
    document.fonts?.ready.then(() => setFontsReady(true))
  }, [])
  const d = useDashboard(state)
  const [metrics, setMetrics] = useState<Record<'map' | 'trajectory' | 'ranking', MetricChoice>>({
    map: DEFAULT_METRIC,
    trajectory: DEFAULT_METRIC,
    ranking: DEFAULT_METRIC,
  })
  const setMetric = (k: keyof typeof metrics) => (m: MetricChoice) => setMetrics((prev) => ({ ...prev, [k]: m }))
  const go = (view: View) => {
    update({ view })
    window.scrollTo({ top: 0 })
    document.getElementById('main')?.scrollTo({ top: 0 })
  }
  // A region outside the island group widens the comparison to the whole country
  const setRegion = (region: string) =>
    update(state.set !== 'National' && regionByCode[region]?.island !== state.set ? { region, set: 'National' } : { region })
  const current = VIEWS.find((v) => v.id === state.view)!

  const exportCsv = async () => {
    if (state.view === 'infrastructure') {
      const { INFRA_LAYERS, infraRegion, infraDensity, INFRA_EXTRACT } = await import('./lib/infra')
      return downloadCsv(
        `ridi-infrastructure-osm-${INFRA_EXTRACT}.csv`,
        d.rows.map((r) => ({
          region_code: r.code,
          region_name: r.name,
          island_group: r.island,
          land_area_km2: infraRegion(r.code).areaKm2,
          ...Object.fromEntries(INFRA_LAYERS.flatMap((l) => [[`${l.id}${l.unit === 'km' ? '_km' : ''}`, infraRegion(r.code)[l.id] ?? 0], [`${l.id}_per_1000km2`, +infraDensity(r.code, l.id).toFixed(3)]])),
        })),
      )
    }
    // Ranking and the sector matrix show every region, so their export does too
    if (state.view === 'ranking' || state.view === 'sectors') {
      return downloadCsv(
        `ridi-${state.year}-all-regions.csv`,
        d.all.map((r) => ({
          year: r.year,
          national_rank: r.nationalRank,
          region_code: r.code,
          region_name: r.name,
          island_group: r.island,
          ...(state.set !== 'National' ? { [`in_${state.set.toLowerCase()}`]: r.island === state.set ? 'yes' : 'no' } : {}),
          RIDI: r.RIDI,
          EIDI: r.EIDI,
          SIDI: r.SIDI,
          ...Object.fromEntries(SECTORS.map((s) => [s.key, r[s.key]])),
        })),
      )
    }
    return downloadCsv(
      `ridi-${state.year}-${state.set.toLowerCase()}.csv`,
      d.rows.map((r, i) => ({
        year: r.year,
        rank_in_set: i + 1,
        national_rank: r.nationalRank,
        region_code: r.code,
        region_name: r.name,
        island_group: r.island,
        RIDI: r.RIDI,
        EIDI: r.EIDI,
        SIDI: r.SIDI,
        ...Object.fromEntries(SECTORS.map((s) => [s.key, r[s.key]])),
      })),
    )
  }

  return (
    <div className="min-h-screen lg:grid lg:h-dvh lg:grid-cols-[232px_minmax(0,1fr)] lg:overflow-hidden">
      {/* Sidebar */}
      <aside className="no-print sticky top-0 hidden h-screen flex-col border-r border-line lg:flex">
        <div className="flex h-14 items-center gap-2.5 px-4">
          <Mark />
          <div className="min-w-0 leading-[18px]">
            <div className="text-[13.5px] font-[600] tracking-[-0.01em] text-ink">RIDI</div>
            <div className="truncate text-[11.5px] text-muted">Infrastructure index</div>
          </div>
        </div>
        <nav aria-label="Dashboard sections" className="flex-1 overflow-y-auto px-2.5 pt-3 pb-4">
          <p className="mb-1.5 px-2 text-[11.5px] font-[500] text-muted">Views</p>
          <ul className="space-y-px">
            {VIEWS.map((v) => {
              const Icon = ICONS[v.id]
              const active = v.id === state.view
              return (
                <li key={v.id}>
                  <button
                    type="button"
                    onClick={() => go(v.id)}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] transition-[background-color,color] duration-150',
                      active ? 'bg-card font-[500] text-ink shadow-card' : 'text-ink-2 hover:bg-ink/[0.04] hover:text-ink',
                    )}
                  >
                    <Icon size={15} strokeWidth={1.75} className={active ? 'text-accent' : 'text-muted'} aria-hidden />
                    <span className="truncate">{v.title}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="mx-2.5 mb-3 rounded-lg px-2 py-2 text-[11.5px] leading-[17px] text-muted">
          <p className="text-ink-2">Bernie Calderon Magtalas</p>
          <p>Prototype · May 2026</p>
          <a href="mailto:magtalasbernie@suou.waseda.jp?subject=RIDI%20dashboard" className="transition-colors hover:text-accent">
            magtalasbernie@suou.waseda.jp
          </a>
        </div>
      </aside>

      <div className="min-w-0 lg:flex lg:h-dvh lg:flex-col">
        {/* Header: context and filters */}
        <div className="no-print z-20 border-b border-line bg-page">
          <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center gap-2 px-4 py-2.5 md:px-6 lg:flex-nowrap">
            <div className="flex min-w-0 items-center gap-2.5 sm:mr-auto lg:hidden">
              <Mark />
              <span className="hidden text-[13.5px] font-[600] text-ink sm:inline">RIDI</span>
            </div>
            <span className="mr-auto hidden min-w-0 truncate text-[12.5px] text-muted lg:block">Regional Infrastructure Development Index</span>
            <Select
              label="View"
              value={state.view}
              onChange={go}
              options={VIEWS.map((v) => ({ value: v.id, label: v.title }))}
              className="flex-1 sm:flex-none lg:hidden"
            />
            {/* phones: end the first row after view and export */}
            <div aria-hidden className="h-0 basis-full max-sm:order-1 sm:hidden" />
            <Select label="Year" value={state.year} onChange={(year) => update({ year })} options={YEARS.map((y) => ({ value: y, label: String(y) }))} className="shrink-0 max-sm:order-2" />
            <Select
              label="Region"
              value={d.selected.code}
              onChange={setRegion}
              options={regionsInSet(state.set).map((r) => ({ value: r.code, label: `${r.code} · ${r.name}` }))}
              className="max-w-[300px] max-sm:order-2 max-sm:max-w-none max-sm:flex-1"
            />
            <Segmented fill className="shrink-0 max-sm:order-3 max-sm:shrink" label="Compare within" value={state.set} onChange={(set) => update({ set })} options={COMPARISON_SETS.map((s) => ({ value: s, label: s }))} />
            <Button onClick={exportCsv} title="Download the rows behind this view as CSV" aria-label="Export CSV" className="shrink-0 max-sm:w-8 max-sm:px-0">
              <Download size={14} strokeWidth={1.75} aria-hidden /> <span className="max-sm:hidden">Export</span>
            </Button>
          </div>
        </div>

        <main id="main" className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {/* On desktop a view fills the screen below the header; shorter windows scroll */}
          <div className="mx-auto flex max-w-[1600px] flex-col px-4 pt-5 pb-10 md:px-6 lg:h-full lg:min-h-[660px] lg:pt-4 lg:pb-4">
          <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h1 className="text-[18px] leading-7 font-[600] tracking-[-0.02em] text-ink">{current.title}</h1>
            <p className="text-[12.5px] text-muted">
              {state.view === 'methods'
                ? 'OpenStreetMap, Kontur Population · Applies to the infrastructure figures, not the synthetic index'
                : <>
                    {state.view === 'infrastructure' ? 'OpenStreetMap' : d.year} · {state.set === 'National' ? 'All 18 regions' : `${state.set}, ${d.rows.length} regions`} ·{' '}
                    {state.view === 'infrastructure' ? 'Mapped features, not an official inventory' : 'Synthetic data'}
                  </>}
            </p>
          </header>

          <div key={state.view} className="enter lg:min-h-0 lg:flex-1">
            {state.view === 'overview' && <Overview d={d} go={go} setRegion={setRegion} />}
            {state.view === 'map' && <MapSection d={d} metric={metrics.map} setMetric={setMetric('map')} setRegion={setRegion} />}
            {state.view === 'infrastructure' && (
              <Suspense fallback={<div className="grid h-[440px] place-items-center text-[12.5px] text-muted lg:h-full">Loading map…</div>}>
                <Infrastructure d={d} setRegion={setRegion} />
              </Suspense>
            )}
            {state.view === 'trajectory' && <Trajectory d={d} metric={metrics.trajectory} setMetric={setMetric('trajectory')} />}
            {state.view === 'radar' && <Radar d={d} />}
            {state.view === 'ranking' && <Ranking d={d} metric={metrics.ranking} setMetric={setMetric('ranking')} setRegion={setRegion} />}
            {state.view === 'positioning' && <Positioning d={d} setRegion={setRegion} />}
            {state.view === 'sectors' && <SectorMatrix d={d} setRegion={setRegion} />}
            {state.view === 'island' && <IslandGroups d={d} setRegion={setRegion} />}
            {state.view === 'framework' && <Framework d={d} />}
            {state.view === 'methods' && (
              <Suspense fallback={<p className="text-[12.5px] text-muted">Loading…</p>}>
                <Methods />
              </Suspense>
            )}
          </div>

          <footer className="mt-10 border-t border-line pt-4 text-[11.5px] leading-[18px] text-muted lg:hidden">
            <p>
              Scores run from 0 to 1; higher means stronger relative infrastructure development. Index scores come from a synthetic regional
              panel built for this prototype and do not describe actual regional conditions; the infrastructure map shows features mapped in
              OpenStreetMap. Region boundaries from{' '}
              <a href="https://github.com/faeldon/philippines-json-maps" className="underline decoration-line-strong underline-offset-2 hover:text-ink-2">
                philippines-json-maps
              </a>{' '}
              (MIT).
            </p>
          </footer>
          </div>
        </main>
      </div>
    </div>
  )
}
