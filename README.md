# RIDI dashboard

Executive dashboard for the **Regional Infrastructure Development Index** (RIDI) across the 18 regions of the Philippines, 2020–2025.

It tracks the composite index, its two sub-indices — EIDI (economic infrastructure) and SIDI (social infrastructure) — and seven sector scores, each built from five dimensions and two indicators per dimension.

**Live:** https://bcmagtalas.github.io/ridi-executive-dashboard/

![Regional map view: choropleth of RIDI by region with the ranked list of all 18 regions](docs/map.png)

> **Data note.** The index scores come from a synthetic regional panel generated for this prototype; none of them describe actual regional conditions. The infrastructure map is the exception: it shows real features mapped in OpenStreetMap.

## Views

![Executive summary view: position of the selected region among all regions, its sector profile, headline figures and a short reading](docs/overview.png)

| View | What it answers |
| --- | --- |
| Executive summary | Where the selected region sits (Figure 1) and its sector profile (Figure 2) |
| Regional map | Choropleth of any index, sector or dimension score, with legend, scale bar and north arrow (Figure 3) |
| Infrastructure planning | Roads, rail, airports, ports, power, health, education, water and telecom from OpenStreetMap over a population grid, with search, facility details and per-person or per-area rank for the selected region (Map 1) |
| Trajectory | 2020–2025 trend against the island-group and national averages (Figure 4) |
| Sector diagnostic | Dot plot of each sector or dimension against the average, with optional peer regions (Figure 5) |
| Ranking | All 18 regions ordered by any metric, against the national average (Figure 6) |
| Economic–social position | EIDI against SIDI, by quadrant (Figure 7) |
| Sector matrix | All 18 regions and every sector as a sortable heat map (Figure 8) |
| Island groups | Luzon, Visayas and Mindanao means, with all 18 regions as dots and in a table under their group, against the group mean (Figure 9) |
| Index framework | Tree diagram of how the index is built, down to indicator level (Figure 10) |
| Methods | How travel time by road and ferry is modelled: network, speeds by road class, ferries, walking, the search and its limits; also feeds the Rural Access Index and bridge analysis |

Filters (year, region, comparison set) and the open view live in the URL, so any view can be shared as a link, for example `?view=map&region=R07&set=visayas`. **Export CSV** downloads the rows behind the current year and comparison set. Ranking and the sector matrix always show all 18 regions, ranked nationally: with an island group chosen, its regions stay in full colour and the rest are drawn faintly, and selecting one of those switches the comparison back to National. Their CSV export also covers all 18 regions, with a column marking the island group's.

### Infrastructure planning

