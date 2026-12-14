# Measuring access by sector with GIS

How the RIDI dashboard measures the **Access** dimension of each infrastructure sector from the map, why it uses
these methods, where AI helps, and what the map cannot tell. The build is `scripts/build-sector-access.mjs`;
its figures are in `src/data/sector-access-summary.json`, the cell scores in `public/infra/sector-access.json`,
and GeoLibre shows them as the **Access by sector** layers and charts.

## 1. What "access" means here

Access is the ease with which people can reach or use a service. The geography literature measures it in four
families (Geurs and van Wee 2004; ITF/OECD 2017):

| Family | Question | Strength | Weakness |
|---|---|---|---|
| **Nearest facility** (distance or travel time to the closest) | How far is the closest one? | Simple, matches government standards ("within 30 minutes") | Ignores how many people share it and what else is in reach |
| **Cumulative opportunities** (count within a threshold) | How many can I reach in *t* minutes? | Easy to explain | A hard cut-off: 29 minutes counts, 31 does not |
| **Gravity** (Hansen 1959) | Opportunities weighted by distance decay | Smooth, no cut-off | Ignores competition; the decay parameter is hard to pick |
| **Floating catchment** (2SFCA, Luo and Wang 2003; E2SFCA, Luo and Qi 2009) | Supply per person, counting everyone who competes for it | Captures crowding as well as distance | Needs travel times between every facility and every place in reach |

No single family fits every sector. A service people **travel to** (health, schools, terminals, waste facilities)
is best measured by **travel time over the road network**, and where facilities are shared and can be
crowded (health, education) by a **floating catchment** as well. A **networked utility** (electricity, water,
telecom) reaches people through a line or a signal, so its access is the **distance to the network**, and
ideally the network's real service area (who is connected, who is covered).

The result for each sector is two indicators, matching the two Access indicators of the RIDI framework
(`src/lib/data.ts`), and for transport and education more, one or two per subsector (transport by road, sea
and air; education basic and higher), each scored 0 to 1 for every populated H3 cell (about 5 km², Kontur Population 2023) and
summed over provinces and regions weighted by people.

## 2. The travel-time model

The national model (`scripts/road-graph.mjs`, `scripts/build-travel.mjs`) routes on every mapped road and ferry
in OpenStreetMap at a set speed per road class (80 km/h on motorways down to 10–20 km/h on residential
streets and 12 km/h on tracks), ferries at 20 km/h plus an hour's wait, and people walking to the road at
5 km/h. It runs on Whitebox's network tools through `geolibre-wasm`, the engine GeoLibre runs, and agrees
with its own Dijkstra check to the minute. There is no traffic, no road condition and no timetable, so
real trips take longer; the figures are a best case. The province labs, routed separately, agree with these times to a median
of 0.4 points per province (README, *Every province*).

## 3. The indicators

