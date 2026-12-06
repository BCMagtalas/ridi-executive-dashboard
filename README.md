# RIDI dashboard

Executive dashboard for the **Regional Infrastructure Development Index** (RIDI) across the 18 regions of the Philippines, 2020–2025.

It tracks the composite index, its two sub-indices — EIDI (economic infrastructure) and SIDI (social infrastructure) — and seven sector scores, each built from five dimensions and two indicators per dimension.

**Live:** https://bcmagtalas.github.io/ridi-executive-dashboard/

![Regional map view: choropleth of RIDI by region with the ranked list of all 18 regions](docs/map.png)

> **Data note.** Every figure comes from a synthetic regional panel generated for this prototype. None of it describes actual regional conditions.

## Views

![Executive summary view: position of the selected region among all regions, its sector profile, headline figures and a short reading](docs/overview.png)

| View | What it answers |
| --- | --- |
| Executive summary | Where the selected region sits (Figure 1) and its sector profile (Figure 2) |
| Regional map | Choropleth of any index, sector or dimension score, with legend, scale bar and north arrow (Figure 3) |
| Trajectory | 2020–2025 trend against the island-group and national averages (Figure 4) |
| Sector diagnostic | Dot plot of each sector or dimension against the average, with optional peer regions (Figure 5) |
| Ranking | All regions ordered by any metric, against the average (Figure 6) |
| Economic–social position | EIDI against SIDI, by quadrant (Figure 7) |
| Sector matrix | Every region and sector as a sortable heat map (Figure 8) |
| Island groups | Luzon, Visayas and Mindanao means, with each region shown (Figure 9) |
| Index framework | Tree diagram of how the index is built, down to indicator level (Figure 10) |

Filters (year, region, comparison set) and the open view live in the URL, so any view can be shared as a link, for example `?view=map&region=R07&set=visayas`. **Export CSV** downloads the rows behind the current year and comparison set.

### Figures

Every chart is a numbered figure, drawn as plain SVG in the style of a printed report: title, subtitle, plot with its own legend, then note and source. Bars start at zero, colours were checked for colour-blind separation, and hovering shows exact values. The download button on each figure saves it as:

- **PNG**: four times screen size, for slides and print.
- **SVG**: an editable vector file with the title and notes as text, for journals and reports.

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
scripts/build-geo.mjs  rebuilds the boundary file
```

### Using real data

Replace `PANEL` in `src/lib/data.ts` with rows of the same shape (`RegionYear`: year, region code, RIDI, EIDI, SIDI and the seven sector scores, all 0–1). Dimension and indicator scores are currently derived from sector scores with fixed weights (`dimensionScore`, `indicatorScore`); swap those for measured values when they exist.

### Region boundaries

`src/data/regions.geo.json` merges the low-resolution province boundaries of [philippines-json-maps](https://github.com/faeldon/philippines-json-maps) (MIT, © James Faeldon) into one shape per region, including the Negros Island Region. To rebuild it, download the `latest/geojson/regions/lowres/provdists-region-*.0.001.json` files into a folder and run:

```bash
npm run build:geo -- path/to/folder
```

## Credits

Prototype by Bernie Calderon Magtalas, May 2026.
