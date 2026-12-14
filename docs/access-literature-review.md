# Literature review: the access indicators' thresholds and assumptions

This review checks every threshold and modelling assumption behind the Sectors tab
(`scripts/build-sector-access.mjs`, `scripts/build-sector-extra.mjs`, the 2021 to 2025 series) against
published research. Sources were found through Consensus (peer-reviewed literature from Semantic Scholar,
OpenAlex and PubMed), searched December 2026, and read at the level of abstracts and, where open, excerpts.
Government standards (DOH, RA 9003, SDG metadata) are cited from [access-methods.md](access-methods.md).
Preprints are marked.

Each assumption gets one of four verdicts:

- **Supported**: the value, or the method, is a published standard or is directly used and justified in
  peer-reviewed work.
- **Partly supported**: the literature supports the idea and a range that includes the value, but not
  the exact number.
- **Not supported**: no source gives the value, or the literature points elsewhere.
- **Contradicted**: the literature suggests the value is wrong.

## Summary

| Indicator / assumption | Value used | Verdict | Recommendation |
|---|---|---|---|
| Hospital or clinic within 30 min, hospital within 60 min | 30 / 60 min | Supported | Keep |
| Health availability (E2SFCA) | 60 min, Gaussian decay, 0.5 per 10,000 | Supported (method and benchmark); catchment is a choice | **Done**: 70, 78 and 81 of 100; no region moves more than one place |
| School reach | 30 min on foot (was 15 min by road) | Supported | **Done**: walking at 5 km/h on every road; 98.0% of people |
| School availability (E2SFCA) | 30 min, national ratio | Method supported; benchmark is relative by design | Keep, labelled as relative |
| University or college reach | 60 min | Partly supported (commuting range) | Keep |
| Rural Access Index | 2 km, rural < 300/km² | Supported | Keep |
| Bus terminal reach | 30 min | Partly supported | Keep; cite the level-of-service bands |
| Seaport reach | 60 min | Not supported | Keep as labelled assumption; add sensitivity |
| Airport reach | 2 h, airports with scheduled flights | Supported | Done: 45 of 197 mapped aerodromes count (scripts/scheduled-airports.mjs) |
| Grid coverage | 5 km from predicted grid, 10 km from HV | Partly supported (literature uses 10 km from MV, 2.5 km in scenarios) | Keep, or align with gridfinder's 10 km |
| Household electrification, current | HREA 2020 | Supported | Keep |
| Household electrification, series | within 3.07 km of light, calibrated to HREA | Not supported as a rule; calibrated night-light thresholds are criticised | **Checked instead**: the published map (Chakraborty 2025) ends in early 2022, so it validates the rule (regions rank alike, Spearman 0.92) rather than replacing it |
| Piped water service area | 5 km from works, tower or reservoir | Contradicted | **Done**: replaced by water on premises (Greenwood 2024), province, 2020; IHME's piped-water rasters need a login and are non-commercial |
| Safely managed water | Greenwood 2024, province, 2020 | Supported | **Done**: 26.5% of people |
| Mobile coverage | speed tests in or around the cell, or tower ≤ 5 km | Partly supported (proxy for SDG 9.c.1; test data biased) | Keep, state the bias |
| Internet availability | ≥ 25 Mbps from speed tests | Partly supported (a regulatory benchmark, not a research finding) | Keep, label as benchmark |
| Waste collection reach | MRF or transfer station ≤ 30 min | Not supported (the law asks for one per barangay, no time) | Keep as labelled assumption |
| Disposal access | landfill ≤ 60 min | Partly supported (haul economics, no standard) | Keep as labelled assumption |
| Road speeds by class, free flow | 80 to 10–20 km/h | Supported as method; free flow overstates access | Keep; state the bias |
| Walking to the road | 5 km/h | Supported | Keep |
| Ferries | 20 km/h plus 1 h wait | Not supported | Keep as labelled assumption |
| Population | Kontur 2023; WorldPop for the series | Supported | Keep |
| Equal weights within and across sectors | equal | Partly supported (common default; needs robustness check) | **Done**: rank ranges under 5,000 random weightings; see access-methods.md |