![Infrastructure map view: OpenStreetMap roads, rail, ports, hospitals, power and dams around Central Visayas, with the region's counts, density and rank for each layer](docs/infrastructure.png)

The infrastructure map draws 31 layers in seven groups on a [MapLibre](https://maplibre.org/) map over the [OpenFreeMap](https://openfreemap.org/) Positron basemap:

| Group | Layers |
| --- | --- |
| Transport | Major roads (motorway, trunk, primary), secondary roads, tertiary roads, road bridges, railways, airports and airstrips, ports and ferry terminals, ferry routes, bus terminals, lighthouses |
| Social | Hospitals, clinics and health centres, schools, universities and colleges |
| Energy | Power plants, transmission lines, substations |
| Water and flood control | Dams, water and wastewater treatment, water storage (towers, tanks, covered reservoirs), canals, flood and coastal defences (dikes, sea and flood walls, breakwaters, groynes) |
| Telecom | Telecom masts and towers, data centres |
| Disaster response and safety | Fire stations, police stations, evacuation centres and assembly points |
| Local government, markets and industry | Barangay, municipal, city and provincial halls, public markets, waste facilities (landfills, transfer stations, materials recovery), economic zones and industrial estates |

The side table gives each layer's count (or length in km) for the selected region, per 100,000 people or per 1,000 km² of land, and its rank among the regions in the comparison set. **Export CSV** on this view downloads those figures for every region.

- **Population density** shades the map with the [Kontur Population](https://data.humdata.org/dataset/kontur-population-philippines) grid (2023, H3 hexagons of about 5 km²).
- **Search** finds any named facility or road among about 64,000 features, or a region by name.
- **Click a feature** for its attributes and surroundings: people within 2, 5 and 10 km, the straight-line distance to the nearest hospital, clinic, school, port and airport, the mapped hazards at the site (below), and its coordinates to check in [HazardHunterPH](https://hazardhunter.georisk.gov.ph/map).
- **Heatmap** redraws one point layer as a density surface.
- **Filter** (the funnel beside a layer) narrows it by class: road class, rail type, port or ferry terminal, power plant source (solar, hydro, wind, geothermal, coal, oil and diesel, gas, biomass), minimum transmission voltage (69 to 500 kV), university or college, and water or wastewater treatment. The map, counts, rates and ranks all follow the filter.
- **Download** (beside the heatmap) saves the layers switched on, as filtered, for the selected region as one GeoJSON file.

The **Access** tab measures the straight-line distance from every populated grid cell to the nearest hospital, clinic, school, university, port, airport, town or city hall, fire station, all-season road, substation, water treatment plant or telecom tower, and shades the map by that distance against a threshold you choose (defaults: hospital 10 km, hospital or clinic 5 km, school 3 km). The distances are measured ahead with Whitebox's `near` tool (see Straight-line access below), on the ellipsoid in each cell's UTM zone and, for power lines and roads, to the line itself.

In the Access explorer and the project tool, **airport** means one with scheduled passenger flights (45 of the 197 mapped aerodromes; `src/data/scheduled-airports.json`). The map layer and a feature's surroundings still include every aerodrome.

For hospitals, clinics, schools, universities, ports, airports, town or city halls and fire stations, **Travel time** measures instead the minutes by road and ferry (defaults: hospital 30 min, hospital or clinic 20, school 15, fire station 15, town or city hall 30, university and port 60, airport 120). The times come from a model of the mapped network: every drivable road at a set speed by class (80 km/h on expressways, 60 trunk, 50 primary, 40 secondary, 30 tertiary, 25 unclassified, 20 residential, 12 tracks), two-way, with no traffic, road condition or turns; ferry routes at 20 km/h plus an hour of waiting and boarding per crossing; and a walk at 5 km/h in a straight line between a cell's centre or a facility and the nearest road. People on islands with no mapped ferry route and no facility of their own are counted as having no mapped route, shown dark on the map. Town or city halls are the municipal, city and provincial halls among the mapped halls, picked by name. Site suggestions stay on straight-line distance.

**All-season road** is the distance to the nearest mapped road other than a track, and adds the **Rural Access Index** (SDG 9.1.1): the share of rural people, in grid cells under 300 people per km², within 2 km of an all-season road. OpenStreetMap does not record surface or condition, so the index is an upper bound.

It reports:

- people beyond the threshold in the selected region, against the national share, and every region in the comparison set ranked by that share;
- how evenly distance falls within the region, as a Lorenz curve with its Gini coefficient and the average distance of the nearest and farthest fifths of residents;
- the largest gaps: underserved people grouped into H3 areas of about 250 km², each with a button that zooms the map to it.
- where to build next: 1 to 10 suggested sites for the selected region, chosen by greedy maximal coverage (each site adds the most people not yet within the threshold, after the sites before it), drawn as numbered points with their reach. **Add them to the pipeline** turns them into proposals on the Projects tab.

Access to power is measured to the transmission grid, as the distance from each grid cell to the nearest mapped power line of 69 kV and up (with lines of untagged voltage), 230 kV and up, or 500 kV (defaults 10, 20 and 50 km). It shows how far places are from the grid backbone, not whether households have electricity: that depends on the local distribution network, which OpenStreetMap barely maps. Household electrification rates (PSA census, NEA) would be the measure for that. Power plants are not an access target, since people are served through the grid, not by the nearest plant. Site suggestions apply to point facilities only.

Each suggested site is tagged with the hazards it is exposed to (see Risk).

Straight-line distance understates travel, most of all across water and mountains, so read the figures as a lower bound on what people actually face.

The **Risk** tab shows five natural hazards from open global datasets and counts what lies in their reach, for the selected region against the country:

| Hazard | Exposed means | Source |
| --- | --- | --- |
| River flood | 100-year flood depth of 0.5 m or more | Aqueduct Floods v2, riverine, historical climate |
| Coastal flood | 100-year coastal flood (storm surge and high tide) of 0.5 m or more | Aqueduct Floods v2, coastal, historical, no subsidence |
| Landslide | High or very high susceptibility | NASA Global Landslide Susceptibility Map |
| Typhoon wind | 100-year wind of 160 km/h or more (10-minute sustained) | STORM tropical cyclone wind speed return periods, West Pacific |
| Active fault | Within 2 km of a mapped active fault | GEM Global Active Faults Database |

It reports the share and number of people exposed, the count or length of each kind of infrastructure exposed (29 of the 31 layers; ferry routes and lighthouses are left out), and every region ranked by the share of people exposed; for typhoon wind, also the average 100-year wind where people live. The map shades the hazard's classes, or draws the faults. Compare carries the same shares, and the assistant can read them, or the hazards at any point.

The **Sectors** tab measures the **Access** dimension of each of the seven RIDI sectors from the map, with two to four indicators per sector scored for every populated grid cell and weighted by people. The method, its sources, where AI applies and what the map cannot tell are in [docs/access-methods.md](docs/access-methods.md); every threshold is checked against the literature in [docs/access-literature-review.md](docs/access-literature-review.md):

| Sector | Indicators | National |
| --- | --- | --- |
| Health | A hospital or clinic within 30 min and a hospital within 1 h by road and ferry (the DOH standard, AO 2020-0019); facilities per 10,000 people within 60 min, each shared among everyone who can reach it (enhanced two-step floating catchment area, E2SFCA), against the DOH target of one per 20,000 | 89.6%; 78 of 100 |
| Education | Basic: a school within 30 min on foot (5 km/h on every road); schools per 10,000 within 30 min (E2SFCA) against the national ratio. Higher: a university or college within 60 min | 98.0%; 69 of 100; 94.0% |
| Transport | Road: Rural Access Index (SDG 9.1.1); a bus terminal within 30 min. Sea: a port or ferry terminal within 60 min. Air: an airport with scheduled flights within 2 h | 93.6%; 80.4%; 84.1%; 81.0% |
| Energy | Within 5 km of the distribution grid as gridfinder predicts it, or 10 km of a 69 kV+ line or substation; settlements' electrification from night lights (High Resolution Electricity Access, 2020) | 95.9%; 81.9% |
| Water | Drinking water on premises; safely managed drinking water (SDG 6.1.1). Both modelled by province for 2020 (Greenwood et al. 2024, Science) | 64.7%; 26.5% |
| ICT | Mobile speed tests in or around the cell, or a mapped tower within 5 km; fixed and mobile speed tests averaging 25 Mbps or more (Ookla, 2024 Q4) | 90.8%; 92.1% |
| Solid waste | A materials recovery facility or transfer station within 30 min; a landfill within 60 min | 48.0%; 67.2% |

A sector's score is the mean of its measured indicators, out of 100, so road counts for two of transport's four and higher education for one of education's three; the overall score is the mean of the seven: 77 nationally, from 59 in MIMAROPA, 60 in BARMM and 61 in Zamboanga Peninsula to 90 in NCR; by province from 37 in Sulu, 41 in Tawi-Tawi and Apayao to 90 in Cavite and Metro Manila. How firm the ranking is: under 5,000 random weightings of the seven sectors, NCR ranks 1st or 2nd and BARMM 16th to 18th, and the Cordillera moves most (11th to 16th, 5th to 95th percentile); weighting every indicator equally instead of every sector moves no region more than one place. Health availability is 70, 78 and 81 of 100 with a 30, 60 or 90 minute catchment, and no region moves more than one place. The floating catchment counts crowding as well as distance, so NCR, with every service in reach, scores second lowest of all regions on education (79, after BARMM's 76): its schools are shared among more people. Airport reach counts only the 45 aerodromes with scheduled passenger flights (scripts/scheduled-airports.mjs); the yearly series below still counts every aerodrome, so its transport and overall scores run higher than today's. The tab shows the selected region's sectors against the country, each sector's indicators and definitions, its provinces lowest first and every region ranked, and maps the chosen sector's score per cell. Electrification, the grid's reach and ICT come from open data beyond OpenStreetMap, made with night lights and machine-learned settlement maps (HREA, gridfinder) and from speed tests (Ookla), built by `scripts/build-sector-extra.mjs`: night lights read dim or intermittent light as unlit, and places with no speed tests count as unserved. Water is not mapped but modelled, a province's share from household surveys and covariates, for 2020, held for every year of the series; the 5 km proxy it replaces is contradicted by the literature. The tab also follows each score from the end of 2021 to the end of 2025: a chart of the region against the country, each sector in 2021 and 2025, and each province's change. Each year is rebuilt from scratch: OpenStreetMap as it stood on 31 December, WorldPop's people for that year, that year's fourth-quarter speed tests and that year's NASA Black Marble night lights, people counting as electrified within 3.1 km of any lit pixel, the distance at which the 2020 lights match HREA's 2020 figure (Black Marble sets faint light to zero, so no brightness threshold can). Nationally the overall score rose from 75 to 79, most of it internet (73% to 95% of people where speed tests average 25 Mbps), seaports (77% to 85%), electrification (84% to 91%), waste collection and disposal and health; Eastern Visayas and Zamboanga Peninsula gained 7 points and BARMM 6, NCR none. Checked against the published Black Marble electrification map (Chakraborty et al. 2025, Earth's Future; it ends in early 2022, so cannot carry the series), the 2021 regional figures rank alike (Spearman 0.92). Part of any gain is mapping catching up with what was already built, so a rise is an upper bound on new infrastructure. Beside transport, and not scored, the tab shows DPWH's 2023 road roughness survey of national roads (Atlas 2025, Table 9, with the 2023 write-up's regional averages; the website's Table 8 shifts Regions V to IX one row): 43% of the 13,084 km surveyed is poor or bad (IRI over 5 m/km), from 22% in Eastern Visayas to 75% in BARMM and 83% in the Cordillera; with Transport chosen it lists the region's district offices, roughest first. The 2019 round (12,426 km, no BARMM) sits beside it; it surveyed a different set of roads, so the two years are not a trend. Each covers about 38% of national roads, with no MIMAROPA. DPWH's visual condition survey, which rates the whole network every year, is shown too: poor or bad rose from 14.9% of national roads in 2019 to 20.3% in 2022 and eased to 18.3% in 2023, from 10% in NCR to 31% in Bicol and 32% in Cagayan Valley in 2023. Each region's national road length and paved share for 2020 to 2023 and its bridges for 2007, 2022 and 2023 are listed with them: Zamboanga Peninsula went from 91.4% to 95.2% paved and from 255 bridges in 2007 to 332. DPWH's historical archive carries each region back further, to 1982 for roads and 2006 for bridges: Bicol's national roads went from 52% paved in 1982 to 98% in 2023, the Cordillera's from 23% in 1990; the archive's office, province and district tables and bridges by type are transcribed too, in `scripts/data/dpwh-archive/` (`scripts/prep-dpwh-history.mjs`, `scripts/prep-road-roughness.mjs`, `scripts/prep-dpwh-assets.mjs`, docs/access-methods.md). The assistant reads the same figures through its `sector_access` tool. These scores are measured; the RIDI index panel elsewhere in the dashboard is still illustrative.

**Critical bridges**, the Risk tab's second view, ranks the road bridges (tertiary roads and above) by what their closure would cost. For each bridge it counts the people whose fastest route to the nearest hospital, or town or city hall, crosses it (from the travel-time model below), and the detour a trip across it takes if it closes: the quickest way from one end to the other by road or ferry without it, up to 4 hours. Bridges with no way round within 4 hours are drawn dark. The list gives the region's most critical bridges by person-hours at stake (people crossing times the detour, a bridge with no way round counted at 4 hours), and the regions are ranked by the same total. The detour is the most a trip can lose, since some people would turn to another hospital instead, and a road or ferry missing from OpenStreetMap makes a bridge look more critical than it is. Clicking a bridge anywhere on the map gives the same figures on its card, and the assistant can rank them.

These are global models on a grid of about 1 km, and fault traces are mapped at regional scale: they show where hazard is likely, not what will happen at a given site. The official hazard maps of PHIVOLCS, MGB and PAGASA are in [HazardHunterPH](https://hazardhunter.georisk.gov.ph/map); its data is served through token-protected services, so the dashboard links to it rather than reading from it. Feature cards and project sites give the longitude and latitude to enter in its Long-Lat tool.

The **Projects** tab tests a proposal before it is built. Choose a type, click the map to place a facility or trace a road, railway or transmission line, and it reports:

- for a facility, the people brought inside the planning threshold for the first time (the reach circle and the newly served grid cells are drawn on the map), and the people within 2, 5 and 10 km;
- for a power plant, the distance to the nearest mapped transmission line and substation;
- for a line, its length, the people within its corridor (2 km for roads, 5 km for rail and transmission), how many of them are now beyond that distance from the existing network, and the hospitals, schools and ports it passes;
- with a cost entered, the cost per person newly served;
- the mapped hazards at the site, or the length of a line inside each hazard zone, with the coordinates for HazardHunterPH.

Projects saved to the pipeline (with status, opening year and cost in ₱ million) stay in the browser's local storage and are drawn on the map in black. The pipeline total counts each newly served person once per kind of facility. **Export GeoJSON** writes the pipeline for GIS or for another browser; **Import** reads it back, or any GeoJSON of points and lines.

The **Outlook** tab carries the region forward:

- population to 2030 and 2035 at its 2022–2025 growth rate (OCHA ADM1 figures), compounded from the 2023 grid;
- the extra hospitals, clinics, schools and universities that growth implies, either to keep today's people per facility or to reach the national ratio, next to the pipeline projects of each kind in the region;
- the share of people beyond the Access threshold today and after each opening year of matching pipeline projects;
- power supply from the Department of Energy's lists: installed generating capacity by fuel group (fossil, renewable, storage), grid and off-grid, in MW per 100,000 people against the national figure, with the committed and indicative private-sector projects on the same scale and committed capacity by target year; and the solar and wind resource over its land (Global Solar Atlas, Global Wind Atlas);
- an ordinary least-squares trend of RIDI, EIDI or SIDI to 2030 with a 90% prediction band, against the national mean. Six annual points make this a direction, not a forecast.

Facility counts are not capacities: the data has no beds or classrooms. Power is the exception, with DOE capacity in megawatts (below).

The **Compare** tab sets the selected region beside two others (by default the two nearest to it on RIDI) and the country: population, growth and density; the three index scores; the share of people beyond 10 km of a hospital, 5 km of any health facility and 3 km of a school; installed and committed generating capacity per 100,000 people, the renewable share (DOE), solar PV output and the share of land with strong wind; the share of people exposed to each hazard and the 100-year typhoon wind; and every layer per 100,000 people. The strongest of the three regions on each row is in bold, and the two comparison regions are outlined with dashes on the map.

The **Ask** tab puts questions to Claude, Anthropic's model, with your own Anthropic API key. Claude answers by calling the dashboard's own figures as tools rather than from memory: a region's profile, regions ranked on any index or layer, access to a facility with its largest gaps, suggested sites (with their hazards), the outlook to 2035, power supply, hazard exposure for a region or a point, the most critical bridges, and your pipeline. It can also select a region or move the map to a place it names. Ask, for example, where hospital access is weakest in a region and where three new hospitals would help most, or for a short brief on the pipeline.

- The key is kept in the browser's local storage and sent only to Anthropic's API, which the page calls directly; the site has no server. **Forget key** removes it. Questions, and the figures looked up to answer them, go to Anthropic and are billed to the key's account.
- The default model is Claude Opus 5.5, with Sonnet 5.5 and Haiku 5.5 to choose from. On Opus and Sonnet, server-side fallback is on: if the model declines a question, the API can answer it with a fallback model.
- The assistant's answers carry the same limits as the figures it reads (OpenStreetMap coverage, straight-line distance, the illustrative index panel), and it is told to say so where they matter.

**Open in GeoLibre** opens the dashboard's analyses in [GeoLibre](https://geolibre.app/), a free browser GIS built on MapLibre, as a project ready to query, chart and print. It reads `public/infra/ridi-infrastructure.geolibre.json` from the deployed site, so the button works on the live site, not on a local dev server. The project holds six groups of layers, each with its own popup, legend and metadata (abstract, source and licence):

| Group | Layers |
| --- | --- |
| Regional analysis | One polygon per region carrying every regional figure, mapped as fifteen choropleths in five classes at the quintiles: people beyond 10 km of a hospital, 5 km of a hospital or clinic and 3 km of a school; people more than 30 minutes by road and ferry from a hospital or a town or city hall; the Rural Access Index; bridge person-hours at stake per 1,000 people; MW per 100,000 people and the renewable share; people exposed to river floods, coastal floods, landslides and faults; the 100-year typhoon wind where people live; and RIDI 2025, marked illustrative. Switch on one at a time. |
| Access, travel time and bridges | Populated H3 cells beyond each of the three distances, shaded by distance; cells more than 30 minutes by road and ferry from a hospital or a town or city hall, shaded by minutes, with no route darkest; rural cells more than 2 km from an all-season road (the people the Rural Access Index leaves out); and the bridges on someone's fastest hospital route, coloured by the detour if closed, with the people crossing each. Each cell's popup gives its travel time to every kind of facility. |
| Planning | Layers that follow the **App Controls** at the top of the layer panel: populated cells farther than a chosen time (15 minutes to 4 hours) from a chosen kind of facility (hospital, hospital or clinic, school, town or city hall, port, airport) in one region or all; the first 1 to 40 new hospitals to build, numbered, with a straight-line radius around each; the facilities in a chosen hazard zone, by type; and RIDI in a chosen year. Fixed layers: hospital catchments (the people each hospital is nearest to by road and ferry), hospital load, and the people both more than 30 minutes from a hospital and in a flood or landslide zone |
| Network lab | Every province shaded by the share of people more than 30 minutes by road from a hospital, each opening its own network-lab project from its popup; and Masbate province worked through with GeoLibre's Whitebox network tools: the roads within 30 minutes of a hospital (service area), with and without the roads in flood zones; the fastest route from each town hall to a hospital (closest facility); new hospitals by location-allocation; the junctions on the most shortest paths (betweenness centrality); the roads not joined to the main network (connected components); and the hospitals each town hall reaches within an hour (accessibility). Two App Controls choose the road closures (none, flood or landslide) and the number of new hospitals (1 to 8). |
| Natural hazards | River and coastal flood depth, landslide susceptibility and typhoon wind zones by class, and the active faults |
| Infrastructure | The 31 OpenStreetMap layers, with roads, transmission lines and hospitals on |

The project opens as one large map of people more than 30 minutes from a hospital, with the travel-time cells, the hospitals, the ten best new hospital sites (numbered black points) and the legend showing; switch layers in the layer panel to see the others. The App Controls are DuckDB queries and vector tools that GeoLibre reruns in the browser whenever a control changes; the first change takes about half a minute while GeoLibre loads its query engine. GeoLibre shows a derived layer's saved output when a project opens rather than computing it, so the build saves each output at the controls' default values (`public/geolibre/default-*.geojson`). The project carries 42 charts that follow the controls and layers: a total, chart by region and histogram for the people beyond the chosen travel time; the people below the chosen access score for the chosen sector, a total and by region, and the regions' access scores, overall and for each of the seven sectors; the people the chosen new hospitals reach, their list in order, a coverage curve and a chart by region; exposed facilities by hazard and region; people per hospital catchment; RIDI in the chosen year; RIDI against hospital access; six for the Masbate network lab; two ranking the provinces by the people a flood cuts off and by the share far from a hospital; and the nine regional bar charts. GeoLibre cannot open its chart panel from a project, so to see them switch the workspace (in the top bar) to **Analyst**, then choose **Processing > Dashboard**. Eleven saved models wait under **Processing > Model builder**, in the **Developer** workspace: three GeoLibre pipelines (hospitals in a river flood zone with a 2 km working area, schools within 10 km of the chosen new hospitals, and exposed facilities counted by region) and the eight Whitebox runs of the network lab, each a graph of the Masbate layers into one Whitebox network tool. Pick one under **Saved models** and press **Run**; each adds its result as a layer. Basemaps and historical imagery are switched on as plugins; swipe, elevation profile, Overture Maps, grids and the rest are in the **Plugins** menu, left off because they draw on the map as soon as they start. It also has bookmarks for the three island groups, the ten best new hospital sites and every region, and a print layout set up as an atlas: one A4 landscape page per region, worst hospital travel time first. Each page frames the region with its surroundings masked, shows its cells more than 30 minutes by road and ferry from a hospital and its hospitals, names the region and its share more than 30 minutes away in the subtitle, and carries a one-row table: people, the shares more than 30 minutes from a hospital, with no road or ferry route to one, more than 30 minutes from a town or city hall and more than 10 km in a straight line from a hospital, and its rank, with legend, scale bar, north arrow, attribution and a footer on the data's limits. **Export PDF** saves all 18 pages as one file. Turn **Atlas** off for a single national page. The print layout uses the same three layers (regions by hospital travel time, the travel-time cells and hospitals); switch layers to print another topic.

**Network lab.** GeoLibre runs the 1,000-odd Whitebox tools in the browser through WebAssembly, but its App Controls rerun only its own vector tools and SQL, not Whitebox. So `node scripts/build-network.mjs <roads.geojsonl>` runs the Whitebox network tools on Masbate (the province with the first new hospital site) through `geolibre-wasm`, the same WebAssembly build, and writes their results as the lab's layers (`public/geolibre/net-*.geojson`) and the figures as `src/data/network-summary.json`; the project saves the same runs as models, so Model Builder gives the same result. The network is every mapped road on Masbate and Ticao, simplified and cut into pieces of at most 1 km, each with its minutes per metre at the class speed (`cost`, Whitebox measures length in metres) and three closure fields for Whitebox's `blocked_field`: `none`, `flood` (the piece crosses a 100-year river or coastal flood zone) and `landslide` (high susceptibility). Whitebox snaps each cell, town and hospital to the nearest road node, and its `max_snap_distance` is in the layer's units, degrees here, so the build passes 10 km as 0.0898°; the walk from the cell to that node and from the node to the hospital is then charged at 5 km/h, as in the national travel times, and a hospital within 5 km in a straight line counts as a walk. There are no ferries or hospitals off the islands. With that, 402,634 of Masbate's 1,076,928 people are within 30 minutes of one of its 10 hospitals; closing the 101 km of road in flood zones brings that to 337,446, and closing the 437 km on high landslide susceptibility to 264,236, with 540,749 people left with no road route to a hospital: a worst case with every such road shut at once. Location-allocation, which keeps the existing hospitals and picks town halls to cut total travel weighted by people, raises the 30-minute figure to 524,039 with three new hospitals and 670,505 with eight. With roads closed a cell can snap to a different road and come out faster; since closing roads only takes routes away, the open time is the fastest of the three runs, and a new site counts only where it beats the existing hospitals. The saved models run Whitebox on the shown roads without the walks, so their results differ from the layers. The topology audit finds the network in 187 pieces; 356 km of road has no mapped link to the main one, which holds 84.5% of the road nodes, and much of that is a mapping gap worth fixing in OpenStreetMap. Network Service Area is not saved as a model: GeoLibre Web passes its `output_mode` option as a file to write, and the tool then fails. Centrality runs on the main roads only (about 10 seconds; on every street it takes minutes).

**Every province.** `node scripts/build-network-provinces.mjs <roads.geojsonl> <provinces dir>` runs the same Whitebox tools on all 83 provinces (the PSA 2023 boundaries from philippines-json-maps, with the four NCR districts as Metro Manila, the City of Isabela in Basilan and the BARMM Special Geographic Area in Cotabato) and `build-geolibre.mjs` writes one GeoLibre project per province, `public/network/<province>.geolibre.json`, with its data in `public/network/<province>/`: the same layers, the eight models, the closure, travel-time and new-hospital controls and the six charts. Open one from the popup of the **Network lab: every province** layer, or from **Province lab** beside **Open in GeoLibre** in the dashboard's Infrastructure section, which lists the provinces of the selected region. To keep 83 networks to a few megabytes each, the roads shipped are lighter than Masbate's: every road but residential streets, living streets and tracks, simplified to about 55 m and cut into pieces of at most 2 km, with fragments under 2 km that join nothing dropped (they caught the nearest-node snap of whole towns); hospitals and roads within 10 km of the province count, so a hospital across the border is reached (Whitebox `select_by_location`, within 10 km of the boundary in UTM zone 51N), and each cell, town hall and hospital belongs to the province it lies in, or the nearest within 10 km (Whitebox `near`); a road piece is closed by flood or landslide if Whitebox finds the hazard class under any point every 100 m along it (`extract_raster_values_at_points` on the class grids); town halls are municipal and city halls and provincial capitols; centrality runs on motorway to secondary roads. Hospital travel times and location-allocation route on every mapped road class, with the same 10 km snap and walks as the full lab, so they agree with the national travel times: 85.9% within 30 minutes on the matching cells against 86.2% nationally, a median gap of 0.4 points by province, and only Dinagat Islands more than 5 points off (8.6 points higher in the lab). That is one cell of 14,416 people near San Jose, 28 minutes from Dinagat District Hospital in the lab and 31 in the national times; across Dinagat's cells the median difference is 0 minutes, but with 167,205 people one cell on either side of 30 minutes moves the share by 8.6 points. No service-area or allocation lines. Masbate comes to 39.2% within 30 minutes there, against 37.4% in the full lab above. Across the provinces, 100.2 million of 117.3 million people (85.4%) are within 30 minutes of a hospital by road; closing the roads in flood zones leaves 91.1 million (77.6%), and closing those on high landslide susceptibility 91.7 million (78.2%). A flood cuts off the most people in Pangasinan (547,833), Nueva Ecija (459,762) and Isabela (447,866); the lowest shares within 30 minutes are Davao Occidental (24.3%), Tawi-Tawi (26.2%) and Masbate. Three new hospitals per province, by location-allocation, would bring another 3.7 million within 30 minutes. The run takes about 15 minutes; a province with a `summary.json` is skipped unless `--force`.

**Story** (beside the button) opens `public/infra/ridi-story.geolibre.json`: the same project with a nine-chapter story map that GeoLibre opens as a presentation, flying from the national picture to the region worst off, the bridge with the most hospital trips at stake, the people far from care in hazard zones, hospital catchments, the new hospital sites, the facilities in harm's way and what a flood does to Masbate's roads. **Exit** leaves the story for the full project.

The planning layers come from `node --max-old-space-size=12000 scripts/build-planning.mjs <roads.geojsonl>`, run after the travel-time build on the same road file. It assigns every populated cell to the hospital it reaches fastest by road and ferry (the catchments and load), picks new hospital sites one at a time from the municipal and city halls more than 30 minutes from a hospital, each where it brings the most people not yet within 30 minutes of an existing hospital or an earlier pick (greedy maximal coverage), and flags the facilities and cells in the river and coastal flood, landslide and fault zones. Typhoon wind is left out of the exposure counts, as most of the country is exposed. The picks are a shortlist for site study, not siting decisions: land, staff, referral networks and site hazards decide. Rebuild the project and its layers with `node scripts/build-geolibre.mjs` after the other build scripts (travel time, bridges, planning and network lab included); set `SITE_URL` to serve the layers from another address.

OpenStreetMap is mapped by volunteers. It is not an official inventory, and coverage differs by region, so a low count can mean unmapped as well as absent.

### Figures

Every chart is a numbered figure, drawn as plain SVG in the style of a printed report: title, subtitle, plot with its own legend, then note and source. Bars start at zero, colours were checked for colour-blind separation, and hovering shows exact values. The download button on each figure saves it as:

- **PNG**: four times screen size, for slides and print.
- **SVG**: an editable vector file with the title and notes as text, for journals and reports.

Map 1 is drawn with WebGL, so it downloads as PNG only.

On a desktop screen (1440 × 900 or larger) each view fits on one screen without scrolling. On shorter screens the page scrolls, but each figure and panel still fits on screen.

## Run it

Requires Node 20 or later.

```bash
npm install
npm run dev
```

```bash
npm run build      # type-check and build to dist/
npm run preview    # serve the build locally
npm run lint
```

## Deploy

The build is a static site in `dist/` with relative asset paths, so it works at a domain root or under a sub-path.

- **Vercel or Netlify.** Import the repository. Build command `npm run build`, output directory `dist`. No other settings.
- **GitHub Pages.** Make the repository public, then set *Settings → Pages → Source* to *GitHub Actions*. The `Deploy to GitHub Pages` workflow publishes on every push to `main`.
- **Any static host.** Upload the contents of `dist/`.

## Project layout

```
src/
  lib/data.ts          index framework, regions and the synthetic panel
  lib/state.ts         URL-backed filters and the figures shared by every view
  charts/              SVG figures (strip, bars, lines, dots, scatter, heat map, tree)
  components/          UI primitives, figure frame, map, metric picker
  lib/exportFigure.ts  PNG and SVG download
  sections/            one file per view
  data/regions.geo.json  region boundaries (generated, see below)
  data/infra-layers.json   infrastructure layer names and colours
  data/infra-summary.json  infrastructure counts per region (generated)
  data/population-summary.json  population and growth per region (generated)
  lib/infraData.ts     layer loading, spatial index, population grid
  lib/access.ts        distance to the nearest facility, shares beyond a threshold, equity, gaps
  lib/projects.ts      proposed projects, their impact, and the pipeline
  lib/outlook.ts       population, facility needs, index trend and access by opening year
public/infra/          one GeoJSON file per infrastructure layer, the population grid, the search index and the GeoLibre project (generated)
public/geolibre/       the regional analysis, access gaps, travel time, critical bridges, hazard zones, planning and network lab layers as GeoJSON for GeoLibre (generated)
scripts/build-geo.mjs  rebuilds the boundary file
scripts/build-infra.mjs  rebuilds the infrastructure layers from OpenStreetMap
scripts/build-search.mjs  rebuilds the search index from the layers
scripts/road-graph.mjs  the road and ferry network shared by the travel and bridge builds
scripts/build-travel.mjs  travel times by road and ferry (Whitebox)
scripts/build-access.mjs  straight-line distance to each kind of facility and to an all-season road (Whitebox)
scripts/compare-access.mjs  checks build-access against the app's own great-circle measure
scripts/travel-whitebox.mjs  the Whitebox routing build-travel uses
scripts/compare-travel.mjs  checks two travel builds against each other, cell by cell
scripts/whitebox-network.mjs  the Whitebox network runs the bridge and planning builds use
scripts/compare-bridges.mjs  checks two bridge builds against each other
scripts/compare-planning.mjs  checks two planning builds against each other
scripts/hazards-whitebox.mjs  the Whitebox tools the hazard build uses
scripts/compare-hazards.mjs  checks two hazard builds against each other
scripts/build-bridges.mjs  bridge criticality: people crossing each bridge and the detour if it closes
scripts/build-population.mjs  rebuilds the population grid
scripts/build-hazards.mjs  rebuilds the hazard maps and exposure counts
scripts/build-planning.mjs  hospital catchments, new hospital sites and hazard exposure for GeoLibre
scripts/build-network.mjs   the Masbate network lab: Whitebox network tools through geolibre-wasm
scripts/build-network-provinces.mjs   the network lab for every province (public/network)
scripts/compare-network-provinces.mjs compares two sets of province summaries and the GeoLibre rankings
scripts/build-geolibre.mjs  rebuilds the GeoLibre project, its story version and its analysis layers
```

### Using real data

Replace `PANEL` in `src/lib/data.ts` with rows of the same shape (`RegionYear`: year, region code, RIDI, EIDI, SIDI and the seven sector scores, all 0–1). Dimension and indicator scores are currently derived from sector scores with fixed weights (`dimensionScore`, `indicatorScore`); swap those for measured values when they exist.

### Region boundaries

`src/data/regions.geo.json` merges the low-resolution province boundaries of [philippines-json-maps](https://github.com/faeldon/philippines-json-maps) (MIT, © James Faeldon) into one shape per region, including the Negros Island Region. To rebuild it, download the `latest/geojson/regions/lowres/provdists-region-*.0.001.json` files into a folder and run:

```bash
npm run build:geo -- path/to/folder
```

### Infrastructure layers

The infrastructure files are built from an OpenStreetMap extract of the Philippines with GDAL (`ogr2ogr` 3.8 or later). Download `philippines-latest.osm.pbf` from [openstreetmap.fr](https://download.openstreetmap.fr/extracts/asia/) or [Geofabrik](https://download.geofabrik.de/asia/philippines.html), then run:

```bash
OSM_DATE=2026-12-05 node scripts/build-infra.mjs path/to/philippines-latest.osm.pbf
```

To rebuild only some layers and keep the rest of the summary, list them in `ONLY`, for example `ONLY=bridges,ferry_routes`. Bridges are one point per bridge at its middle, with its length in metres (`m`); the two carriageways of a divided road's bridge count once.

Each line feature carries its main region (`r`), total length in km measured before simplification (`km`), its length in each region when it crosses a boundary (`rk`), and for transmission lines the highest voltage in kV (`kv`); the app totals filtered lines from these. Then rebuild the search index with `node scripts/build-search.mjs`. Layer definitions (OSM tags) are in the script; names and colours are in `src/data/infra-layers.json`. Map data © OpenStreetMap contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright).

### Travel time

`scripts/build-travel.mjs` builds `public/infra/travel.json` from the drivable roads and ferry routes of the same extract (see the comment at the top of the script for the `ogr2ogr` export), the population grid and the facility layers. It makes a graph of about 13 million road nodes, links ferry landings within 3 km of a road, routes from every facility of each kind at once with Whitebox's network service area tool (geolibre-wasm, the engine GeoLibre runs; `scripts/travel-whitebox.mjs`), and stores minutes per grid cell (cut off at 12 hours) plus the distance from each cell to an all-season road. A cell or facility beside a stray road fragment also snaps to the nearest node of a large network and of the main network, so breaks in the mapping do not strand it. It needs about 14 GB of memory and 50 minutes:

```bash
node --max-old-space-size=16000 scripts/build-travel.mjs path/to/roads.geojsonl
```

To check the routing, build the same file with the graph's own Dijkstra (three minutes) and compare; the two agree to the minute on every cell:

```bash
node --max-old-space-size=16000 scripts/build-travel.mjs path/to/roads.geojsonl --engine=dijkstra --out=public/infra/travel-dijkstra.json
```

```bash
node scripts/compare-travel.mjs
```

Run it after `build-infra.mjs` and `build-population.mjs`. The network itself is built in `scripts/road-graph.mjs`, which the bridge build shares.

### Straight-line access

`scripts/build-access.mjs` measures the straight-line distance from every populated grid cell to the nearest facility of each kind the Access tab offers, and to the nearest all-season road (every mapped road but tracks, simplified to about 55 m), with Whitebox's `near` tool through geolibre-wasm. Each cell is measured in its UTM zone (50N, 51N or 52N), so distances are on the WGS 84 ellipsoid rather than a sphere, and lines are measured to the line rather than to points along it. It writes `public/infra/access.json`, hundredths of a km per cell, which the Access tab, the Rural Access Index and the GeoLibre gap layers read. About a minute for the facilities; the roads take longer:

```bash
node --max-old-space-size=12000 scripts/build-access.mjs path/to/roads.geojsonl
```

`node scripts/compare-access.mjs` compares it with the great-circle distances the app used to measure itself: the means differ by 6 to 70 m, and the share of people beyond each default threshold by under 0.1 point (the sphere overstates north–south distances by about 0.5% at these latitudes).

### Access by sector

`scripts/build-sector-extra.mjs <dir>` first turns three downloads into per-cell values (`public/infra/sector-extra.json`): HREA's 2020 electrification probabilities for the Philippines, Ookla's fixed and mobile speed-test tiles for 2024 Q4, and gridfinder's predicted grid; its header gives the files and the GDAL and Python steps that cut them to the Philippines, and `-ovr NONE` matters there, since without it gdalwarp sums the raster's overviews instead of its pixels. The speed tests are CC BY-NC-SA 4.0, so the ICT and overall scores carry that licence.

`scripts/build-sector-access.mjs` builds the Sectors tab's figures (`src/data/sector-access-summary.json`: national, the 18 regions and the 83 provinces) and the per-cell scores (`public/infra/sector-access.json`), from the travel times, the straight-line distances and the province labs' cells, after those builds:

```bash
node --max-old-space-size=16000 scripts/build-sector-access.mjs path/to/roads.geojsonl
```

The floating catchments run a Dijkstra search bounded at the catchment time from each facility over the same road graph as the travel times (6,884 hospitals and clinics at 60 minutes, 50,991 schools at 30), about 8 minutes in all; the new travel times (terminals, materials recovery facilities, landfills) use the same model as `build-travel.mjs`. `build-geolibre.mjs` then adds the **Access by sector** region maps, the **Access by sector: provinces** layer, the **Sector access cells** and, under App Controls, **Access score for** a sector and **Access score below** a value, which drive **People below the access score**, with charts by region.

### Access by sector, 2021 to 2025

`scripts/build-sector-series.mjs <dl> <work>` reruns the whole access pipeline for the end of each year, 2021 to 2025, into `<work>/<year>/`, and writes `src/data/sector-access-series.json`. For each year it cuts the year's map from OpenStreetMap's full history with `osmium time-filter` (Geofabrik's `philippines-internal.osh.pbf`, which needs an OpenStreetMap login), builds the facility layers and roads (`build-infra.mjs`, `ogr2ogr`), puts WorldPop Global2's people for the year on the grid's cells (`build-population-year.mjs`, the cells and regions held at today's), routes with `build-travel.mjs --engine=dijkstra` (the same minutes as Whitebox in a few minutes), measures straight-line distances (`build-access.mjs`), cuts the year's Ookla tiles (`prep-series.py ookla`) and scores the cells (`build-sector-extra.mjs`, `build-sector-access.mjs`). The scripts read and write `INFRA_DIR` instead of `public/infra` for this. Each step is skipped when its output exists, so a run resumes; about 7 minutes a year on top of the snapshot.

```
GRID=path/grid_ph.geojsonl HREA=dir/with/ls_sum.bin node --max-old-space-size=16000 scripts/build-sector-series.mjs dl work
```

`dl` holds `philippines.osh.pbf`, `phl_pop_<year>_CN_100m_R2025A_v1.tif` for 2020 to 2025 ([WorldPop](https://data.worldpop.org/GIS/Population/Global_2015_2030/R2025A/), CC BY 4.0) and `<year>-10-01_performance_{fixed,mobile}_tiles.parquet` (Ookla, CC BY-NC-SA 4.0). Electrification comes from NASA Black Marble's yearly night lights in `dl/viirs` (VNP46A4, tiles h29v07, h29v08, h30v06, h30v07 and h30v08 for 2020 to 2025, from [LAADS](https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A4/) with an Earthdata login; without them the series holds HREA 2020): `GRID=... node scripts/electrify-series.mjs dl work` finds the distance from light at which 2020's lights give HREA's 2020 national figure (3.07 km), scores each year with it, and `build-sector-series.mjs dl work --merge` rewrites the series.

### Bridge criticality

`scripts/build-bridges.mjs` builds `public/infra/bridges-critical.json` from the same roads export and the bridges layer as lines (the raw `bridges.geojson` that `build-infra.mjs` leaves in its work folder). It matches each bridge's segments to the network, grows the shortest-path tree from every hospital and from every town or city hall, loads each grid cell's people where it joins the network and sums them up the tree, so each bridge gets the people whose fastest route crosses it. It then closes each bridge in turn and searches from both ends at once for the quickest way round, up to 4 hours. About 8 GB of memory:

```bash
node --max-old-space-size=16000 scripts/build-bridges.mjs path/to/roads.geojsonl path/to/work/bridges.geojson
```

### Power plants and projects (DOE)

Generating capacity comes from the Department of Energy's monthly lists, downloaded as PDF from [doe.gov.ph](https://doe.gov.ph/electric-power-industry-projects/list-of-existing-power-plants-grid-connected): the List of Existing Power Plants, grid-connected (as of 31 October 2026) and off-grid (31 March 2026), and the [Private Sector-Initiated Power Projects](https://doe.gov.ph/electric-power-industry-projects/private-sector-initiated-power-projects), committed and indicative (31 October 2026). To refresh them, save the PDFs under the names listed at the top of `scripts/doe/extract_doe.py`, then run:

```bash
pip install pdfplumber
DOE_EXISTING=2026-10-31 DOE_OFFGRID=2026-03-31 DOE_PROJECTS=2026-10-31 python scripts/doe/extract_doe.py path/to/pdfs public/power/doe.json
node scripts/build-power.mjs
```

The first writes every generating unit and project to `public/power/doe.json`. The second groups units into stations, writes the per-region summary the app reads (`src/data/power-summary.json`), and matches stations to the OpenStreetMap power plants by name, region and fuel, adding `mw`, `dep` (dependable MW) and `doe` to the matched points; run it after `build-infra.mjs`, which rewrites that file. The grid totals per region and fuel agree with DOE's own summary per region (36.3 GW including battery storage, which DOE's summary leaves out). 133 of 265 mapped plants match a station, about 70% of installed MW; plant points on the map grow with their capacity. Projects spanning two regions are counted in the first one DOE names, and DOE's region is taken as given. Indicative projects are early proposals, and many will not be built.

### Solar and wind resource

The resource figures in Outlook, Compare and the assistant average two long-term rasters over each region's land, after resampling them to a 0.025° grid with GDAL:

```bash
node scripts/build-resources.mjs path/to/PVOUT.asc path/to/PHL_wind-speed_100m.tif
```

- Solar: yearly photovoltaic power potential (PVOUT, kWh/kWp), from the Philippines GIS data (LTAy_YearlyMonthlyTotals) at [globalsolaratlas.info](https://globalsolaratlas.info/download/philippines). Data obtained from the "Global Solar Atlas 2.0, a free, web-based application is developed and operated by the company Solargis s.r.o. on behalf of the World Bank Group, utilizing Solargis data, with funding provided by the Energy Sector Management Assistance Program (ESMAP). For additional information: https://globalsolaratlas.info". CC BY 4.0, with the World Bank's added terms. The country data were last updated in 2019.
- Wind: mean wind speed at 100 m, from the [Global Wind Atlas](https://globalwindatlas.info/) country GIS files. Data obtained from the "Global Wind Atlas 3.0, a free, web-based application developed, owned and operated by the Technical University of Denmark (DTU). The Global Wind Atlas 3.0 is released in partnership with the World Bank Group, utilizing data provided by Vortex, using funding provided by the Energy Sector Management Assistance Program (ESMAP). For additional information: https://globalwindatlas.info". CC BY 4.0.

"Good" land is PV output of 1,400 kWh/kWp a year or more, and mean wind of 7 m/s or more at 100 m. Offshore wind, a large part of the DOE's indicative pipeline, is not counted, and ridge-top speeds raise the wind figures of mountainous regions.

### Natural hazards

```bash
node scripts/build-hazards.mjs river.tif coast.tif landslide.tif wind.tif faults.geojson
```

Each raster is resampled with GDAL to one Web Mercator grid of 1 km cells covering the islands, sorted into the classes in `src/data/hazard-defs.json`, and written to `public/hazards/` as a palette PNG that the map draws and the app reads to check any point. The script counts people (the Kontur grid, each 5 km² cell split over its seven 0.7 km² children) and infrastructure (points, and lines in pieces of 250 m) in each hazard zone per region, into `src/data/hazard-summary.json`. The classes, the class under each of the 1.2 million sample points and their distance to the faults are worked out by Whitebox tools through geolibre-wasm (`reclass`, `extract_raster_values_at_points`, and `near` in UTM zone 51N; `scripts/hazards-whitebox.mjs`), about 20 seconds in all. `--engine=js --out=<dir>` does the same in the script itself, and `node scripts/compare-hazards.mjs <dir> live` compares: every class and every flood, landslide and wind figure agree; the faults differ in a few dozen counts, since Whitebox measures to the fault line rather than to points along it every 200 m. Run it after `build-infra.mjs` and `build-population.mjs`.

- River and coastal floods: [Aqueduct Floods Hazard Maps v2](https://aqueduct.wridata.org/AqueductFloods20/index.html), `inunriver_historical_000000000WATCH_1980_rp00100.tif` and `inuncoast_historical_nosub_hist_rp0100_0.tif`. World Resources Institute, CC BY 4.0. Depths are averaged over each 1 km cell.
- Landslide susceptibility: [NASA Global Landslide Susceptibility Map](https://gpm.nasa.gov/landslides/projects.html) (Stanley and Kirschbaum 2017), `global-landslide-susceptibility-map-2-27-23.tif`. NASA, public domain.
- Typhoon wind: [STORM tropical cyclone wind speed return periods](https://doi.org/10.4121/12705164) (Bloemendaal et al. 2020), `STORM_FIXED_RETURN_PERIODS_WP_100_YR_RP.tif`, 10 km resolution, CC0.
- Active faults: [GEM Global Active Faults Database](https://github.com/GEMScienceTools/gem-global-active-faults) (Styron and Pagani 2020), `gem_active_faults_harmonized.geojson`. CC BY-SA 4.0: `public/hazards/faults.geojson`, the subset near the Philippines, is shared under the same licence.

### Population

The population grid comes from [Kontur Population: Philippines](https://data.humdata.org/dataset/kontur-population-philippines) (2023-11-01 release, CC BY 4.0), aggregated from H3 resolution 8 to resolution 7. Regional growth rates come from the 2022 and 2025 ADM1 population statistics in OCHA's [Philippines subnational population dataset](https://data.humdata.org/dataset/cod-ps-phl) (CC BY-IGO). Download the Kontur GeoPackage and the two ADM1 CSV files, then run:

```bash
node scripts/build-population.mjs path/to/kontur_population_PH_20231101.gpkg path/to/adm1_2022.csv path/to/adm1_2025.csv
```

## Credits

Prototype by Bernie Calderon Magtalas, May 2026.
