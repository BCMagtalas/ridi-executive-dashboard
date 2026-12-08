import Anthropic from "@anthropic-ai/sdk";
import {
  INDEXES,
  PANEL,
  REGIONS,
  YEARS,
  mean,
  regionByCode,
  seriesFor,
  type IndexKey,
} from "./data";
import {
  ACCESS_TARGETS,
  accessTarget,
  computeAccess,
  defaultThreshold,
  equity,
  gaps,
  ruralAccess,
  suggestSites,
  summarise,
  type Measure,
} from "./access";
import {
  INFRA_LAYERS,
  NATIONAL_POP,
  infraArea,
  infraRegion,
  infraTotal,
  perCapita,
  regionGrowth,
  regionPop,
} from "./infra";
import { facilitiesNeeded, popAt, trend } from "./outlook";
import { lengthKm, projectKind, type Impact, type Project } from "./projects";
import {
  HAZARDS,
  HAZARDHUNTER_URL,
  HAZARD_LAYERS,
  describeHazards,
  exposedShare,
  hazardsAt,
  isExposed,
  regionHazards,
} from "./hazards";
import {
  fmtDetour,
  loadBridges,
  rankBridges,
  summariseBridges,
  type BridgeTarget,
} from "./bridges";
import {
  FUEL_LABEL,
  POWER,
  RESOURCE,
  installed,
  mwPer100k,
  regionPower,
  renewableShare,
} from "./power";
import {
  SECTOR_ACCESS,
  SECTOR_INDICATORS,
  SECTOR_SENSITIVITY,
  sectorAccessProvinces,
  sectorAccessRegion,
} from "./sectorAccess";
import {
  ROAD_ROUGHNESS,
  poorShare,
  roughnessOffices,
  roughnessRegion,
} from "./roadRoughness";

/*
 * The planning assistant: Claude, called straight from the browser with the
 * user's own API key, answering from tools that read the same figures the
 * dashboard computes. Nothing passes through a server of ours.
 */

const KEY = "ridi-anthropic-key";
export const loadKey = () => {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};
export const saveKey = (k: string) => {
  try {
    if (k) localStorage.setItem(KEY, k);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the key lasts for this visit only */
  }
};

export const MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
] as const;
export type ModelId = (typeof MODELS)[number]["id"];

/** What the tools can read and do in the dashboard */
export interface AssistantContext {
  year: number;
  set: string;
  selected: string;
  setCodes: string[];
  pipeline: Project[];
  impacts: Map<string, Impact | null>;
  selectRegion: (code: string) => void;
  flyTo: (lon: number, lat: number, zoom: number) => void;
}

const SYSTEM = `You are the planning assistant inside the RIDI dashboard, a tool for infrastructure planning across the 18 regions of the Philippines. You help planners read the figures, find gaps, weigh options and draft short project briefs.

Answer from the tools, not from memory: call them for every figure you state, and say which figure came from which measure when it matters. Region codes are R01, R02, R03, R04A (CALABARZON), R05 to R13, NCR, CAR, MIM (MIMAROPA), NIR (Negros Island Region) and BARMM.

What the data is, and its limits, which you state when they bear on an answer:
- Generating capacity (the power tool) comes from the Department of Energy's official lists of plants and projects; plant points on the map are from OpenStreetMap, and 133 of 265 carry DOE capacity by name match.
- Infrastructure is what OpenStreetMap volunteers have mapped (extract of 5 December 2026), not an official inventory; coverage varies by region, so a low count can mean unmapped as well as absent. Facility counts are not capacities (no beds or classrooms); for power, use the DOE capacity from the power tool.
- Population is the Kontur 2023 grid (H3 cells of about 5 km²); growth is each region's 2022–2025 rate.
- Hazards (the hazards tool) come from open global models on a 1 km grid: Aqueduct river and coastal floods (100-year), NASA landslide susceptibility, STORM typhoon wind (100-year, 10-minute sustained) and GEM active faults. They show likely exposure, not what will happen at a site; for a site decision, point to HazardHunterPH, the government's tool with the PHIVOLCS, MGB and PAGASA maps.
- Bridge criticality (the bridges tool) uses the same travel-time model: the people whose fastest route to a hospital or town centre crosses each bridge, and the detour if it closes. A road or ferry missing from OpenStreetMap makes a bridge look more critical than it is.
- Distances are straight-line, which understates travel across water and mountains; the access tool can also give travel time by road and ferry (measure min), modelled at set speeds by road class with no traffic or road condition.
- Access by sector (the sector_access tool) is measured from the map and open data with stated standards and methods (DOH travel-time standard, E2SFCA catchments, the Rural Access Index, HREA night lights for electrification, Ookla speed tests for internet, gridfinder's predicted grid); unlike the index panel it is not illustrative, but water is modelled by province (Greenwood et al. 2024, for 2020), schools are reached on foot, and the night-light and speed-test data date from 2020 and late 2024. When asked about access in a sector, use it and name the indicator.
- The RIDI, EIDI and SIDI index scores in this prototype are an illustrative panel, not official statistics; treat trends in them as illustrative.
- Projections carry a stated assumption (growth rate held, ratio held, straight-line trend); say which.

Write for a busy planner: lead with the answer, then the few numbers that support it. Use short paragraphs and, where it helps, a short bulleted list with "- ". No headings, no tables, no emoji. When you suggest an action, say what would confirm it on the ground. Use select_region or zoom_to when showing a place would help the user follow.`;