| Sector | Indicator | Measure | Threshold or benchmark | Basis |
|---|---|---|---|---|
| Health | Hospital and clinic reach | Travel time | Hospital or clinic ≤ 30 min **and** hospital ≤ 60 min | DOH AO 2020-0019 (Philippine Health Facility Development Plan): primary care within 30 minutes, a hospital within 1 hour |
| Health | Health facility availability | E2SFCA, 60 min, Gaussian decay | 0.5 facilities per 10,000 people | DOH target of one primary care facility per 20,000 people |
| Education | School reach | Walking time | School ≤ 30 min on foot | Walking studies: 14 min on average (Kent et al. 2026), Kenya's 24-min standard, poorer learning beyond 30 min (Ghana); DepEd sets no national standard. See access-literature-review.md |
| Education | School facility availability | E2SFCA, 30 min, Gaussian decay | National ratio of mapped schools to people | Relative to the country's own supply |
| Education (higher) | University or college reach | Travel time | University or college ≤ 60 min | The dashboard's default; 752 universities and 1,881 colleges are mapped |
| Transport | Rural Access Index | Straight-line distance | Rural people ≤ 2 km from an all-season road | SDG 9.1.1 (World Bank custodian) |
| Transport (road) | Bus terminal reach | Travel time | Bus terminal ≤ 30 min | No national standard (LTFRB and DOTr rules set stop spacing, route length and terminal siting; see the literature review); GTFS timetables are not available for most of the country |
| Transport (sea) | Seaport reach | Travel time | Port or ferry terminal ≤ 60 min | The dashboard's default for ports |
| Transport (air) | Airport reach | Travel time | Airport with scheduled passenger flights ≤ 2 hours | The dashboard's default (the European Commission's airport catchment uses 90 minutes; see the literature review). 45 of the 197 mapped aerodromes count, those with scheduled flights on Wikipedia's airline listings in December 2026 (scripts/scheduled-airports.mjs); private, military, charter-only and closed strips no longer count. National reach is 81% (96% counting every aerodrome). The Access explorer, project tool and GeoLibre export still count all 197. Added from the 13 December 2026 OpenStreetMap extract; rebuilding on its newer roads moved no other regional figure and no province by more than 1.5 points |
| Energy | Grid and service area coverage | Straight-line distance | ≤ 5 km from the distribution grid as gridfinder predicts it, or ≤ 10 km from a 69 kV+ line or a substation | Distribution lines are rarely mapped; gridfinder predicts them from night lights and roads (section 4) |
| Energy | Household electrification | Night lights | The mean probability that the cell's settlements are electrified | High Resolution Electricity Access (HREA), 2020, on Meta's settlement layer (section 4) |
| Water | Water on premises | Modelled share, by province | Share of people whose drinking water is accessible on premises, 2020 | Greenwood et al. 2024 (Science), a model of household surveys and geospatial covariates; the on-premises component of SDG 6.1.1, the published stand-in for a household connection. Replaces "within 5 km of a water works", which the literature contradicts (a connection's odds fall 13% for each 100 m from the main; Victor 2022) |
| Water | Safely managed drinking water | Modelled share, by province | Share of people using safely managed drinking water, 2020 | SDG 6.1.1 (an improved source on premises, available when needed, free of E. coli), as modelled by Greenwood et al. 2024 for every GADM province of 135 countries |
| ICT | Mobile coverage | Speed tests, distance | Mobile speed tests in or around the cell, or a mapped telecom tower ≤ 5 km | Proxy for SDG 9.c.1 (population covered by a mobile network) |
| ICT | Internet availability | Speed tests | Fixed and mobile tests in or around the cell averaging ≥ 25 Mbps download | Ookla open data, 2024 Q4; 25 Mbps is the long-standing broadband benchmark for download |
| Solid waste | Waste collection reach | Travel time | Materials recovery facility or transfer station ≤ 30 min | RA 9003 asks for a materials recovery facility in each barangay or cluster |
| Solid waste | Disposal facility access | Travel time | Landfill ≤ 60 min | A truck's round trip in a working shift |

A **reach** indicator scores a cell 1 if it meets the standard and 0 if not, so an area's figure is the
share of its people who meet it. A **ratio** indicator scores min(1, ratio ÷ benchmark). The Rural Access
Index counts rural cells only (fewer than 300 people per km², the Degree of Urbanisation's rural threshold).
A **sector's access score** is the mean of its measured indicators, each counting the same, so road is two of
transport's four and higher education one of education's three.

### Road roughness, a reference

Beside the transport indicators, not in any score, the dashboard shows DPWH's 2023 survey of road
roughness on national roads (Atlas 2025, Table 9; Atlas 2023, Table K): the share of the surveyed length with an
International Roughness Index over 5 m/km, which DPWH grades poor (over 5 to 7) or bad (over 7), and its
average IRI per region. It is not scored because it covers one year, 13,084 km (about 38% of national
roads), no MIMAROPA and only some district offices, and because roughness slows travel appreciably only
above about 5 m/km, which the travel-time model would need per road, not per region. The tables are read
by hand (they sit behind a CAPTCHA) into `scripts/data/dpwh-atlas-2025-iri.tsv`;
`node scripts/prep-road-roughness.mjs` checks the offices against the published totals and regroups the
Negros offices into NIR. The averages come from the 2023 write-up, not the website's Table 8, which
shifts Regions V to IX one row; the script checks each average against the class lengths. They cannot
be regrouped, so VI and VII keep their 2023 averages.

The 2019 round (National Road Roughness Index Program III, 12,426 km; the 2021 write-up's Table O,
transcribed into `scripts/data/dpwh-atlas-iri-2019.tsv` and checked row by row against its totals and
class averages) is shown beside 2023, per region as it was then. It is not a trend: each round surveys all
primary roads and a cycle of secondary ones, so the roads differ (89 km in the Cordillera in 2019 against
1,110 in 2023; 1,892 km in Western Visayas against 492), and the 2019 round has no BARMM. The 2020 to 2022
rounds were stopped by the pandemic. The national figure is the same in both, 4.68 and 4.69 m/km.

DPWH's visual condition survey (RoCond, Visual Condition Index: good over 70, fair over 40 to 70, poor over 20
to 40, bad 1 to 20) is shown with it. Unlike roughness it rates the whole national network every year, so its
national shares form a series: poor or bad 14.9% in 2019, 15.8% in 2020, 17.8% in 2021, 20.3% in 2022 and
18.3% in 2023, with 5.6 to 7.4% of the network unassessed each year and the network growing from 33,120 km
(2020) to 34,352 km (2022). Regions are published for 2023 only (the 2023 write-up's Figure 13), per 2023 region,
so Negros is inside VI and VII and NIR has none; MIMAROPA is included. Each row is checked to sum to 100
(`scripts/data/dpwh-road-condition-vci.tsv`). The 2021 write-up gives that year's bad share as 5.65% in its
figure and first sentence and 5.60% later; 5.65 sums to 100.

National road length by surface type per region is shown for 2020 to 2023 and bridges per region for 2007, 2022
and 2023 (`scripts/prep-dpwh-assets.mjs`). Each year is as that year's write-up published it, per region as it then
was: BARMM has a row from 2022, Negros is inside VI and VII throughout. The 2020 and 2021 road lengths are the data
labels of a chart and the 2022 ones an image table, about four significant figures, so the regions add up to the
national surface table within 10 km (exactly in 2023); the 2022 surface table and the 2023 bridge table are images,
read at full size. Every bridge row is checked against its total and every column against the national row. DPWH
later revised the national length (2021: 33,213 km in the 2021 edition, 34,251 km in the 2023 one), and lengths
grow as local roads are converted to national, so a change in a region's length or paved share is not only
construction. The write-ups give no regional bridge figures for 2020 and 2021 (those are in the Atlas's Table 1)
and no bridge condition by region in any year.

The longer series comes from DPWH's historical archive of road and bridge tables, 1982 to 2025, transcribed into
`scripts/data/dpwh-archive/` (national roads by surface and by condition, bridges, and all roads by class, every
table with its national row) and checked by `scripts/check-dpwh-archive.mjs`: each row's parts sum to its total and
the regions to the national row. `scripts/prep-dpwh-history.mjs` reduces it to each region's national road length,
paved share, poor-or-bad share and bridge count per year, shown in a table under Transport. The 1982 to 1999 tables
are DPWH's 2012 compilation and use later region names; the Cordillera is counted in Regions I and II until 1985,
Caraga in X until 1994, ARMM has no row in 1991 to 1994, and Negros has its own rows only in 2015, 2016 and 2024
(bridges). 2003 and 2004 repeat 2002 exactly and are left out. 2006 to 2012 and 2023 to 2025 give roads only
nationally, so 2023's regional roads come from the write-up (Table I), which counts more road than the archive's
2022 (Bicol 2,633 km against 2,447). The 2015 bridge table puts Regions V to IX one row off and is relabelled; the
archive's 2022 bridges differ from the write-up's for BARMM, X and XII with the same total, 8,752. Poor or bad is the
visual rating, regional from 2016, with 2023 from the write-up.

The archive holds more than the regional series used here, and all of it is transcribed beside them in
`scripts/data/dpwh-archive/`: national road length by surface per district engineering office (2006, 2013 to 2022,
with functional class in 2015, 2020 and 2021), condition by surface per office (2016 to 2022), length by functional
class per region (2017 to 2022), the nationwide condition table by class and surface (2007 to 2024, partial in 2008,
2011 and 2012, none in 2015 and 2016), bridges by type per region (concrete, steel, Bailey, timber, 2006 to 2024), and
road length by class and surface per province, city and engineering district (`roads-by-unit.tsv`: national roads
1982 to 2005 with bridge length from 2000, provincial, city, municipal, barangay and all roads 1982 to 1999). The
older tables leave blank cells out of their text, so their cells are placed by position on the page; the bridge rows
are solved so their types add up. `scripts/check-dpwh-archive.mjs` checks every table: rows against their totals,
offices against their region, regions against the national row. In 36 region-years the units as printed fall short
of their region (a unit listed without figures, such as Davao del Norte in all roads 1987 to 1989); those stay as
printed and are counted, not corrected.

### The floating catchment (E2SFCA)

For each facility *j*, a Dijkstra search bounded at the catchment time *d₀* finds every cell *k* that
reaches it and the time *t*. Then

1. **Supply ratio of each facility:** Rⱼ = Sⱼ ÷ Σₖ Pₖ · W(tₖⱼ), its supply shared among the people who can
   reach it, nearer people weighing more;
2. **Access of each cell:** Aᵢ = Σⱼ Rⱼ · W(tᵢⱼ), the sum of the shares it can reach.

W is the Gaussian decay of Dai (2010), W(t) = (e^(−½(t/d₀)²) − e^(−½)) ÷ (1 − e^(−½)), equal to 1 at the door and 0
at *d₀*; it answers McGrail's (2012) objection that a flat catchment treats a 5-minute and a 55-minute trip
alike. Every facility has a supply of 1 because OpenStreetMap carries no bed or classroom counts: the
result is facilities per 10,000 people, adjusted for competition. With DOH bed counts (the National Health
Facility Registry) or DepEd classrooms (the Basic Education Information System), Sⱼ becomes beds or
classrooms and nothing else changes.

## 4. Where AI applies

AI does not compute access: once the places, the people and the network are known, travel times and
catchments are exact algorithms. AI helps where the **inputs** are missing, which in the Philippines is often:

| Gap | AI-derived data | How it is made | Status here |
|---|---|---|---|
| Where people live | Kontur Population (in use), Meta High Resolution Settlement Layer, WorldPop | Building footprints and settlements detected in satellite images by deep learning, fused with census counts | **In use**: Kontur fuses GHSL, Meta's settlement layer and machine-learned building footprints |
| Unmapped roads | Microsoft Road Detections, Meta's AI-assisted mapping in RapiD | Roads segmented from satellite images | Could fill gaps; the network labs show where roads are missing |
| Unmapped schools | UNICEF Giga school mapping | Weakly supervised deep learning on satellite images (AUPRC above 0.96 in pilots) | Not yet available for the Philippines in open form |
| Distribution grid | gridfinder (Arderne et al. 2020) | Night-light filtering and road-following least-cost paths; about 75% accurate on a 15 km grid | **In use**: grid coverage (v1.1.1, CC BY 4.0) |
| Household electrification | High Resolution Electricity Access (HREA, University of Michigan) | Statistical models on daily VIIRS night lights per settlement, on Meta's machine-learned settlement layer | **In use**: household electrification (v1.1, 2020) |
| Internet and mobile | Ookla open data (quarterly speed tests on ~600 m tiles) | Crowdsourced, not AI, but the only open coverage signal | **In use**: mobile coverage and internet (2024 Q4, CC BY-NC-SA 4.0) |
| Facility type and level | Large language models reading names and tags | An LLM reached 93% accuracy classifying OpenStreetMap points of interest (arXiv 2405.11715) | Rule-based for now; the place for an LLM pass is grading hospitals by level from their names |
| Reading the results | The dashboard's assistant (Claude) | Answers questions on the figures through tools that read the same data | **In use**: its `sector_access` tool reads these figures |

`scripts/build-sector-extra.mjs` turns the downloaded HREA, Ookla and gridfinder files into per-cell values
(`public/infra/sector-extra.json`); its header gives the files and the GDAL and Python steps that cut them to the
Philippines. `scripts/prep-water.mjs` turns Greenwood et al.'s published province predictions
(github.com/EawagPHH/mapping-safe-drinking-water-use-LMICs v1.0, MIT) into `scripts/data/water-greenwood-2020.json`.
GADM 3.6 predates three splits, so Davao Occidental takes Davao del Sur's value and Maguindanao del Norte and
del Sur take Maguindanao's. Every cell takes its province's shares, so water varies by province, not within one.

## 5. Limits

- **The map is not an inventory.** OpenStreetMap has 2,117 hospitals, 4,767 clinics and health centres,
  50,991 schools and 4,142 telecom towers. The DOH registry lists far more primary care facilities
  (rural health units and some 20,000 barangay health stations), and the country has tens of thousands of
  towers. Undercounts make access look worse than it is, most in the least-mapped provinces.
- **Proxies are not service.** Living near a power line is not being connected: the grid figure says where
  service is *possible*, not where it is. The water figures are modelled, not mapped: a province share from
  surveys and covariates, for 2020, held for every year of the series.
- **Remote sensing has its own errors.** HREA reads dim or intermittent light as unlit, so it understates
  small solar systems and rural service; it is from 2020. Speed tests are run where people use the internet,
  so thinly peopled places with no tests count as unserved; they are from the last quarter of 2024.
  gridfinder's lines are predictions, about 75% right on a 15 km grid.
- **No traffic, condition or timetable**, so travel times are a best case (DPWH's 2023 roughness survey is shown beside transport, not used); and flooded or closed roads are
  handled only in the network labs (README, *Network lab*).
- **Thresholds are choices.** Each is checked against the published literature in
  [access-literature-review.md](access-literature-review.md), which marks each as supported, partly
  supported, not supported or contradicted. Each is stated with its source so another can be set; the dashboard's Access
  tab already lets the threshold move for the reach indicators.

### How firm the figures are

`build-sector-access.mjs` reruns the two choices the literature leaves most open (see
[access-literature-review.md](access-literature-review.md)) and stores the results in the summary's
`meta.sensitivity`; the Sectors tab shows them.

- **The health catchment.** With a 30, 60 or 90 minute catchment, health facility availability is 70, 78
  and 81 of 100 nationally, and no region's overall rank moves more than one place.
- **The weights.** Each sector counts the same in the overall score. Over 5,000 random weightings of the
  seven sectors (flat Dirichlet), the tab gives each region's rank from the 5th to the 95th percentile.
  The top and bottom hold: NCR is 1st or 2nd, BARMM 16th to 18th. The middle is loose: the Cordillera
  ranges from 11th to 16th, Davao from 6th to 10th. Weighting every indicator equally instead of every
  sector moves no region more than one place.

## 6. Five years, 2021 to 2025

Every indicator is rebuilt for 31 December of each year (`scripts/build-sector-series.mjs`): the map as it
stood that day, cut from OpenStreetMap's full history; WorldPop Global2's people for that year (top-down
estimates from census totals, 100 m) on the same cells, regions and provinces; the fourth quarter's speed
tests; and the same road model, catchments, thresholds and benchmarks, except the school benchmark, which is
each year's own national ratio. So a change comes from what was mapped, where people lived and what the
tests showed, not from a change of method.

- **Electrification is checked against a published map.** The series counts people within 3.07 km of a
  lit Black Marble pixel, the distance at which the 2020 lights match HREA's 2020 figure. Chakraborty et
  al. (2025, Earth's Future; Zenodo 14582206, CC BY 4.0) publish a Black Marble electrification map dating
  each 1 km settlement pixel's first month electrified, 2012 to early 2022. Too short to carry the series
  (it dates one Philippine pixel in 2022), it serves as a check: in 2021 the regions rank alike under both
  (Spearman 0.92, Pearson 0.94). It is lower nationally (71.5% against 84.1%) because it counts the 16% of
  people outside its settlement pixels as unelectrified; of people in settlements it gives 85.4%.
- **Water is held at 2020.** Greenwood et al.'s province model is for one year, so water does not move.
- **Mapping catches up with building.** A port, landfill or clinic that appears between two years may have
  been built, or only mapped. The gains are an upper bound on new infrastructure, largest where mapping
  campaigns ran.
- **Electrification** needs a measure that exists every year. HREA stops in 2020, so the series uses NASA's
  Black Marble yearly night lights (VNP46A4). Black Marble removes the faint background, setting it to
  zero, and 38% of people in 2020 lived in pixels reading zero, so no brightness threshold reaches HREA's
  81.9%. Instead a pixel's people count as electrified within a distance of any lit pixel: 3.07 km, the
  distance at which the 2020 lights and WorldPop 2020 give HREA's 2020 national figure, then held. The
  indicator rises from 84% in 2021 to 91% in 2025, with a small dip in 2024 that is the lights' own
  year-to-year noise as much as any loss of power. It measures settlements near light, not household
  connections, so it reads a lit town's unconnected households as served.
- **People differ from today's figures,** which use Kontur's 2023 grid; WorldPop places people a little
  differently, so the series' last year and the figures above it do not match exactly.
- **Airport reach in the series counts every aerodrome.** The series was built before today's figure was
  limited to airports with scheduled flights (section 3), so its transport and overall scores run higher.

## Sources

- Luo, W. and Wang, F. (2003). Measures of spatial accessibility to health care in a GIS environment. *Environment and Planning B*. [Two-step floating catchment area method](https://en.wikipedia.org/wiki/Two-step_floating_catchment_area_method)
- Luo, W. and Qi, Y. (2009). An enhanced two-step floating catchment area (E2SFCA) method. *Health & Place* 15(4).
- Dai, D. (2010). Black residential segregation, disparities in spatial access to health care facilities, and late-stage breast cancer diagnosis in metropolitan Detroit. *Health & Place* 16(5) (the Gaussian 2SFCA).
- McGrail, M. R. (2012). Spatial accessibility of primary health care utilising the two step floating catchment area method: an assessment of recent improvements. *International Journal of Health Geographics* 11:50. [link](https://link.springer.com/article/10.1186/1476-072X-11-50)
- Integrated catchment approach to healthcare accessibility. [PMC6164298](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6164298/)
- E2SFCA applied in the Philippines (outpatient and inpatient care). [GeoJournal, 2024](https://link.springer.com/article/10.1007/s10708-024-11098-3); bed capacity in Cavite. [IRSPSD](https://www.jstage.jst.go.jp/article/irspsd/14/4/14_8/_article)
- Geurs and van Wee (2004), via ITF/OECD, *Measuring accessibility: methods and issues*. [ITF](https://www.itf-oecd.org/sites/default/files/docs/measuring-accessibility-methods-issues_1.pdf)
- SDG 9.1.1 metadata (Rural Access Index). [UN Stats](https://unstats.un.org/sdgs/metadata/files/Metadata-09-01-01.pdf); [World Bank](https://worldbank.github.io/sdg-metadata/metadata/en/9-1-1)
- SDG 9.c.1 metadata (mobile network coverage). [World Bank](https://worldbank.github.io/sdg-metadata/metadata/en/9-c-1); [ITU](https://www.itu.int/en/ITU-D/Statistics/Pages/SDGs-ITU-ICT-indicators.aspx)
- JMP service ladder, basic water within a 30-minute round trip. [Our World in Data](https://ourworldindata.org/grapher/population-using-at-least-basic-drinking-water)
- DOH Administrative Order 2020-0019 (Philippine Health Facility Development Plan). [UP Law](https://law.upd.edu.ph/wp-content/uploads/2020/05/DOH-AO-No-2020-0019.pdf); the plan. [PHFDP 2020–2040](https://washinhcf.org/wp-content/uploads/2025/04/DOH_PHILIPPINE-HEALTH-FACILITY-DEVELOPMENT-PLAN-2020_2040.pdf)
- RA 9003, Ecological Solid Waste Management Act. [ADB](https://lpr.adb.org/sites/default/files/2024-05/philippines-ra-09003.pdf)
- Arderne, C. et al. (2020). Predictive mapping of the global power system using open data. *Scientific Data* 7. [link](https://link.springer.com/article/10.1038/s41597-019-0347-4); [World Bank blog](https://blogs.worldbank.org/energy/using-night-lights-map-electrical-grid-infrastructure)
- High Resolution Electricity Access. [HREA methods](https://hrea.isr.umich.edu/methods.html); [data](https://hrea.isr.umich.edu/data.html). Stewart, B. and Sánchez-Andrade Nuño, B. (2024). Lost in the Dark. *Joule*.
- DPWH Atlas 2025, Roads, Table 9: length by IRI condition per region and district office, CY 2023. [DPWH](https://www.dpwh.gov.ph/dpwh/dpwhatlas2025/road.html); DPWH Atlas 2023 write-up, Table K: average IRI per region, CY 2023 (the website's Table 8 shifts Regions V to IX one row).
- DPWH Atlas 2021 road write-up, Table O: 2019 road roughness index by region, by length and percent distribution (NRRIP III); also in the 2020 write-up.
- DPWH Atlas road write-ups 2020 to 2023: national road length by surface type per region (2020 and 2021, Figure G; 2022, Figure 11; 2023, Table I). DPWH Atlas bridge write-ups 2020, 2022 and 2023: summary of existing national bridges by type per region, as of 2007, 2022 and 2023.
- DPWH Atlas road write-ups 2020 to 2023: visual road condition of national roads, 2019 to 2023 (2020 and 2021, Figure K; 2023, Figures 12 and 13, regions for 2023).
- DPWH historical archive of road and bridge statistics, 1982 to 2025: national roads by surface type and by condition, national bridges, and all roads by administrative class, per region (1982 to 1999 from DPWH's 2012 compilation; the 2025 tables are those of October 2024).
- Speedtest® by Ookla® Global Fixed and Mobile Network Performance Maps. [AWS Open Data Registry](https://registry.opendata.aws/speedtest-global-performance/) (CC BY-NC-SA 4.0)
- gridfinder data, v1.1.1. [Zenodo 3628142](https://zenodo.org/records/3628142)
- UNICEF Giga school mapping. [arXiv 2412.14870](https://arxiv.org/pdf/2412.14870); [UNICEF](https://www.unicef.org/innovation/school-mapping)
- Kontur Population. [Kontur](https://kontur.io/?p=546); [BTAA catalog](https://geo.btaa.org/catalog/38f46aa9-00dd-4ac9-98c9-5ecaea384c9f)
- LLM classification of OpenStreetMap points of interest. [arXiv 2405.11715](https://arxiv.org/pdf/2405.11715)
