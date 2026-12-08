import { useState } from "react";
import { MiniTable, Reading, Select } from "../ui";
import { cx } from "../../lib/cx";
import { SECTORS, type SectorKey } from "../../lib/data";
import type { Dashboard } from "../../lib/state";
import { fmtPeople } from "../../lib/access";
import {
  SECTOR_ACCESS,
  SECTOR_SENSITIVITY as SENS,
  SERIES_YEARS,
  indicatorsOf,
  provinceSeries,
  sectorAccessProvinces,
  sectorAccessRegion,
  type SectorChoice,
} from "../../lib/sectorAccess";
import { SERIES_LIGHTS, SectorTrend, sectorChanges } from "./SectorTrend";
import {
  ROAD_ROUGHNESS as RR,
  poorShare,
  roughnessOffices,
  roughnessRegion,
} from "../../lib/roadRoughness";

const METHOD_URL =
  "https://github.com/BCMagtalas/ridi-executive-dashboard/blob/main/docs/access-methods.md";
const score = (v: number | null) =>
  v === null ? "—" : String(Math.round(v * 100));
const pct = (v: number | null) =>
  v === null ? "not measured" : `${Math.round(v * 100)}%`;
const km = (n: number) => Math.round(n).toLocaleString();
const sectorName = (k: SectorKey) => SECTORS.find((s) => s.key === k)!.name;
const sign = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

function Bar({
  v,
  nat,
  on,
}: {
  v: number | null;
  nat: number | null;
  on: boolean;
}) {
  return (
    <span className="relative block h-[7px] w-full rounded-r-[3px] bg-raised">
      {v !== null && (
        <span
          className="block h-full rounded-r-[3px]"
          style={{
            width: `${v * 100}%`,
            background: on ? "var(--color-accent)" : "#a2a8b1",
          }}
        />
      )}
      {nat !== null && (
        <span
          className="absolute top-[-2px] h-[11px] w-px bg-ink"
          style={{ left: `${nat * 100}%` }}
          title="National"
        />
      )}
    </span>
  );
}

