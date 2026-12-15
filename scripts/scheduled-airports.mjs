// Airports with scheduled passenger flights, for airport reach (trn_airport). OpenStreetMap maps
// every aerodrome, private and military strips included, so reach to any of them overstates reach
// to a flight. Taken from each airport's "Airlines and destinations" on English Wikipedia, checked
// December 2026; charter-only, closed and unclear airports are left out (listed below).
//
// The list is src/data/scheduled-airports.json, shared with the dashboard: by IATA code (the ref of
// the airports layer) and, for the small airports that carry no code in OpenStreetMap, by name
// (destinations of Sky Pasada, Cyclone Airways, Fliteline and Aerospeed in Cagayan Valley, Batanes
// and Pangasinan).

import { readFileSync } from 'node:fs'

const list = JSON.parse(readFileSync(new URL('../src/data/scheduled-airports.json', import.meta.url), 'utf8'))
export const SCHEDULED_IATA = new Set(list.iata)
export const SCHEDULED_NAMES = new Set(list.names)

// Left out, with the reason Wikipedia gives:
//   no scheduled flights  AAV, CDY, DTE (under renovation), IGN (replaced by Laguindingan), IPE, LGP (closed 2021,
//                         replaced by Bicol International), MBO, MLP, SFE, SFS, TDG, SJI (Cebgo left October 2026),
//                         BAG (PAL Express ended July 2024)
//   charter only          BSI, LLC, MXI, SGL
//   announced, not flying TBH (Sunlight Air "may" start Clark flights)
//   no current listing    BQA, CYU, EUQ, ICO, LBX, OMC, SWL, MRQ, LWA, CGG, XMA

export const isScheduled = (p) => SCHEDULED_IATA.has(p.ref) || SCHEDULED_NAMES.has(p.name)
