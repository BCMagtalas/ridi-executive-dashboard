"""
Reads the Department of Energy's monthly power plant lists (PDF) into one JSON file.

  python scripts/doe/extract_doe.py <folder with the PDFs> public/power/doe.json

The folder holds the files from doe.gov.ph, renamed:
  ex_luzon.pdf  ex_visayas.pdf  ex_mindanao.pdf   List of Existing Power Plants (grid-connected)
  offgrid.pdf                                    List of Existing Power Plants (off-grid)
  co_luzon.pdf  co_visayas.pdf  co_mindanao.pdf   Private Sector-Initiated Power Projects, committed
  in_luzon.pdf  in_visayas.pdf  in_mindanao.pdf   ... indicative
  ex_region.pdf                                  Summary of existing plants per region (used as a check)

Needs pdfplumber (pip install pdfplumber). Dates: set DOE_EXISTING, DOE_OFFGRID and DOE_PROJECTS.
"""
import json
import os
import re
import sys

import pdfplumber

SRC, OUT = sys.argv[1], sys.argv[2]

# DOE region labels to the dashboard's codes
ROMAN = {'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6, 'VII': 7, 'VIII': 8, 'IX': 9, 'X': 10, 'XI': 11, 'XII': 12, 'XIII': 13}
# Negros Occidental, Negros Oriental and Siquijor form the Negros Island Region (2024); older rows still say VI or VII
NIR_PROVINCES = ('negros occidental', 'negros oriental', 'siquijor')


def region_code(label, place=''):
    s = re.sub(r'\s+', '', (label or '')).upper().replace('REGION', '')
    if any(p in (place or '').lower() for p in NIR_PROVINCES):
        return 'NIR'
    if s in ('NCR', 'CAR', 'NIR', 'BARMM'):
        return s
    if s in ('ARMM',):
        return 'BARMM'
    if s in ('CARAGA',):
        return 'R13'
    if s in ('4-A', '4A', 'IV-A', 'IVA', 'CALABARZON'):
        return 'R04A'
    if s in ('4-B', '4B', 'IV-B', 'IVB', 'MIMAROPA'):
        return 'MIM'
    if s.isdigit() and 1 <= int(s) <= 13:
        return f'R{int(s):02d}'
    if s in ROMAN:
        return f'R{ROMAN[s]:02d}'
    return None


def num(v):
    try:
        return float(re.sub(r'[,\s]', '', v or ''))
    except ValueError:
        return None


def clean(v):
    return re.sub(r'\s+', ' ', v or '').strip()


MONTHS = {m: i + 1 for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'])}


def year_month(v):
    """'Dec-2030', 'Oct 2016', '2010', 'Q4 2027' to (year, month or None)"""
    v = clean(v).lower()
    m = re.search(r'(19|20)\d\d', v)
    if not m:
        return None
    mon = next((n for k, n in MONTHS.items() if k in v), None)
    if mon is None:
        q = re.search(r'q([1-4])', v)
        mon = int(q.group(1)) * 3 if q else None
    return [int(m.group(0)), mon]


# Plant type names to a short fuel id shared with the OSM power plant filter
FUEL = [
    ('geothermal', 'geothermal'), ('hydro', 'hydro'), ('solar', 'solar'), ('wind', 'wind'),
    ('biomass', 'bio'), ('biogas', 'bio'), ('waste', 'bio'), ('bio', 'bio'),
    ('coal', 'coal'), ('natural gas', 'gas'), ('lng', 'gas'),
    # an oil-fired gas turbine is oil; a gas turbine on natural gas matched above
    ('diesel', 'oil'), ('bunker', 'oil'), ('oil', 'oil'), ('gas', 'gas'),
    ('battery', 'battery'), ('bess', 'battery'), ('energy storage', 'battery'), ('pumped', 'hydro'),
    ('diesel', 'oil'), ('bunker', 'oil'), ('oil', 'oil'), ('nuclear', 'nuclear'), ('ocean', 'other'),
]


def fuel_of(*texts):
    t = ' '.join(clean(x).lower() for x in texts)
    if re.search(r'\bror\b|run-of-river', t):
        return 'hydro'
    if 'barge' in t:
        return 'oil'
    for k, f in FUEL:
        if k in t:
            return f
    return 'other'


def rows_of(path):
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables():
                for row in table:
                    yield [clean(c) if c is not None else None for c in row]


def find_cols(row, wanted):
    """Index of the first cell matching each wanted pattern"""
    out = {}
    for key, pat in wanted.items():
        for i, c in enumerate(row):
            if c and re.search(pat, c, re.I):
                out[key] = i
                break
    return out


def existing(path, grid):
    """Unit rows of a grid-connected or off-grid list"""
    cols, units, heading, last_official = None, [], '', ''
    for row in rows_of(path):
        text = ' '.join(c for c in row if c)
        if cols is None or re.search(r'FACILITY NAME', text, re.I):
            found = find_cols(row, {
                'name': r'FACILITY NAME', 'official': r'Official Facility', 'resource': r'RESOURCE TYPE|SUBTYPE',
                'tech': r'TECHNOLOGY', 'inst': r'^INSTALLED', 'dep': r'^DEPENDABLE', 'place': r'MUNICIPALITY/ ?PROVINCE|MUN/PROV',
                'prov': r'^PROVINCE$', 'mun': r'^CITY/ ?MUNICIPALITY', 'region': r'^REGION$', 'date': r'DATE',
            })
            if 'name' in found and 'inst' in found:
                if 'region' not in found:
                    # The region label sits in the header row above the sub-headers on the grid lists
                    found['region'] = cols.get('region') if cols else None
                cols = found
                continue
            if cols is None:
                hdr = find_cols(row, {'region': r'^REGION$'})
                if hdr:
                    cols = {'region': hdr['region']}
                continue
        if not cols or 'name' not in cols:
            continue
        get = lambda k: row[cols[k]] if cols.get(k) is not None and cols[k] < len(row) else None
        name, inst = get('name'), num(get('inst'))
        region_label = get('region')
        if name and inst is not None and not region_label:
            # a fuel subtotal, like "Gas Turbine" inside OIL-BASED
            # sections are in capitals (OIL-BASED, GEOTHERMAL, ENERGY STORAGE SYSTEM); subheadings are not
            if name.isupper() and not name.startswith('TOTAL'):
                heading = name.lower()
            continue
        if not name or inst is None or not region_label:
            continue
        place = get('place') or ''
        prov = get('prov') or ''
        rc = region_code(region_label, f'{prov} {place}')
        if not rc:
            print('  no region:', grid, name, region_label, file=sys.stderr)
            continue
        ym = year_month(get('date') or '')
        # The official name spans a station's unit rows; carry it to the units below it
        official = get('official') or (last_official if units and units[-1]['name'].split(' ')[0] == name.split(' ')[0] else '')
        last_official = official
        units.append({
            'name': name,
            **({'official': official} if official else {}),
            # DOE's own grouping wins for oil-fired turbines and hybrid storage
            'fuel': 'oil' if 'oil' in heading else 'battery' if re.search('battery|storage', heading) else fuel_of(get('resource'), get('tech'), name),
            'type': get('resource') or '',
            'mw': round(inst, 3),
            'dep': round(num(get('dep')) or 0, 3),
            'prov': prov or (place.split(',')[-1].strip() if place else ''),
            'mun': get('mun') or (place.split(',')[0].strip() if grid == 'off' and place else ''),
            'r': rc,
            'grid': grid,
            'since': ym[0] if ym else None,
        })
    return units


def projects(path, status):
    cols, out = None, []
    for row in rows_of(path):
        text = ' '.join(c for c in row if c)
        if re.search(r'Name of the Project', text, re.I):
            cols = find_cols(row, {
                'name': r'Name of the Project', 'type': r'Plant Type', 'company': r'Company', 'loc': r'^Location',
                'prov': r'^Province', 'region': r'^Region', 'mw': r'Capacity', 'cod': r'Commercial Operation',
            })
            continue
        if not cols:
            continue
        get = lambda k: row[cols[k]] if cols.get(k) is not None and cols[k] < len(row) else None
        name, mw = get('name'), num(get('mw'))
        if not name or mw is None:
            continue
        # A project across two regions ("IV-A and V") is counted in the first; the second is kept
        labels = [x for x in re.split(r'\s*(?:and|&|,|/)\s*', get('region') or '') if x]
        codes = [c for c in (region_code(x) for x in labels) if c]
        rc = region_code(get('region'), f"{get('prov')} {get('loc')}") or (codes[0] if codes else None)
        if not rc:
            print('  no region:', status, name, get('region'), file=sys.stderr)
            continue
        out.append({
            'name': name,
            'fuel': fuel_of(get('type'), name),
            'type': get('type') or '',
            'mw': round(mw, 3),
            'prov': get('prov') or '',
            'loc': get('loc') or '',
            'r': rc,
            'status': status,
            'cod': year_month(get('cod') or ''),
            **({'also': [c for c in codes if c != rc]} if len(set(codes)) > 1 else {}),
        })
    return out


units = []
for g in ('luzon', 'visayas', 'mindanao'):
    u = existing(os.path.join(SRC, f'ex_{g}.pdf'), 'grid')
    print(f'existing {g}: {len(u)} units, {sum(x["mw"] for x in u):,.1f} MW', file=sys.stderr)
    units += u
off = existing(os.path.join(SRC, 'offgrid.pdf'), 'off')
print(f'off-grid: {len(off)} units, {sum(x["mw"] for x in off):,.1f} MW', file=sys.stderr)
units += off

pipe = []
for status, pre in (('committed', 'co'), ('indicative', 'in')):
    for g in ('luzon', 'visayas', 'mindanao'):
        p = projects(os.path.join(SRC, f'{pre}_{g}.pdf'), status)
        print(f'{status} {g}: {len(p)} projects, {sum(x["mw"] for x in p):,.1f} MW', file=sys.stderr)
        pipe += p

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w') as f:
    json.dump({
        'source': 'Department of Energy, Philippines: List of Existing Power Plants and Private Sector-Initiated Power Projects',
        'existingAsOf': os.environ.get('DOE_EXISTING', ''),
        'offgridAsOf': os.environ.get('DOE_OFFGRID', ''),
        'projectsAsOf': os.environ.get('DOE_PROJECTS', ''),
        'units': units,
        'projects': pipe,
    }, f, separators=(',', ':'), ensure_ascii=False)
print(f'wrote {OUT}: {len(units)} units, {len(pipe)} projects', file=sys.stderr)
