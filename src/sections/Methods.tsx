import { useEffect, useState, type ReactNode } from 'react'
import { MiniTable, Panel } from '../components/ui'
import { loadTravel } from '../lib/access'
import { extractLabel, POP_CELL_KM2, POP_YEAR } from '../lib/infra'

const nf = new Intl.NumberFormat('en-US')

/** Road classes as OpenStreetMap tags them, in plain words */
const ROAD_NAMES: Record<string, string> = {
  motorway: 'Motorway (expressway)',
  trunk: 'Trunk',
  primary: 'Primary',
  secondary: 'Secondary',
  tertiary: 'Tertiary',
  motorway_link: 'Expressway ramp',
  trunk_link: 'Trunk ramp',
  primary_link: 'Primary ramp',
  secondary_link: 'Secondary ramp',
  tertiary_link: 'Tertiary ramp',
  unclassified: 'Unclassified (minor road)',
  road: 'Road of unknown class',
  busway: 'Busway',
  residential: 'Residential street',
  living_street: 'Living street',
  track: 'Track (farm or forest)',
}

/** Facility kinds the model routes to, with the layer counts in travel.json */
const TARGETS: { id: string; label: string }[] = [
  { id: 'hospitals', label: 'Hospitals' },
  { id: 'health', label: 'Hospitals and health centres' },
  { id: 'schools', label: 'Schools' },
  { id: 'universities', label: 'Universities and colleges' },
  { id: 'ports', label: 'Ports' },
  { id: 'airports', label: 'Airports with scheduled flights' },
  { id: 'fire_stations', label: 'Fire stations' },
  { id: 'town_centres', label: 'Town or city halls and provincial capitols' },
]

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[13.5px] leading-5 font-[550] text-ink">
        <span className="num text-muted">{n}.</span> {title}
      </h3>
      <div className="space-y-2 text-[13px] leading-[21px] text-ink-2 [&_b]:font-[550] [&_b]:text-ink">{children}</div>
    </section>
  )
}

type Travel = Awaited<ReturnType<typeof loadTravel>>

/** How the figures that are not synthetic are built, starting with travel time */
export function Methods() {
  const [t, setT] = useState<Travel | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    loadTravel().then(setT, () => setFailed(true))
  }, [])

  if (failed) return <p className="text-[12.5px] text-muted">The travel model’s settings could not be loaded.</p>
  if (!t) return <p className="text-[12.5px] text-muted">Loading…</p>

  const speeds = Object.entries(t.speeds).sort((a, b) => b[1] - a[1])
  const hours = t.cap / 60

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <Panel
        title="Travel time by road and ferry"
        description="How the dashboard and the GeoLibre project estimate minutes from where people live to the nearest facility. The same network feeds the Rural Access Index and the bridge analysis."
      >
        <div className="max-w-[72ch] space-y-5">
          <Section n={1} title="The network">
            <p>
              Every drivable road in the OpenStreetMap extract of {extractLabel()}, from expressways down to farm tracks, and every mapped ferry route are joined into
              one graph: one node per road vertex and one link per segment, about 13 million of each.
            </p>
            <p>
              A link takes its length divided by a <b>fixed speed for its road class</b> (see the speeds table). Roads run both ways. Traffic, surface, slope and turns are not
              modelled.
            </p>
            <p>
              <b>Ferries</b> travel at {t.ferry} km/h, plus a flat <b>{t.ferryWait} minutes</b> per crossing for waiting and boarding, at any time of day; there are no
              timetables. A ferry landing links to the nearest road within 3 km.
            </p>
          </Section>

          <Section n={2} title="Where trips start">
            <p>
              Population comes from Kontur Population {POP_YEAR} (CC BY 4.0), on hexagonal cells of about {POP_CELL_KM2} km² each. A trip starts at the centre of a cell.
            </p>
            <p>
              From there people <b>walk at {t.walk} km/h in a straight line</b> to the nearest road. A cell beside a stray fragment of road also links to the nearest large
              network and the main network, within 10 km, so nobody is stranded on a road that leads nowhere. A remote cell still walks to the nearest road up to 30 km away.
            </p>
          </Section>

          <Section n={3} title="Where trips end">
            <p>
              The facilities are the ones mapped in the same OpenStreetMap extract (counts in the facilities table). Each links to the network the same way a cell does. Hospitals and
              health centres come from the same layers as the infrastructure map, so a facility missing there is missing here too.
            </p>
          </Section>

          <Section n={4} title="The search">
            <p>
              For each kind of facility, one shortest-path search starts from all of those facilities at once and spreads out over the network. It gives every road node
              its minutes to the nearest facility of that kind. The search is Whitebox’s network service area tool, the engine GeoLibre runs, so a GeoLibre model on the
              same network gives the same times; a separate Dijkstra search checks it and agrees to the minute on every cell.
            </p>
            <p>
              A cell’s time is its walk to the network plus that node’s time. If a facility is within an hour’s walk and walking straight there is quicker, the walk
              counts instead.
            </p>
            <p>
              The search stops at <b>{hours} hours</b>. A cell not reached by then, such as an island with no mapped ferry and no facility of its own, counts as{' '}
              <b>no route</b>.
            </p>
          </Section>

          <Section n={5} title="From minutes to figures">
            <p>
              <b>More than 30 minutes from a hospital</b> is the share of a region’s people living in cells whose time is over 30 minutes; the same rule gives the town
              centre figure and the other thresholds in the access tool.
            </p>
            <p>
              The <b>Rural Access Index</b> uses the same network: a cell is rural when it has fewer than 300 people per km², and the index is the share of rural people
              within 2 km of an all-season road, which here is every road class except tracks.
            </p>
            <p>
              The <b>bridge analysis</b> takes each bridge on a fastest hospital or town-centre route, closes it, and searches again for the quickest way from one end to
              the other. A bridge with no other route within 4 hours counts as having no way round.
            </p>
          </Section>

          <Section n={6} title="Limits">
            <p>
              <b>Times are optimistic.</b> Real trips meet traffic, poor and flooded roads, and ferry timetables, and the speeds are assumptions by road class, not
              measurements.
            </p>
            <p>
              <b>The figures are only as complete as the mapping.</b> A missing road or ferry route makes a place look more cut off than it is; an unmapped hospital makes
              it look further from one. Coverage differs by region.
            </p>
            <p>
              <b>The nearest facility is not always the right one.</b> A small hospital may not offer the care someone needs, and the model does not count beds or
              services.
            </p>
          </Section>
        </div>
      </Panel>

      <div className="grid gap-3">
        <Panel title="Speeds by road class" description="Kilometres per hour, from scripts/road-graph.mjs">
          <MiniTable
            head={['Road class', 'km/h']}
            rows={[
              ...speeds.map(([k, v]) => ({ key: k, cells: [ROAD_NAMES[k] ?? k, v] })),
              { key: 'ferry', cells: [`Ferry, plus ${t.ferryWait} min per crossing`, t.ferry] },
              { key: 'walk', cells: ['Walking to the network', t.walk] },
            ]}
          />
        </Panel>
        <Panel title="Facilities routed to" description={`Mapped in OpenStreetMap, ${extractLabel()}`}>
          <MiniTable head={['Facility', 'Count']} rows={TARGETS.filter((x) => t.counts[x.id] != null).map((x) => ({ key: x.id, cells: [x.label, nf.format(t.counts[x.id])] }))} />
        </Panel>
      </div>
    </div>
  )
}
