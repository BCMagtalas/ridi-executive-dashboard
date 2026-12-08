import data from "../data/road-roughness.json";

/*
 * Road roughness on national roads, 2023 (DPWH Atlas 2025, Tables 8 and 9; scripts/prep-road-roughness.mjs).
 * A reference beside the transport indicators, not scored: one year, a 38% sample of national roads, no
 * MIMAROPA. Lengths are km by IRI class; iri is DPWH's average for the 2023 region (none for NIR).
 */

export interface RoughnessKm {
  good: number;
  fair: number;
  poor: number;
  bad: number;
  total: number;
}
export interface RoughnessRegion extends RoughnessKm {
  iri: number | null;
  offices: number;
}
export interface RoughnessOffice extends RoughnessKm {
  name: string;
  region: string;
}

const D = data as unknown as {
  source: string;
  url: string;
  year: number;
  classes: string;
  notes: string;
  national: RoughnessKm & { iri: number };
  regions: Record<string, RoughnessRegion>;
  offices: RoughnessOffice[];
};

export const ROAD_ROUGHNESS = D;
/** Share of the surveyed length in poor or bad condition (IRI over 5) */
export const poorShare = (r: RoughnessKm) => (r.poor + r.bad) / r.total;
export const roughnessRegion = (code: string | null) =>
  code ? (D.regions[code] ?? null) : D.national;
/** A region's surveyed offices, roughest first */
export const roughnessOffices = (code: string) =>
  D.offices
    .filter((o) => o.region === code)
    .sort((a, b) => poorShare(b) - poorShare(a));