const str = { type: "string" as const };
const regionProp = {
  type: "string" as const,
  description: "Region code, e.g. R07, NCR, BARMM",
};
const targetProp = {
  type: "string" as const,
  enum: ACCESS_TARGETS.map((t) => t.id),
  description: "Kind of facility",
};

/** Tool definitions: read-only lookups over the dashboard's figures, plus two map actions */
const TOOL_DEFS: Anthropic.Beta.BetaTool[] = [
  {
    name: "region_profile",
    description:
      "Profile of one region: population, growth, land area, index scores and rank for the current year, and for every infrastructure layer the mapped count (or km), the rate per 100,000 people, and the rank among all 18 regions. Use first when asked about a region.",
    input_schema: {
      type: "object",
      properties: { region: regionProp },
      required: ["region"],
    },
  },
  {
    name: "rank_regions",
    description:
      "All 18 regions ranked on one measure, highest first. Measures: an index (RIDI, EIDI, SIDI) for the current year; a layer id for its rate per 100,000 people (layer ids: " +
      INFRA_LAYERS.map((l) => l.id).join(", ") +
      ").",
    input_schema: {
      type: "object",
      properties: {
        measure: { ...str, description: "RIDI, EIDI, SIDI, or a layer id" },
      },
      required: ["measure"],
    },
  },
  {
    name: "access",
    description:
      "Access to a kind of facility, by straight-line distance (km) or by travel time over the mapped roads and ferries (minutes; hospitals, clinics, schools, universities, ports, airports, town halls and fire stations): for each region the share and number of people beyond the threshold and the average, the national share, people with no mapped route (travel time only), and for one region the Gini and the largest underserved clusters (with coordinates). The road facility is distance to an all-season road, and adds the Rural Access Index (SDG 9.1.1). Threshold defaults to the planning default for the facility and measure.",
    input_schema: {
      type: "object",
      properties: {
        facility: targetProp,
        measure: {
          type: "string",
          enum: ["km", "min"],
          description:
            "km for straight-line distance (default), min for travel time by road and ferry",
        },
        threshold: {
          type: "number",
          description: "Threshold in km or minutes, by measure",
        },
        threshold_km: {
          type: "number",
          description: "Older name for threshold in km",
        },
        region: regionProp,
      },
      required: ["facility"],
    },
  },
  {
    name: "suggest_sites",
    description:
      "Suggests where k new facilities in a region would bring the most people inside the threshold (greedy maximal coverage over the population grid). Returns each site with coordinates and the people it adds. Candidate points only: land, road access and ownership are not checked.",
    input_schema: {
      type: "object",
      properties: {
        facility: targetProp,
        region: regionProp,
        k: { type: "integer", minimum: 1, maximum: 10 },
        threshold_km: { type: "number" },
      },
      required: ["facility", "region"],
    },
  },
  {
    name: "outlook",
    description:
      "A region's outlook: population in 2030 and 2035 at its recent growth rate, extra hospitals, clinics, schools and universities needed to hold today's ratio or reach the national one, and a straight-line trend of an index to 2030 with a 90% band.",
    input_schema: {
      type: "object",
      properties: {
        region: regionProp,
        index: { type: "string", enum: [...INDEXES] },
      },
      required: ["region"],
    },
  },
  {
    name: "power",
    description:
      "A region's generating capacity from the Department of Energy's lists: installed MW by fuel (grid-connected and off-grid), dependable MW, MW per 100,000 people against the national figure, renewable share, the private sector's committed and indicative projects by fuel and target year, and the solar and wind resource over its land. Installed capacity, not output; indicative projects are early proposals.",
    input_schema: {
      type: "object",
      properties: { region: regionProp },
      required: ["region"],
    },
  },
  {
    name: "hazards",
    description:
      "Natural hazard exposure. With a region: for river flood, coastal flood, landslide, typhoon wind and active faults, the share and number of people exposed and the share of each kind of infrastructure, against the national shares, plus the average 100-year typhoon wind where people live. With lon and lat instead: the hazards at that point (flood depth class, landslide class, wind class, distance to the nearest active fault).",
    input_schema: {
      type: "object",
      properties: {
        region: regionProp,
        lon: { type: "number" },
        lat: { type: "number" },
      },
    },
  },
  {
    name: "bridges",
    description:
      "Bridge criticality, for a region or the whole country (region omitted): road bridges on tertiary roads and above, how many carry someone's fastest route to the nearest hospital (or town centre with trips town_centres), how many have no other road or ferry route within 4 hours or a detour of an hour or more if closed, person-hours at stake, and the most critical bridges with the people crossing, the detour and coordinates. People are those whose modelled fastest route crosses the bridge; the detour is the most a trip can lose.",
    input_schema: {
      type: "object",
      properties: {
        region: regionProp,
        trips: { type: "string", enum: ["hospitals", "town_centres"] },
        limit: {
          type: "number",
          description: "How many bridges to list, up to 25 (default 10)",
        },
      },
    },
  },
  {
    name: "sector_access",
    description:
      "Access by infrastructure sector, measured from the map and open data: for each RIDI sector (ENR energy, WTR water, ICT, TRN transport, EDU education, HLT health, SWM solid waste) two or more indicators scored 0 to 1 (transport by subsector: road, sea and air; education: basic and higher) and the sector's access score (the mean of its indicators), for the country, a region, or a region's provinces. Reach indicators are the share of people meeting a standard (e.g. the DOH standard of a hospital or clinic within 30 minutes and a hospital within 1 hour by road; the Rural Access Index, SDG 9.1.1); availability indicators are facilities per 10,000 people within a travel-time catchment, shared among everyone who can reach them (E2SFCA), against a benchmark. Household electrification is the night-light estimate of HREA (2020); internet is speed tests averaging 25 Mbps or more (Ookla, 2024 Q4); grid coverage includes gridfinder's predicted distribution lines. Water is modelled by province for 2020 (Greenwood et al. 2024, Science): drinking water on premises and safely managed drinking water (SDG 6.1.1). School reach is a school within 30 minutes on foot. Returns each indicator's definition, the region's rank of 18 per sector, the range of its overall rank under random sector weights, and national figures to compare.",
    input_schema: {
      type: "object",
      properties: {
        region: {
          ...regionProp,
          description: "Region code; omit for the country and all regions",
        },
        provinces: {
          type: "boolean",
          description: "With a region, also list its provinces",
        },
      },
    },
  },
  {
    name: "pipeline",
    description:
      "The user's project pipeline: each project's name, type, status, opening year, cost (PHP million), region, length for lines, and people newly served. Use for briefs and for questions about planned projects.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "select_region",
    description:
      "Selects a region in the dashboard so the map frames it and the panels show it.",
    input_schema: {
      type: "object",
      properties: { region: regionProp },
      required: ["region"],
    },
  },
  {
    name: "zoom_to",
    description:
      "Moves the map to a point, for example a gap or a suggested site.",
    input_schema: {
      type: "object",
      properties: {
        lon: { type: "number" },
        lat: { type: "number" },
        zoom: { type: "number", minimum: 5, maximum: 15 },
      },
      required: ["lon", "lat"],
    },
  },
];