/** Access by sector, measured from the map: the selected region against the country and its provinces */
export function SectorsTab({
  d,
  sector,
  setSector,
  setRegion,
}: {
  d: Dashboard;
  sector: SectorChoice;
  setSector: (s: SectorChoice) => void;
  setRegion: (code: string) => void;
}) {
  const code = d.selected.code;
  const R = sectorAccessRegion(code);
  const N = SECTOR_ACCESS.national;
  const [open, setOpen] = useState<SectorKey | null>(
    sector === "overall" ? null : sector,
  );
  const regions = Object.entries(SECTOR_ACCESS.regions);
  const valueOf = (a: typeof R) =>
    sector === "overall" ? a.overall : a.sectors[sector];
  const rank =
    1 + regions.filter(([, r]) => (valueOf(r) ?? 0) > (valueOf(R) ?? 0)).length;
  const keys = SECTORS.map((s) => s.key);
  const weakest = [...keys].sort(
    (a, b) => (R.sectors[a] ?? 1) - (R.sectors[b] ?? 1),
  )[0];
  const provinces = sectorAccessProvinces(code).sort(
    (a, b) => (valueOf(a) ?? 0) - (valueOf(b) ?? 0),
  );
  const label =
    sector === "overall"
      ? "all seven sectors"
      : sectorName(sector).toLowerCase();
  const ranges = sector === "overall" && SENS !== null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Select<SectorChoice>
        label="Map"
        value={sector}
        onChange={(s) => {
          setSector(s);
          if (s !== "overall") setOpen(s);
        }}
        options={[
          { value: "overall", label: "All seven sectors" },
          ...SECTORS.map((s) => ({ value: s.key, label: s.name })),
        ]}
        className="w-full"
      />
      <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1">
        <Reading className="text-[13px] leading-5">
          {d.selected.name} scores <b>{score(valueOf(R))}</b> of 100 on access
          to {label}, against <b>{score(valueOf(N))}</b> nationally:{" "}
          <b>{rank}</b> of 18 regions. Its weakest sector is{" "}
          <b>{sectorName(weakest).toLowerCase()}</b> (
          {score(R.sectors[weakest])}).
        </Reading>

        <div>
          <div className="mt-1 flex items-baseline justify-between gap-2 border-b border-line pb-1">
            <h3 className="text-[12px] font-[550] text-ink">
              By sector, score of 100
            </h3>
            <span className="text-[11.5px] text-muted">line: national</span>
          </div>
          <ul className="mt-1">
            {keys.map((k) => {
              const on = open === k;
              return (
                <li key={k} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    onClick={() => setOpen(on ? null : k)}
                    aria-expanded={on}
                    className={cx(
                      "grid w-full grid-cols-[84px_minmax(0,1fr)_28px] items-center gap-2 py-1 text-left text-[12px]",
                      on ? "text-ink" : "text-ink-2 hover:text-ink",
                    )}
                  >
                    <span className={cx(on && "font-[550]")}>
                      {sectorName(k)}
                    </span>
                    <Bar
                      v={R.sectors[k]}
                      nat={N.sectors[k]}
                      on={sector === k || on}
                    />
                    <span className="num text-right">
                      {score(R.sectors[k])}
                    </span>
                  </button>
                  {on && (
                    <ul className="mb-1.5 space-y-1 pl-1 text-[11.5px] leading-4 text-ink-2">
                      {indicatorsOf(k).map((x) => (
                        <li key={x.id}>
                          {x.subsector && (
                            <span className="text-muted">{x.subsector} · </span>
                          )}
                          <span className="font-[550] text-ink">{x.name}</span>{" "}
                          <span className="num">
                            {x.kind === "gap"
                              ? "not measured"
                              : x.kind === "ratio"
                                ? `${score(R.indicators[x.id])} of 100`
                                : pct(R.indicators[x.id])}
                            {x.kind !== "gap" && (
                              <span className="text-muted">
                                {" "}
                                · national{" "}
                                {x.kind === "ratio"
                                  ? score(N.indicators[x.id])
                                  : pct(N.indicators[x.id])}
                              </span>
                            )}
                          </span>
                          <span className="block text-muted">
                            {x.what}
                            {x.id === "hlt_avail" &&
                              `. Here ${R.ratios.hlt_avail} per 10,000.`}
                            {x.id === "edu_avail" &&
                              `. Here ${R.ratios.edu_avail} per 10,000.`}
                          </span>
                        </li>
                      ))}
                      {k === "TRN" && <Roughness code={code} />}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {SERIES_YEARS.length > 1 && (
          <>
            <SectorTrend code={code} name={d.selected.name} sector={sector} />
            <MiniTable
              caption={`By sector, ${SERIES_YEARS[0]} and ${SERIES_YEARS[SERIES_YEARS.length - 1]}`}
              head={[
                "Sector",
                String(SERIES_YEARS[0]),
                String(SERIES_YEARS[SERIES_YEARS.length - 1]),
                "Change",
              ]}
              rows={sectorChanges(code).map((r) => ({
                key: r.key,
                strong: r.key === sector,
                cells: [
                  r.name,
                  score(r.first),
                  score(r.last),
                  r.change === null ? "—" : sign(r.change),
                ],
              }))}
            />
          </>
        )}

        {provinces.length > 0 && (
          <MiniTable
            caption={`Provinces of ${d.selected.name}, lowest first`}
            head={
              SERIES_YEARS.length > 1
                ? ["Province", "Score", `Since ${SERIES_YEARS[0]}`, "People"]
                : ["Province", "Score", "People"]
            }
            rows={provinces.map((p) => {
              const ys = provinceSeries(p.slug, sector);
              const a = ys[0];
              const b = ys[ys.length - 1];
              const ch =
                a != null && b != null ? sign(Math.round((b - a) * 100)) : "—";
              return {
                key: p.slug,
                cells:
                  SERIES_YEARS.length > 1
                    ? [p.name, score(valueOf(p)), ch, fmtPeople(p.people)]
                    : [p.name, score(valueOf(p)), fmtPeople(p.people)],
              };
            })}
          />
        )}

        {sector === "TRN" && <RoughnessTable code={code} />}

        <div>
          <div className="mt-1 flex items-baseline justify-between gap-2 border-b border-line pb-1">
            <h3 className="text-[12px] font-[550] text-ink">All regions</h3>
            <span className="text-[11.5px] text-muted">{label}</span>
          </div>
          {ranges && (
            <p className="mt-1 text-[11.5px] leading-4 text-muted">
              Right: the rank under {SENS!.weights.draws.toLocaleString()}{" "}
              random weightings of the seven sectors, 5th to 95th percentile.
            </p>
          )}
          <ul className="mt-1 space-y-px">
            {regions
              .sort(([, a], [, b]) => (valueOf(b) ?? 0) - (valueOf(a) ?? 0))
              .map(([c, r]) => (
                <li key={c}>
                  <button
                    type="button"
                    onClick={() => setRegion(c)}
                    className={cx(
                      "grid w-full items-center gap-2 text-left text-[12px] text-ink-2 hover:text-ink",
                      ranges
                        ? "grid-cols-[44px_minmax(0,1fr)_28px_40px]"
                        : "grid-cols-[44px_minmax(0,1fr)_28px]",
                    )}
                  >
                    <span className={cx(c === code && "font-[550] text-ink")}>
                      {c}
                    </span>
                    <Bar v={valueOf(r)} nat={null} on={c === code} />
                    <span className="num text-right">{score(valueOf(r))}</span>
                    {ranges && (
                      <span
                        className="num text-right text-[11.5px] text-muted"
                        title={`Rank ${SENS!.weights.regions[c].rank}; under random sector weights ${SENS!.weights.regions[c].p5} to ${SENS!.weights.regions[c].p95}; with every indicator weighted equally ${SENS!.weights.regions[c].byIndicator}`}
                      >
                        {SENS!.weights.regions[c].p5 ===
                        SENS!.weights.regions[c].p95
                          ? SENS!.weights.regions[c].p5
                          : `${SENS!.weights.regions[c].p5}–${SENS!.weights.regions[c].p95}`}
                      </span>
                    )}
                  </button>
                </li>
              ))}
          </ul>
        </div>

        <p className="text-[11.5px] leading-4 text-muted">
          {SENS && (
            <>
              How firm: with a 30, 60 or 90 minute catchment, health facility
              availability is{" "}
              {[30, 60, 90]
                .map((d) => Math.round(SENS!.catchment[d].national * 100))
                .join(", ")}{" "}
              nationally, and{" "}
              {((n) =>
                n === 0
                  ? "no region changes rank overall"
                  : `no region moves more than ${n === 1 ? "one place" : `${n} places`} overall`)(
                Math.max(
                  SENS.catchment[30].maxRankShift,
                  SENS.catchment[90].maxRankShift,
                ),
              )}
              .{" "}
            </>
          )}
          Measured from the map, not the illustrative index panel: each
          indicator per populated grid cell of about 5 km², weighted by people.
          Health and education use the DOH travel-time standard and floating
          catchments (E2SFCA) that share each facility among everyone who can
          reach it; transport uses the Rural Access Index (SDG 9.1.1);
          electrification uses night lights (HREA, 2020), internet speed tests
          (Ookla, late 2024) and the grid gridfinder&apos;s predicted lines.
          Water is modelled by province for 2020 (Greenwood et al. 2024):
          drinking water on premises and safely managed drinking water. Schools
          are reached on foot, within 30 minutes. Facilities are what
          OpenStreetMap has mapped, an undercount of clinics.{" "}
          {fmtPeople(N.people)} people.{" "}
          {SERIES_YEARS.length > 1 && (
            <>
              The {SERIES_YEARS[0]} to {SERIES_YEARS[SERIES_YEARS.length - 1]}{" "}
              series rebuilds every measure from the map as it stood at the end
              of each year, WorldPop&apos;s people for that year, that
              year&apos;s fourth-quarter speed tests and{" "}
              {SERIES_LIGHTS
                ? "its night lights (NASA Black Marble)"
                : "electrification held at 2020"}
              , with water held at 2020; its people differ from Kontur&apos;s,
              so the last year and today&apos;s figures above differ slightly.
              Some of the change is mapping catching up, not building.{" "}
            </>
          )}
          <a
            href={METHOD_URL}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-line-strong underline-offset-2 hover:text-ink"
          >
            Method and sources
          </a>
        </p>
      </div>
    </div>
  );
}

/** DPWH's 2023 road roughness survey, beside the transport indicators: a reference, not scored */
function Roughness({ code }: { code: string | null }) {
  const r = roughnessRegion(code);
  const N = RR.national;
  return (
    <li>
      <span className="text-muted">Road · </span>
      <span className="font-[550] text-ink">
        Road roughness, national roads
      </span>{" "}
      <span className="num">
        {r === null ? (
          "not surveyed"
        ) : (
          <>
            {Math.round(poorShare(r) * 100)}% poor or bad
            <span className="text-muted">
              {" "}
              · national {Math.round(poorShare(N) * 100)}%
            </span>
          </>
        )}
      </span>
      <span className="block text-muted">
        {r === null
          ? `DPWH's ${RR.year} roughness survey has no figures here. Not scored.`
          : `Share of ${km(r.total)} km surveyed by DPWH in ${RR.year} with a roughness (IRI) over 5 m/km${r.iri !== null ? `; average ${r.iri} m/km against ${N.iri} nationally` : ""}. A reference, not scored: one year, about 38% of national roads.`}
      </span>
    </li>
  );
}

function RoughnessTable({ code }: { code: string | null }) {
  const rows = code
    ? roughnessOffices(code).map((o) => ({
        key: o.name,
        cells: [o.name, km(o.total), `${Math.round(poorShare(o) * 100)}%`],
      }))
    : Object.entries(RR.regions)
        .sort(([, a], [, b]) => poorShare(b) - poorShare(a))
        .map(([c, r]) => ({
          key: c,
          cells: [
            c,
            km(r.total),
            r.iri ?? "—",
            `${Math.round(poorShare(r) * 100)}%`,
          ],
        }));
  return (
    <div>
      {rows.length === 0 && (
        <p className="mb-1 text-[13px] text-ink-2">
          Road roughness by district office, {RR.year}
        </p>
      )}
      {rows.length > 0 && (
        <MiniTable
          caption={
            code
              ? `Road roughness by district office, ${RR.year}, roughest first`
              : `Road roughness by region, ${RR.year}, roughest first`
          }
          head={
            code
              ? ["District office", "Surveyed km", "Poor or bad"]
              : ["Region", "Surveyed km", "Avg IRI", "Poor or bad"]
          }
          rows={rows}
        />
      )}
      <p className="mt-1 text-[11.5px] leading-4 text-muted">
        {rows.length === 0
          ? `DPWH's ${RR.year} survey has no figures for this region. `
          : ""}
        National roads only, about 38% of them surveyed; poor or bad is a
        roughness (IRI) over 5 m/km.{" "}
        {code
          ? ""
          : "Negros offices are counted in NIR; the average IRI is per 2023 region, so that of VI and VII includes Negros and NIR has none. "}
        <a
          href={RR.url}
          target="_blank"
          rel="noreferrer"
          className="underline decoration-line-strong underline-offset-2 hover:text-ink"
        >
          DPWH Atlas 2025
        </a>
      </p>
    </div>
  );
}
