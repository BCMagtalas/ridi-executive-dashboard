// Airports with scheduled passenger flights, for airport reach (trn_airport). OpenStreetMap maps
// every aerodrome, private and military strips included, so reach to any of them overstates reach
// to a flight. Taken from each airport's "Airlines and destinations" on English Wikipedia, checked
// December 2026; charter-only, closed and unclear airports are left out (listed below).
//
// By IATA code (the ref of the airports layer) and, for the small airports Sky Pasada and other
// island carriers fly to that carry no code in OpenStreetMap, by name.

export const SCHEDULED_IATA = new Set([
  // Major and international airports
  'MNL', 'CEB', 'CRK', 'DVO', 'ILO', 'BCD', 'KLO', 'MPH', 'PPS', 'TAG', 'CGY', 'ZAM', 'GES', 'TAC', 'DGT',
  // Checked one by one
  'BPH', 'CGM', 'RZP', 'CYZ', 'VRC', 'CRM', 'CYP', 'OZC', 'PAG', 'JOL', 'TWT', 'ENI', 'BSO', 'MBT', 'RXS',
  'WNP', 'USU', 'IAO', 'SUG', 'DPL', 'CBO', 'BXU', 'DRP', 'TUG', 'LAO',
])

// Destinations of Sky Pasada, Cyclone Airways, Fliteline and Aerospeed in Cagayan Valley, Batanes and Pangasinan
export const SCHEDULED_NAMES = new Set(['Palanan Airport', 'Maconacon Airport', 'Calayan Airport', 'Binalonan Airfield', 'Jorge Abad Airport'])

// Left out, with the reason Wikipedia gives:
//   no scheduled flights  AAV, CDY, DTE (under renovation), IGN (replaced by Laguindingan), IPE, LGP (closed 2021,
//                         replaced by Bicol International), MBO, MLP, SFE, SFS, TDG, SJI (Cebgo left October 2026),
//                         BAG (PAL Express ended July 2024)
//   charter only          BSI, LLC, MXI, SGL
//   announced, not flying TBH (Sunlight Air "may" start Clark flights)
//   no current listing    BQA, CYU, EUQ, ICO, LBX, OMC, SWL, MRQ, LWA, CGG, XMA

export const isScheduled = (p) => SCHEDULED_IATA.has(p.ref) || SCHEDULED_NAMES.has(p.name)