/** Inputs stream as they are written; runTool validates each one before use */
export const TOOLS: Anthropic.Beta.BetaTool[] = TOOL_DEFS.map((t) => ({
  ...t,
  eager_input_streaming: true,
}));

class InputError extends Error {}
const r2 = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const asRegion = (v: unknown) => {
  const code = String(v ?? "").toUpperCase();
  if (!regionByCode[code])
    throw new InputError(
      `Unknown region "${v}". Use one of ${REGIONS.map((r) => r.code).join(", ")}.`,
    );
  return code;
};
const asTarget = (v: unknown) => {
  if (!ACCESS_TARGETS.some((t) => t.id === v))
    throw new InputError(
      `Unknown facility "${v}". Use one of ${ACCESS_TARGETS.map((t) => t.id).join(", ")}.`,
    );
  return String(v);
};
const asKm = (v: unknown, fallback: number) => {
  if (v === undefined || v === null) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 720)
    throw new InputError(
      "The threshold must be a number above 0: up to 500 km, or 720 minutes of travel.",
    );
  return n;
};
const rankAmong = (code: string, value: (c: string) => number) =>
  1 + REGIONS.filter((r) => value(r.code) > value(code)).length;

/** Runs one tool call; errors in the input come back as text for the model to correct */
export async function runTool(
  name: string,
  input: Record<string, unknown>,
  ctx: AssistantContext,
): Promise<{ content: string; isError?: boolean; note: string }> {
  try {
    switch (name) {
      case "region_profile": {
        const code = asRegion(input.region);
        const row = PANEL.find((r) => r.code === code && r.year === ctx.year)!;
        const yr = PANEL.filter((r) => r.year === ctx.year);
        return {
          note: `Read the ${code} profile`,
          content: JSON.stringify({
            region: `${code} · ${regionByCode[code].name}`,
            population_2023: Math.round(regionPop(code)),
            growth_per_year: r2(regionGrowth(code), 4),
            land_km2: Math.round(infraArea(code)),
            index_year: ctx.year,
            index: Object.fromEntries(
              INDEXES.map((k) => [
                k,
                {
                  score: r2(row[k], 3),
                  rank_of_18: 1 + yr.filter((r) => r[k] > row[k]).length,
                  national_mean: r2(mean(yr.map((r) => r[k])), 3),
                },
              ]),
            ),
            infrastructure: INFRA_LAYERS.map((l) => ({
              layer: l.id,
              name: l.name,
              mapped: r2(infraRegion(code)?.[l.id] ?? 0, 1),
              unit: l.geom === "line" ? "km" : "count",
              per_100k_people: r2(perCapita(code, l.id)),
              national_per_100k: r2((infraTotal(l.id) / NATIONAL_POP) * 1e5),
              rank_of_18:
                perCapita(code, l.id) > 0
                  ? rankAmong(code, (c) => perCapita(c, l.id))
                  : null,
            })),
          }),
        };
      }
      case "rank_regions": {
        const m = String(input.measure ?? "");
        const yr = PANEL.filter((r) => r.year === ctx.year);
        let value: (c: string) => number;
        if ((INDEXES as readonly string[]).includes(m.toUpperCase()))
          value = (c) =>
            yr.find((r) => r.code === c)?.[m.toUpperCase() as IndexKey] ?? 0;
        else if (INFRA_LAYERS.some((l) => l.id === m))
          value = (c) => perCapita(c, m);
        else throw new InputError(`Unknown measure "${m}".`);
        const rows = REGIONS.map((r) => ({
          region: r.code,
          value: r2(value(r.code), 3),
        })).sort((a, b) => b.value - a.value);
        return {
          note: `Ranked regions on ${m}`,
          content: JSON.stringify({
            measure: m,
            unit: INFRA_LAYERS.some((l) => l.id === m)
              ? "per 100,000 people"
              : `score, ${ctx.year}`,
            rows,
          }),
        };
      }
      case "access": {
        const t = asTarget(input.facility);
        const m: Measure =
          input.measure === "min" && accessTarget(t).min ? "min" : "km";
        const u = m === "min" ? "min" : "km";
        const T = asKm(
          input.threshold ?? input.threshold_km,
          defaultThreshold(accessTarget(t), m),
        );
        const a = await computeAccess(t, m);
        const s = summarise(a, T);
        const out: Record<string, unknown> = {
          facility: accessTarget(t).label,
          measure:
            m === "min"
              ? "travel time by road and ferry, minutes"
              : "straight-line distance, km",
          threshold: T,
          national: {
            share_beyond: r2(s.national.share, 4),
            people_beyond: Math.round(s.national.beyond),
            [`mean_${u}`]: r2(s.national.mean, 1),
            ...(m === "min"
              ? { people_no_route: Math.round(s.national.noRoute) }
              : {}),
          },
          regions: s.regions
            .sort((x, y) => y.share - x.share)
            .map((r) => ({
              region: r.code,
              share_beyond: r2(r.share, 4),
              people_beyond: Math.round(r.beyond),
              [`mean_${u}`]: r2(r.mean, 1),
              ...(m === "min"
                ? { people_no_route: Math.round(r.noRoute) }
                : {}),
            })),
        };
        if (accessTarget(t).road)
          out.rural_access_index = {
            national: r2(ruralAccess(a, null).index, 4),
            ...(input.region
              ? {
                  [asRegion(input.region)]: r2(
                    ruralAccess(a, asRegion(input.region)).index,
                    4,
                  ),
                }
              : {}),
          };
        if (input.region) {
          const code = asRegion(input.region);
          const e = equity(a, code);
          out.region_detail = {
            region: code,
            gini: r2(e.gini, 3),
            [`nearest_fifth_mean_${u}`]: r2(e.nearFifth, 1),
            [`farthest_fifth_mean_${u}`]: r2(e.farFifth, 1),
            largest_gaps: gaps(a, T, code, 5).map((g) => ({
              people: Math.round(g.people),
              [`mean_${u}`]: r2(g.mean, 1),
              lon: r2(g.lon, 3),
              lat: r2(g.lat, 3),
            })),
          };
        }
        return {
          note: `Measured access to ${accessTarget(t).short} within ${T} ${u}`,
          content: JSON.stringify(out),
        };
      }
      case "suggest_sites": {
        const t = asTarget(input.facility);
        const code = asRegion(input.region);
        const T = asKm(input.threshold_km, accessTarget(t).km);
        const k = Math.max(
          1,
          Math.min(10, Math.round(Number(input.k ?? 3)) || 3),
        );
        if (accessTarget(t).line)
          throw new InputError(
            "Site suggestions are for point facilities; transmission lines are measured as a network. Use the access tool for them.",
          );
        const res = suggestSites(await computeAccess(t), T, code, k);
        const added = res.sites.reduce((s, x) => s + x.people, 0);
        return {
          note: `Found ${res.sites.length} candidate ${accessTarget(t).label.toLowerCase()} sites in ${code}`,
          content: JSON.stringify({
            facility: accessTarget(t).label,
            region: code,
            threshold_km: T,
            people_beyond_now: Math.round(res.beyond),
            people_added_by_all_sites: Math.round(added),
            sites: await Promise.all(
              res.sites.map(async (g, i) => ({
                n: i + 1,
                lon: r2(g.lon, 4),
                lat: r2(g.lat, 4),
                people_added: Math.round(g.people),
                hazards: describeHazards(await hazardsAt(g.lon, g.lat))
                  .filter((h) => h.exposed)
                  .map((h) => h.text),
              })),
            ),
          }),
        };
      }
      case "outlook": {
        const code = asRegion(input.region);
        const idx = (INDEXES as readonly string[]).includes(String(input.index))
          ? (input.index as IndexKey)
          : "RIDI";
        const tr = trend(
          [...YEARS],
          seriesFor(code).map((r) => r[idx]),
          2030,
        ).path.at(-1)!;
        return {
          note: `Projected ${code} to 2035`,
          content: JSON.stringify({
            region: code,
            assumption:
              "population grows at its 2022–2025 rate; facility needs are counts, not capacities",
            population: {
              2023: Math.round(regionPop(code)),
              2030: Math.round(popAt(code, 2030)),
              2035: Math.round(popAt(code, 2035)),
            },
            facilities_needed: [
              "hospitals",
              "health_centres",
              "schools",
              "universities",
            ].map((id) => ({
              layer: id,
              mapped_now: infraRegion(code)?.[id] ?? 0,
              extra_by_2030_hold_ratio: facilitiesNeeded(code, id, 2030, "hold")
                .need,
              extra_by_2035_hold_ratio: facilitiesNeeded(code, id, 2035, "hold")
                .need,
              extra_by_2035_national_ratio: facilitiesNeeded(
                code,
                id,
                2035,
                "national",
              ).need,
            })),
            index_trend_2030: {
              index: idx,
              fit: r2(tr.fit, 3),
              band_90: [r2(tr.lo, 3), r2(tr.hi, 3)],
              note: "straight-line trend through 2020–2025, illustrative panel",
            },
          }),
        };
      }
      case "power": {
        const code = asRegion(input.region);
        const rp = regionPower(code);
        const named = (m: Record<string, number>) =>
          Object.fromEntries(
            Object.entries(m).map(([k, v]) => [FUEL_LABEL[k] ?? k, r2(v, 1)]),
          );
        return {
          note: `Read ${code}'s power supply`,
          content: JSON.stringify({
            region: code,
            source: `DOE lists of existing plants (${POWER.existingAsOf}; off-grid ${POWER.offgridAsOf}) and private sector-initiated projects (${POWER.projectsAsOf})`,
            installed_mw_by_fuel: named(installed(code)),
            offgrid_mw_by_fuel: named(rp.offgrid),
            dependable_mw: rp.dep,
            mw_per_100k_people: r2(mwPer100k(code), 1),
            national_mw_per_100k_people: r2(mwPer100k(null), 1),
            renewable_share_of_generation_capacity: r2(
              renewableShare(installed(code)),
              3,
            ),
            committed: {
              projects: rp.committed.n,
              mw_by_fuel: named(rp.committed.fuel),
              mw_by_target_year: rp.committed.year,
            },
            indicative: {
              projects: rp.indicative.n,
              mw_by_fuel: named(rp.indicative.fuel),
              mw_by_target_year: rp.indicative.year,
            },
            resource_on_land: {
              solar_pv_kwh_per_kwp_year: {
                mean: RESOURCE.solar.regions[code]?.mean,
                best_tenth: RESOURCE.solar.regions[code]?.p90,
                share_of_land_at_1400_plus: RESOURCE.solar.regions[code]?.good,
                national_mean: RESOURCE.solar.national.mean,
              },
              wind_m_per_s_at_100m: {
                mean: RESOURCE.wind.regions[code]?.mean,
                best_tenth: RESOURCE.wind.regions[code]?.p90,
                share_of_land_at_7_plus: RESOURCE.wind.regions[code]?.good,
                national_mean: RESOURCE.wind.national.mean,
              },
              note: "Global Solar Atlas and Global Wind Atlas long-term averages; offshore wind not included; ridge-top wind speeds raise mountainous regions",
            },
          }),
        };
      }
      case "hazards": {
        if (input.lon !== undefined || input.lat !== undefined) {
          const lon = Number(input.lon);
          const lat = Number(input.lat);
          if (!(lon > 114 && lon < 128 && lat > 4 && lat < 22))
            throw new InputError(
              "Coordinates must be inside the Philippines (lon 114–128, lat 4–22).",
            );
          const h = await hazardsAt(lon, lat);
          return {
            note: `Checked hazards at ${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E`,
            content: JSON.stringify({
              point: { lon, lat },
              hazards: describeHazards(h),
              exposed_to: HAZARDS.filter((d) => isExposed(h, d.id)).map(
                (d) => d.label,
              ),
              official_check: `HazardHunterPH (${HAZARDHUNTER_URL}): enter the coordinates in its Long-Lat tool`,
            }),
          };
        }
        const code = asRegion(input.region);
        return {
          note: `Read ${code}'s hazard exposure`,
          content: JSON.stringify({
            region: code,
            hazards: HAZARDS.map((d) => ({
              hazard: d.label,
              exposed_means: d.exposed,
              people_exposed: regionHazards(code)[d.id].pop,
              share_of_people: r2(exposedShare(code, d.id), 3),
              national_share_of_people: r2(exposedShare("PH", d.id), 3),
              infrastructure_share_exposed: Object.fromEntries(
                HAZARD_LAYERS.map((l) => [
                  l.id,
                  r2(exposedShare(code, d.id, l.id), 3),
                ]),
              ),
            })),
            typhoon_wind_100yr_kmh_where_people_live: {
              region: Math.round(regionHazards(code).windMean * 3.6),
              national: Math.round(regionHazards("PH").windMean * 3.6),
            },
          }),
        };
      }
      case "bridges": {
        const code =
          input.region === undefined ||
          input.region === null ||
          input.region === ""
            ? null
            : asRegion(input.region);
        const t: BridgeTarget =
          input.trips === "town_centres" ? "town_centres" : "hospitals";
        const limit = Math.max(
          1,
          Math.min(25, Math.round(Number(input.limit ?? 10)) || 10),
        );
        const data = await loadBridges();
        const s = summariseBridges(data, t, code);
        return {
          note: `Ranked ${code ?? "national"} bridges by criticality`,
          content: JSON.stringify({
            area: code ?? "Philippines",
            trips_to: t,
            bridges_mapped: s.bridges,
            bridges_on_a_fastest_route: s.used,
            no_way_round_within_4h: s.cuts,
            detour_1h_or_more: s.long,
            person_hours_at_stake: Math.round(s.personHours),
            most_critical: rankBridges(data, t, code, limit).map(({ b }) => ({
              name: b.name ?? "unnamed",
              region: b.r,
              road: b.kind,
              length_m: b.m,
              people_crossing: b.people[t],
              if_closed: fmtDetour(b.detour, data.detourCap),
              lon: b.lon,
              lat: b.lat,
            })),
          }),
        };
      }
      case "sector_access": {
        const code =
          input.region === undefined ||
          input.region === null ||
          input.region === ""
            ? null
            : asRegion(input.region);
        const area = sectorAccessRegion(code);
        const sectors = Object.keys(
          area.sectors,
        ) as (keyof typeof area.sectors)[];
        const rank = code
          ? Object.fromEntries(
              sectors.map((s) => [
                s,
                rankAmong(
                  code,
                  (c) => SECTOR_ACCESS.regions[c].sectors[s] ?? 0,
                ),
              ]),
            )
          : undefined;
        return {
          note: code
            ? `Read ${code}'s access by sector`
            : "Read access by sector for the country",
          content: JSON.stringify({
            area: code ?? "Philippines",
            method:
              "docs/access-methods.md; scores 0-1; a sector score is the mean of its measured indicators",
            indicators: SECTOR_INDICATORS.map((x) => ({
              sector: x.sector,
              id: x.id,
              name: x.name,
              kind: x.kind,
              definition: x.what,
              value: x.kind === "gap" ? "not measured" : area.indicators[x.id],
              national:
                x.kind === "gap"
                  ? undefined
                  : SECTOR_ACCESS.national.indicators[x.id],
            })),
            facilities_per_10k_within_catchment: {
              health_60min: area.ratios.hlt_avail,
              schools_30min: area.ratios.edu_avail,
              national: SECTOR_ACCESS.national.ratios,
            },
            sector_scores: area.sectors,
            national_sector_scores: SECTOR_ACCESS.national.sectors,
            rank_of_18_by_sector: rank,
            overall_rank_under_random_sector_weights:
              code && SECTOR_SENSITIVITY
                ? {
                    ...SECTOR_SENSITIVITY.weights.regions[code],
                    draws: SECTOR_SENSITIVITY.weights.draws,
                    note: "5th to 95th percentile of the overall rank over random weightings of the seven sectors; byIndicator: rank with every indicator weighted equally",
                  }
                : undefined,
            road_roughness_2023: ((r) => ({
              source: ROAD_ROUGHNESS.source,
              note: `A reference beside transport, not scored. ${ROAD_ROUGHNESS.notes} ${ROAD_ROUGHNESS.classes}.`,
              surveyed_km: r?.total ?? null,
              share_poor_or_bad: r
                ? Math.round(poorShare(r) * 1000) / 1000
                : null,
              average_iri: r?.iri ?? null,
              national: {
                average_iri: ROAD_ROUGHNESS.national.iri,
                share_poor_or_bad:
                  Math.round(poorShare(ROAD_ROUGHNESS.national) * 1000) / 1000,
              },
              district_offices: code
                ? roughnessOffices(code).map((o) => ({
                    name: o.name,
                    surveyed_km: o.total,
                    share_poor_or_bad: Math.round(poorShare(o) * 1000) / 1000,
                  }))
                : undefined,
            }))(roughnessRegion(code)),
            regions: code
              ? undefined
              : Object.fromEntries(
                  Object.entries(SECTOR_ACCESS.regions).map(([c, r]) => [
                    c,
                    { sectors: r.sectors, overall: r.overall },
                  ]),
                ),
            provinces:
              code && input.provinces
                ? sectorAccessProvinces(code).map((p) => ({
                    name: p.name,
                    people: p.people,
                    sectors: p.sectors,
                    overall: p.overall,
                  }))
                : undefined,
            caveats:
              "Facilities are what OpenStreetMap has mapped (an undercount of clinics especially); travel times have no traffic or road condition (road_roughness_2023 is the DPWH survey of national roads, a reference only); electrification from night lights reads dim or intermittent light as unlit; speed tests are missing where few people live; water is a province-level model for 2020, not a map of connections.",
          }),
        };
      }
      case "pipeline": {
        return {
          note: "Read the pipeline",
          content: JSON.stringify({
            projects: ctx.pipeline.map((p) => {
              const im = ctx.impacts.get(p.id);
              return {
                name: p.name,
                type: projectKind(p.kind).label,
                status: p.status,
                opens: p.year,
                cost_php_million: p.cost,
                region: im?.region ?? null,
                length_km:
                  projectKind(p.kind).geom === "line"
                    ? r2(lengthKm(p.coords), 1)
                    : undefined,
                people_newly_served: im ? Math.round(im.servedPeople) : null,
                threshold_km: im?.threshold,
                coordinates: p.coords.slice(0, 1),
              };
            }),
          }),
        };
      }
      case "select_region": {
        const code = asRegion(input.region);
        ctx.selectRegion(code);
        return {
          note: `Selected ${code}`,
          content: `Selected ${code}; the map now frames it.`,
        };
      }
      case "zoom_to": {
        const lon = Number(input.lon);
        const lat = Number(input.lat);
        if (!(lon > 114 && lon < 128 && lat > 4 && lat < 22))
          throw new InputError(
            "Coordinates must be inside the Philippines (lon 114–128, lat 4–22).",
          );
        const zoom = Math.max(5, Math.min(15, Number(input.zoom ?? 11) || 11));
        ctx.flyTo(lon, lat, zoom);
        return {
          note: `Moved the map to ${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E`,
          content: "Done.",
        };
      }
      default:
        return {
          note: `Unknown tool ${name}`,
          content: `Unknown tool ${name}`,
          isError: true,
        };
    }
  } catch (e) {
    if (e instanceof InputError)
      return {
        note: "A lookup was rejected and will be retried",
        content: e.message,
        isError: true,
      };
    throw e;
  }
}

