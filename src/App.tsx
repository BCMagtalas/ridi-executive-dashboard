import { useState, type ComponentType } from 'react'
import {
  Download,
  Grid3x3,
  LayoutList,
  ListOrdered,
  Map as MapIcon,
  Network,
  Radar as RadarIcon,
  ScatterChart,
  TrendingUp,
  Waypoints,
  type LucideProps,
} from 'lucide-react'
import { COMPARISON_SETS, DEFAULT_METRIC, SECTORS, YEARS, type MetricChoice } from './lib/data'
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

const ICONS: Record<View, ComponentType<LucideProps>> = {
  overview: LayoutList,
  map: MapIcon,
  trajectory: TrendingUp,
  radar: RadarIcon,
  ranking: ListOrdered,
  positioning: ScatterChart,
  sectors: Grid3x3,
  island: Waypoints,
  framework: Network,
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="7" fill="#1c4f8f" />
      <g fill="#fff">
        <rect x="8" y="18" width="4" height="7" rx="1" />
        <rect x="14" y="13" width="4" height="12" rx="1" />
        <rect x="20" y="7" width="4" height="18" rx="1" />
      </g>
    </svg>
  )
}

export default function App() {
  const [state, update] = useGlobalState()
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
  }
  const setRegion = (region: string) => update({ region })
  const current = VIEWS.find((v) => v.id === state.view)!

  const exportCsv = () =>
    downloadCsv(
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

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[256px_minmax(0,1fr)]">
      {/* Sidebar */}
      <aside className="no-print sticky top-0 hidden h-screen flex-col border-r border-line bg-card lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-line px-5">
          <Mark />
          <div className="min-w-0 leading-tight">
            <div className="text-[16px] font-semibold text-ink">RIDI</div>
            <div className="truncate text-[12px] text-ink-2">Regional infrastructure index</div>
          </div>
        </div>
        <nav aria-label="Dashboard sections" className="flex-1 overflow-y-auto px-3 py-4">
          <p className="mb-2 px-2 text-[12px] text-muted">Views</p>
          <ul className="space-y-0.5">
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
                      'flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[14px] transition-colors duration-150',
                      active ? 'bg-raised text-ink shadow-[inset_0_0_0_1px_var(--color-line)]' : 'text-ink-2 hover:bg-raised/60 hover:text-ink',
                    )}
                  >
                    <Icon size={16} strokeWidth={1.5} className={active ? 'text-accent' : 'text-muted'} aria-hidden />
                    <span className="truncate">{v.title}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>
        <div className="border-t border-line px-5 py-4 text-[12px] leading-5 text-muted">
          <p>Synthetic panel data, 2020–2025</p>
          <p className="mt-2 text-ink-2">Bernie Calderon Magtalas</p>
          <p>Prototype, May 2026</p>
          <a
            href="mailto:magtalasbernie@suou.waseda.jp?subject=RIDI%20dashboard"
            className="mt-1 inline-block text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors hover:text-accent"
          >
            magtalasbernie@suou.waseda.jp
          </a>
        </div>
      </aside>

      <div className="min-w-0">
        {/* Mobile header */}
        <div className="no-print flex items-center gap-3 border-b border-line bg-card px-4 py-3 lg:hidden">
          <Mark />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[15px] font-semibold text-ink">RIDI</div>
            <div className="truncate text-[12px] text-ink-2">Regional infrastructure index</div>
          </div>
        </div>

        {/* Filters */}
        <div className="no-print z-20 border-b border-line bg-page/95 backdrop-blur-sm lg:sticky lg:top-0">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-end gap-3 px-4 py-3 md:px-8">
            <Select
              label="View"
              value={state.view}
              onChange={go}
              options={VIEWS.map((v) => ({ value: v.id, label: v.title }))}
              className="w-full sm:w-56 lg:hidden"
            />
            <Select label="Year" value={state.year} onChange={(year) => update({ year })} options={YEARS.map((y) => ({ value: y, label: String(y) }))} className="w-24" />
            <Select
              label="Region"
              value={d.selected.code}
              onChange={setRegion}
              options={regionsInSet(state.set).map((r) => ({ value: r.code, label: `${r.code} · ${r.name}` }))}
              className="w-[min(100%,300px)] min-w-0 flex-1 sm:flex-none"
            />
            <Segmented
              label="Compare within"
              value={state.set}
              onChange={(set) => update({ set })}
              options={COMPARISON_SETS.map((s) => ({ value: s, label: s }))}
            />
            <div className="ml-auto">
              <Button onClick={exportCsv}>
                <Download size={16} strokeWidth={1.5} aria-hidden /> Export CSV
              </Button>
            </div>
          </div>
        </div>

        <main className="mx-auto max-w-[1440px] px-4 pt-8 pb-16 md:px-8">
          <header className="mb-6">
            <h1 className="text-[28px] leading-9 font-medium tracking-[-0.01em] text-ink">{current.title}</h1>
            <p className="mt-1 text-[14px] text-ink-2">
              Regional Infrastructure Development Index · {d.year} · {state.set === 'National' ? 'national comparison' : `within ${state.set}`}
            </p>
          </header>

          <div key={state.view} className="enter">
            {state.view === 'overview' && <Overview d={d} go={go} setRegion={setRegion} />}
            {state.view === 'map' && <MapSection d={d} metric={metrics.map} setMetric={setMetric('map')} setRegion={setRegion} />}
            {state.view === 'trajectory' && <Trajectory d={d} metric={metrics.trajectory} setMetric={setMetric('trajectory')} />}
            {state.view === 'radar' && <Radar d={d} />}
            {state.view === 'ranking' && <Ranking d={d} metric={metrics.ranking} setMetric={setMetric('ranking')} setRegion={setRegion} />}
            {state.view === 'positioning' && <Positioning d={d} setRegion={setRegion} />}
            {state.view === 'sectors' && <SectorMatrix d={d} setRegion={setRegion} />}
            {state.view === 'island' && <IslandGroups d={d} />}
            {state.view === 'framework' && <Framework d={d} />}
          </div>

          <footer className="mt-12 border-t border-line pt-5 text-[12px] leading-5 text-muted">
            <p>
              Scores run from 0 to 1; higher means stronger relative infrastructure development. All figures come from a synthetic regional panel
              built for this prototype and do not describe actual regional conditions.
            </p>
            <p className="mt-1">
              Region boundaries from{' '}
              <a href="https://github.com/faeldon/philippines-json-maps" className="underline decoration-line-strong underline-offset-2 hover:text-ink-2">
                philippines-json-maps
              </a>{' '}
              (MIT).
            </p>
          </footer>
        </main>
      </div>
    </div>
  )
}