**Overall**, of the 22 values in use, 8 are supported, 9 partly supported, 4 not supported and 1
contradicted, and the one gap (safely managed water) now has a published source. The ones to act on are
piped water (contradicted) and electrification in the series (not supported, and a published alternative
exists). Most of the rest are reasonable values without one published source; for
those the standard answer is a sensitivity analysis, not a different number.

## Health

**Travel-time standards.** The 30-minute primary-care and 1-hour hospital rule is the DOH's (AO 2020-0019,
Philippine Health Facility Development Plan 2020–2040), and Philippine studies apply it: an estimated 53% of
people lack a rural health unit within 30 minutes ([Reyes et al. 2025, *Acta Medica Philippina*](https://consensus.app/papers/details/w:8d243ea7-dddc-46ac-ad1d-dacd0dfc3bd3/?utm_source=claude_desktop)).
A 2026 systematic review and meta-analysis of 37 studies found better perinatal survival with shorter
journeys and concluded that a 30-minute or one-hour norm is preferable to the two-hour threshold common in
low- and middle-income countries ([Roder-DeWan et al. 2026, *J Global Health*](https://consensus.app/papers/details/w:8b806825-a60e-4bad-b759-f978862fc38c/?utm_source=claude_desktop)).
One hour is the benchmark of the global travel-time maps to hospitals and clinics ([Weiss et al. 2020, *Nature Medicine*](https://consensus.app/papers/details/w:fdb22848-e8f9-4234-86bc-06657e9c23fa/?utm_source=claude_desktop))
and of emergency "golden hour" studies ([Surapaneni et al. 2026, *BMJ Global Health*](https://consensus.app/papers/details/w:41e419c9-268c-481b-b19d-05311980c4d3/?utm_source=claude_desktop)).
Surgical access uses two hours (Lancet Commission); in the Philippines 85.1% live within two hours of a
hospital that performs caesarean section, laparotomy and open fracture care ([Lim et al. 2023, *BMJ Open*](https://consensus.app/papers/details/w:47236bb2-b646-413e-8f6f-4046176c9ad6/?utm_source=claude_desktop)).
**Verdict: supported.**

**Floating catchment.** The 2SFCA family dominates spatial health-access research, and distance decay
within the catchment is the accepted improvement ([Stacherl and Sauzet 2023, systematic review, *IJHG*](https://consensus.app/papers/details/w:d395cd73-8f49-4096-827e-e4976867db24/?utm_source=claude_desktop);
[McGrail 2012, *IJHG*](https://consensus.app/papers/details/w:bb3d01a1-7586-45a5-8787-3ddeb18eead9/?utm_source=claude_desktop)).
E2SFCA has been applied nationally to the Philippines ([Leyso and Umezaki 2024, *GeoJournal*](https://consensus.app/papers/details/w:d7743378-e7ce-45fc-b601-d28bfe487eca/?utm_source=claude_desktop))
and in Marinduque ([Salvacion 2022, *IJGI*](https://consensus.app/papers/details/w:8948a2a0-314b-430d-aced-995bdd76a31f/?utm_source=claude_desktop)).
The catchment size, though, is a choice the results are sensitive to: at local scales it is the most
critical parameter, and the authors call for sensitivity analysis ([Chen and Jia 2019, *IJGIS*](https://consensus.app/papers/details/w:cbcb22e2-abbb-4a82-b6ce-2930e7f73ff7/?utm_source=claude_desktop)).
Hierarchical systems use different catchments by facility level ([Tao et al. 2020, *Int J Equity Health*](https://consensus.app/papers/details/w:879366a0-1849-4ccd-9de6-ea99a301dc49/?utm_source=claude_desktop)).
**Verdict: method and benchmark supported; the 60-minute catchment is a defensible choice that should be
shown with a 30 and 90 minute sensitivity.**

## Education

**Basic education, 15 minutes.** A systematic review of 149 studies (492,000 children) found children walk
on average 1.0 km and 14 minutes to school ([Kent et al. 2026, *Transport Reviews*](https://consensus.app/papers/details/w:d165b691-e6b3-4593-ad59-f4d3581bf206/?utm_source=claude_desktop)),
so 15 minutes matches typical journeys. The thresholds tied to outcomes are longer and on foot: Kenya's
government uses 24 minutes ([Macharia et al. 2022, *Children's Geographies*](https://consensus.app/papers/details/w:9dcf4159-5a0a-4274-8dcf-992c736f6f21/?utm_source=claude_desktop));
in Ghana, journeys over 30 minutes go with poorer learning ([Afoakwah and Koomson 2021, *Rev Econ Household*](https://consensus.app/papers/details/w:6f26e866-1e23-491a-b85d-ec3920f3e7e0/?utm_source=claude_desktop));
in Tanzania, walks over 45 minutes raise non-participation by 28%, and each 10 minutes by 2.9% ([Jarso et al. 2026, *IJGI*](https://consensus.app/papers/details/w:42784914-452b-496b-b367-5bff141ba675/?utm_source=claude_desktop)).
In the Philippines, proximity constrains school choice four times more than tuition ([Bundoc et al. 2026, KDD](https://consensus.app/papers/details/w:08c17e33-465c-47c5-ba26-01ae77a1572f/?utm_source=claude_desktop)).
The dashboard measures 15 minutes on the road model at vehicle speeds, which reaches farther than a child
walks. **Verdict: partly supported. Measuring school reach on foot (5 km/h) with 30 minutes would match
the studies that tie distance to attendance and learning.**

**Higher education, 60 minutes.** Distance lowers university enrolment: students beyond commuting distance
are far less likely to attend ([Frenette 2006, *Education Economics*](https://consensus.app/papers/details/w:ba8ec764-75a7-460f-818e-4d6b8e2c9d86/?utm_source=claude_desktop));
each kilometre lowers the probability by 0.2–0.3 points in Germany ([Spiess and Wrohlich 2010, *Econ Educ Rev*](https://consensus.app/papers/details/w:51dc8fbc-6f33-4692-b4f6-3e2cb00ddbb9/?utm_source=claude_desktop));
in England students within 10 km have much higher odds than those beyond 40 km ([White and Lee 2019, *Res High Educ*](https://consensus.app/papers/details/w:6ff94a51-9e22-4153-b4cd-89c38c99dd1c/?utm_source=claude_desktop)).
None sets an hour, but an hour by road is a daily commute. **Verdict: partly supported.**

**School availability benchmark.** The national ratio of mapped schools to people is relative by design;
the literature offers no absolute standard per 10,000. **Verdict: method supported, benchmark is a
labelled choice.**

## Transport

**Rural Access Index.** 2 km from an all-season road, rural population only, is the SDG 9.1.1 definition
([Workman and McPherson 2021, *Transactions in GIS*](https://consensus.app/papers/details/w:b88b2993-cc79-47b1-bed7-47213720d2ff/?utm_source=claude_desktop);
[Mikou et al. 2019, World Bank](https://consensus.app/papers/details/w:3dc5d139-d83b-40cf-be01-7d2641725c3d/?utm_source=claude_desktop)).
2 km is about a 20–25 minute walk, and the Degree of Urbanisation defines rural
([Iablonovski et al. 2024, *Front. Remote Sensing*](https://consensus.app/papers/details/w:18188cce-b873-49e5-851c-2d303487ae7f/?utm_source=claude_desktop)).
A Philippine study found WorldPop the best population layer for computing it ([Villar and Principe 2026, *ISPRS Annals*](https://consensus.app/papers/details/w:62dec7c7-d265-4405-8ac7-1352e6faba9e/?utm_source=claude_desktop)).
**Verdict: supported.** One gap: OpenStreetMap does not say which roads are all-season; the dashboard
counts drivable classes.

**Bus terminals, 30 minutes.** Intercity bus passengers in Makassar rate a terminal under 4 km near, 4–12 km
a little far, 12–20 km far and over 20 km very far ([Abdullah et al. 2019, *IRSPSD*](https://consensus.app/papers/details/w:6906230f-0c1b-47cc-a201-72a23083d787/?utm_source=claude_desktop)).
Thirty minutes on the road model is roughly 15–25 km, at the far end of those bands. **Verdict: partly
supported.**

**Seaports, 60 minutes.** The Philippine RoRo literature shows households and trade near RoRo ports gained
([Francisco and Tanaka 2019, *J Dev Stud*](https://consensus.app/papers/details/w:07134c4e-e6c0-411c-bac1-a25f267d73ee/?utm_source=claude_desktop);
[Go 2025, *World Economy*](https://consensus.app/papers/details/w:8aa8833e-1f57-430f-a0c7-b13ae4fa7745/?utm_source=claude_desktop)),
and island studies stress that service frequency matters more than distance ([Karampela et al. 2014, *Island Studies J*](https://consensus.app/papers/details/w:13125311-c870-4b73-982d-d4f108531ba6/?utm_source=claude_desktop)).
No study gives a travel-time standard for reaching a port. **Verdict: not supported; keep as a labelled
assumption with a sensitivity.**

**Airports, 2 hours.** Airport catchments are drawn at one to two hours by car ([Paköz and Sakarya 2021, *TRR*](https://consensus.app/papers/details/w:4ffa131e-8431-497e-913c-d3164359e24c/?utm_source=claude_desktop);
[Díez Pisonero and Gavira Narváez 2025, *J Maps*](https://consensus.app/papers/details/w:abe7af5a-7d1c-4619-85f5-0ed4be10ae87/?utm_source=claude_desktop)),
with up to two hours acceptable for longer flights. Those studies count airports with scheduled passengers;
OpenStreetMap's aerodromes include airstrips, so the indicator now counts only the 45 airports with
scheduled passenger flights on Wikipedia's airline listings (December 2026; scripts/scheduled-airports.mjs).
**Verdict: supported.**

**Road speeds.** Assigning speeds by road class on OpenStreetMap is the standard approach of the global
travel-time maps ([Weiss et al. 2018, *Nature*](https://consensus.app/papers/details/w:f91f9850-a369-4fda-bedd-9d921b65a122/?utm_source=claude_desktop);
[Kosmidou-Bradley et al. 2026, *Scientific Data*](https://consensus.app/papers/details/w:111b53b2-42c3-48db-9bfc-321b8d9e3fe2/?utm_source=claude_desktop)).
Free-flow speeds overstate access where traffic is heavy: congestion cut accessibility by 42% in one
evening peak ([Acharya et al. 2024, *J Transport Geography*](https://consensus.app/papers/details/w:8031d6c7-c22b-4e10-b809-e39dfa230b7d/?utm_source=claude_desktop)).
**Verdict: supported as method; Metro Manila's figures are optimistic.**

**Walking, 5 km/h.** AccessMod's standard walking speed on roads is 5 km/h ([Engda et al. 2026, *Discover Public Health*](https://consensus.app/papers/details/w:9c36ac1c-acbd-435b-b406-e17ef63b65a6/?utm_source=claude_desktop));
slope-aware functions refine it ([Goodchild 2020, *Geographical Analysis*](https://consensus.app/papers/details/w:728d38e7-6f06-4377-86ab-de8632df445e/?utm_source=claude_desktop)).
**Verdict: supported**, flat-ground only.

**Ferries, 20 km/h plus an hour's wait.** No source was found. **Verdict: not supported.** Schedules
(frequency) would be the better input, as the island literature says.

**Philippine standards.** Searched December 2026 for a national travel-time or distance standard for reaching
a bus terminal, port or airport, as DOH has for health. None was found. What the rules set instead:

| Source | Rule | Bears on |
|---|---|---|
| LTFRB MC 029-17 (route plans under DOTr DO 2017-011), definition of stops | Stops at least 400 m apart in residential areas, 200 m at major activity centres | Stop spacing on provincial and regional routes, not access |
| DOTr DO 2017-011 Sec. 2.5; LTFRB MC 031-17 | Longest route 15–35 km for jeepneys, 35–60 km for UV Express, no limit for buses | Route length |
| LTFRB MC 030-17 Sec. IV (off-street terminals) | Terminals more than 100 m from schools and hospitals, and "within its service radius" (no value) | Terminal siting |
| HLURB CLUP Guidebook Vol. 3 (2014), Sec. 13.8 | Transit-oriented overlay zone 1 km around the multi-modal terminal, or as the LGU declares | Zoning, loosely access |
| HLURB CLUP Guidebook Vol. 1 (2014) | Longest walk to a collector road (a likely public transport route) ideally 250 m | Walking access to a route. **Unverified**: from a search excerpt; the PDF could not be opened |

The 250 m walk would suit the framework's unmeasured "public transport availability" indicator, which
needs route data the dashboard does not have. Not checked: the LPTRP Manual, the PDP 2023–2028 results
matrix (Chapter 12; its server refused the connection) and the National Transport Policy, the likeliest
places for an access target. The LTFRB and DOTr texts were read on a third-party copy
([legaldex](https://legaldex.com/laws/omnibus-guidelines-on-the-planning-and-identification-of-public-road)),
not the Official Gazette. **The verdicts above stand**: the terminal, port and airport thresholds have no
Philippine standard and remain labelled assumptions.

Sources: [DO 2017-011](https://legaldex.com/laws/omnibus-guidelines-on-the-planning-and-identification-of-public-road);
[MC 029-17](https://legaldex.com/laws/implementing-guidelines-for-intra-regional-inter-regional-and-inter-provincial-public-transport-route);
[MC 031-17](https://legaldex.com/laws/implementing-rules-on-maximum-distance-policy-under-department-order-no);
[MC 030-17](https://legaldex.com/laws/guidelines-for-off-street-terminal-operations-under-department-order-no-2017-011);
[CLUP Guidebook Vol. 1](https://lcp.org.ph/UserFiles/League_of_Cities/file/HLURB_CLUP_Guidebook_Vol_1_11042015.pdf);
[CLUP Guidebook Vol. 3](https://lcp.org.ph/UserFiles/League_of_Cities/file/HLURB_CLUP_Guidebook_Vol_3_11042015.pdf).

## Energy

**Grid coverage.** gridfinder reports that 97% of people live within 10 km of a medium-voltage line, with
75% accuracy on validation ([Arderne et al. 2020, *Scientific Data*](https://consensus.app/papers/details/w:33e07e76-4be1-4640-b43b-83eeb110fc42/?utm_source=claude_desktop));
OnSSET studies use 10 km from high- and medium-voltage lines ([Temesgen et al. 2024, *Energy Strategy Reviews*](https://consensus.app/papers/details/w:38444576-7d68-4d4f-a741-9113bfba14d7/?utm_source=claude_desktop))
and 2.5 or 25 km scenarios ([Temesgen and Bekele 2025, *Discover Energy*](https://consensus.app/papers/details/w:6b4b8e77-b293-4500-9c72-fd13ed87c6cd/?utm_source=claude_desktop)).
5 km sits inside that range. **Verdict: partly supported.**

**Household electrification, current figures (HREA 2020).** Night-light electrification estimates agree
with national surveys ([Falchetta et al. 2019, *Scientific Data*](https://consensus.app/papers/details/w:68cd57e6-0b48-411a-a352-7a5d28e3ec34/?utm_source=claude_desktop)),
and HREA is published (Stewart and Sánchez-Andrade Nuño 2024, *Joule*). Night lights miss small systems:
only 9% to 37% of known mini-grids show as electrified ([Lyons-Galante et al. 2026, *ERIS*](https://consensus.app/papers/details/w:0835e178-1463-46d0-84d8-cffe06a8f976/?utm_source=claude_desktop)).
**Verdict: supported, with a known rural undercount.**

**Household electrification, series (3.07 km from light).** Calibrating a night-light threshold to a
known total is common, but the literature criticises it: thresholds are arbitrary and a calibrated one
missed grid-connected rural corridors ([Workineh et al. 2026, *Scientific Reports*](https://consensus.app/papers/details/w:e9ecaba6-ff73-4d24-84fc-82f7a9b626a4/?utm_source=claude_desktop)).
No study uses distance from light. A published alternative exists: global 1 km electrification maps for
2012 to 2022 from the same Black Marble data, checked against national surveys ([Chakraborty et al. 2025, *Earth's Future*](https://consensus.app/papers/details/w:1d093807-55ef-4ab1-b8af-bf021fd79ab6/?utm_source=claude_desktop)).
**Verdict: not supported. Replace with that dataset for 2021 and 2022 and extend its method, or hold the
calibration and label it.**

## Water

**Piped water service area, 5 km.** The literature measures access to piped water in hundreds of metres
from the main: in Beira the odds of a household connection fall by 13% for every 100 m from a water main
([Victor et al. 2022, *PLOS Water*](https://consensus.app/papers/details/w:502976ba-1be1-483a-90ef-3c1934edb20d/?utm_source=claude_desktop)).
Five kilometres from a treatment works or reservoir says little about connection. **Verdict:
contradicted.** Published gridded estimates of piped water access for low- and middle-income countries
exist ([Deshpande et al. 2020, *Lancet Global Health*](https://consensus.app/papers/details/w:bfc6d868-0fab-42fa-b4e9-42a7eff5a47d/?utm_source=claude_desktop)),
and of safely managed drinking water at subnational level for 135 countries ([Greenwood et al. 2024, *Science*](https://consensus.app/papers/details/w:de254c72-3557-43fb-9bc7-0c4e6011f8c9/?utm_source=claude_desktop)),
which would fill the indicator now marked "not measured".

## ICT

**Mobile coverage and internet from speed tests.** Ookla tests are a valid view of what users get, but
are biased toward richer areas ([Lee et al. 2023, preprint](https://consensus.app/papers/details/w:945d8a9a-4107-4cf2-a9f9-573ddf86e73f/?utm_source=claude_desktop))
and partly reflect subscription tiers rather than the network ([Paul et al. 2022, IMC](https://consensus.app/papers/details/w:5d6d9ea3-3591-49be-bc80-6072b2d06fbb/?utm_source=claude_desktop)).
ITU's meaningful-connectivity framework asks for 4G, not a speed ([ITU 2022](https://consensus.app/papers/details/w:ce3e6a73-a632-4bb3-8c74-5bad108f5dc2/?utm_source=claude_desktop)).
25 Mbps is the former US FCC broadband definition, a regulatory benchmark, not a research result.
**Verdict: partly supported.**

## Solid waste

**Collection, 30 minutes.** RA 9003 asks for a materials recovery facility in every barangay or cluster;
only 30.9% of barangays had one by 2018 ([Andaya 2025, scoping review](https://consensus.app/papers/details/w:af95d6dd-242b-4285-b0b8-80d491cd7e17/?utm_source=claude_desktop)),
and trucks still miss remote barangays ([Yazawa et al. 2025, *Discover Sustainability*](https://consensus.app/papers/details/w:c3f327be-5b2f-4c94-b243-15a85c41f19e/?utm_source=claude_desktop)).
No source gives a travel time. **Verdict: not supported.** A barangay-scale facility implies a shorter
distance than 30 minutes by road.

**Disposal, 60 minutes.** The haul distance at which a transfer station pays depends on local costs
([Komilis 2008, *Waste Management*](https://consensus.app/papers/details/w:013360c7-e0ac-41d8-a453-5636b2122b1d/?utm_source=claude_desktop);
[Höke and Yalçınkaya 2020, *WM&R*](https://consensus.app/papers/details/w:baf43604-f665-4550-810b-8da36ef712c6/?utm_source=claude_desktop)).
**Verdict: partly supported.**

## Combining the indicators

Equal weighting is the most common default for composite indices (OECD and JRC [*Handbook on Constructing
Composite Indicators*, 2008](https://consensus.app/papers/details/w:39403c02-7053-4731-b00d-113caace0b39/?utm_source=claude_desktop);
[Greco et al. 2018, *Social Indicators Research*](https://consensus.app/papers/details/w:78207f69-ebbf-4a73-a0c9-fd22baf839e1/?utm_source=claude_desktop)).
Equal weights do not give indicators equal importance, though: correlated indicators carry more
([Becker et al. 2017, *Ecological Indicators*](https://consensus.app/papers/details/w:7995a7e5-2b62-4d7e-9efb-f10baeba68b7/?utm_source=claude_desktop)),
and the handbook asks for an uncertainty and sensitivity analysis of the weights. **Verdict: partly
supported; publish a sensitivity of the ranking to the weights.**

## Limits of this review

- One search engine (Consensus), abstracts and open excerpts; no full-text reading of paywalled papers.
- Several sources are outside the Philippines (sub-Saharan Africa, Europe, the United States); where a
  Philippine study exists it is cited first.
- Preprints are marked; 2026 papers are recent and lightly cited.