export type Step =
  | { kind: "text"; text: string }
  | { kind: "tool"; note: string; error?: boolean };

/**
 * One user turn: stream Claude's reply, run the tools it asks for, and loop until it
 * answers. onStep reports progress for the UI; the returned history is what to send next time.
 */
export async function ask({
  apiKey,
  model,
  history,
  question,
  ctx,
  onStep,
  signal,
}: {
  apiKey: string;
  model: ModelId;
  history: Anthropic.Beta.BetaMessageParam[];
  question: string;
  ctx: AssistantContext;
  onStep: (steps: Step[]) => void;
  signal: AbortSignal;
}): Promise<{ history: Anthropic.Beta.BetaMessageParam[]; stop: string }> {
  // The key never leaves this browser except to Anthropic's API
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const where = `Dashboard state: selected region ${ctx.selected} (${regionByCode[ctx.selected]?.name}), comparison set ${ctx.set} (${ctx.setCodes.join(", ")}), index year ${ctx.year}.`;
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history,
    {
      role: "user",
      content: [
        { type: "text", text: where },
        { type: "text", text: question },
      ],
    },
  ];
  const steps: Step[] = [];
  const push = (s: Step) => {
    steps.push(s);
    onStep([...steps]);
  };

  for (let turn = 0; turn < 10; turn++) {
    const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: 64000,
        system: SYSTEM,
        tools: TOOLS,
        messages,
        cache_control: { type: "ephemeral" },
        output_config: { effort: "medium" },
        // On a policy decline, let the API re-run the turn on a suitable fallback model
        ...(model === "claude-haiku-5-5"
          ? {}
          : {
              betas: ["server-side-fallback-2026-07-01"],
              fallbacks: "default" as const,
            }),
      },
      { signal },
    );
    let text: Step | null = null;
    stream.on("text", (delta) => {
      if (!text) {
        text = { kind: "text", text: "" };
        steps.push(text);
      }
      (text as { text: string }).text += delta;
      onStep([...steps]);
    });
    const msg = await stream.finalMessage();
    messages.push({ role: "assistant", content: msg.content });

    if (msg.stop_reason === "refusal")
      return { history: messages, stop: "refusal" };
    if (msg.stop_reason === "pause_turn") continue;
    const calls = msg.content.filter(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
    );
    if (!calls.length)
      return { history: messages, stop: msg.stop_reason ?? "end_turn" };
    if (msg.stop_reason === "max_tokens")
      return { history: messages.slice(0, -1), stop: "max_tokens" };

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const c of calls) {
      const input =
        c.input && typeof c.input === "object"
          ? (c.input as Record<string, unknown>)
          : {};
      const r = await runTool(c.name, input, ctx);
      push({ kind: "tool", note: r.note, error: r.isError });
      results.push({
        type: "tool_result",
        tool_use_id: c.id,
        content: r.content,
        ...(r.isError ? { is_error: true } : {}),
      });
    }
    messages.push({ role: "user", content: results });
  }
  return { history: messages, stop: "turn_limit" };
}

export { Anthropic };
