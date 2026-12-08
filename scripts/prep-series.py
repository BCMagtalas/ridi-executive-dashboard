"""Cuts one year's speed tests and night lights to the Philippines for the yearly access series
(build-sector-extra.mjs, then build-sector-access.mjs, per year; see build-sector-series.mjs).

  python scripts/prep-series.py ookla <performance_tiles.parquet> <out.csv>
      Ookla Speedtest open data, fixed or mobile, Q4 of the year (CC BY-NC-SA 4.0):
      s3://ookla-open-data/parquet/performance/type={fixed,mobile}/year=Y/quarter=4/
      Keeps the zoom-16 tiles with 114 <= lon <= 127 and 4 <= lat <= 22, as tile_x, tile_y (the tile's
      centre), avg_d_kbps, avg_u_kbps, tests, devices.

  python scripts/prep-series.py viirs <out.bin> <VNP46A4 .h5 tile> ...
      NASA Black Marble VNP46A4 collection 2, the yearly lunar-BRDF-adjusted night lights at 15 arc
      seconds (Román et al. 2018; doi:10.5067/VIIRS/VNP46A4.002), tiles h29-h30 v06-v08. Writes the
      snow-free near-nadir composite radiance (nW/cm²/sr) on the 0.0025° grid of the other inputs
      (5200 x 7200 Float32 from 114°E 22°N, nearest pixel), -1 where there is no value, and beside
      it lit_km.bin, each pixel's distance in km to the nearest pixel with any light (radiance > 0;
      Black Marble sets background to 0), which is what counts a pixel's people as electrified.
"""
import sys

import numpy as np

W, H, C, X0, Y0 = 5200, 7200, 0.0025, 114.0, 22.0


def ookla(src, out):
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    names = pq.ParquetFile(src).schema_arrow.names
    cols = [c for c in ['quadkey', 'tile_x', 'tile_y', 'avg_d_kbps', 'avg_u_kbps', 'tests', 'devices'] if c in names]
    t = pq.read_table(src, columns=cols)
    if 'tile_x' in names:
        x = t['tile_x'].to_numpy()
        y = t['tile_y'].to_numpy()
    else:
        # The tile's centre from its quadkey (zoom 16)
        qk = t['quadkey'].to_pylist()
        tx = np.zeros(len(qk))
        ty = np.zeros(len(qk))
        for k, q in enumerate(qk):
            a = b = 0
            for ch in q:
                d = int(ch)
                a = a * 2 + (d & 1)
                b = b * 2 + ((d >> 1) & 1)
            tx[k], ty[k] = a, b
        n = 2.0 ** 16
        x = (tx + 0.5) / n * 360 - 180
        y = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (ty + 0.5) / n))))
    keep = (x >= 114) & (x <= 127) & (y >= 4) & (y <= 22)
    with open(out, 'w') as f:
        f.write('tile_x,tile_y,avg_d_kbps,avg_u_kbps,tests,devices\n')
        cols = {c: t[c].to_numpy() for c in ['avg_d_kbps', 'avg_u_kbps', 'tests', 'devices']}
        for k in np.nonzero(keep)[0]:
            f.write(f"{x[k]:.6f},{y[k]:.6f},{cols['avg_d_kbps'][k]},{cols['avg_u_kbps'][k]},{cols['tests'][k]},{cols['devices'][k]}\n")
    print(f'{src}: {int(keep.sum())} tiles in the Philippine box')


def viirs(out, tiles):
    if not tiles:
        sys.exit('no VNP46A4 tiles given')
    import re

    import h5py

    grid = np.full((H, W), -1, dtype=np.float32)
    lat = Y0 - (np.arange(H) + 0.5) * C
    lon = X0 + (np.arange(W) + 0.5) * C
    for path in tiles:
        h, v = map(int, re.search(r'\.h(\d\d)v(\d\d)\.', path).groups())
        with h5py.File(path, 'r') as f:
            ds = f['HDFEOS/GRIDS/VIIRS_Grid_DNB_2d/Data Fields/NearNadir_Composite_Snow_Free']
            a = ds[()].astype(np.float32)
            fill = ds.attrs.get('_FillValue')
            scale = ds.attrs.get('scale_factor', 1.0)
            offset = ds.attrs.get('add_offset', 0.0)
            bad = a == np.float32(np.ravel(fill)[0]) if fill is not None else np.zeros(a.shape, bool)
            a = a * np.float32(np.ravel(scale)[0]) + np.float32(np.ravel(offset)[0])
            a[bad] = -1
        n = a.shape[0]
        step = 10.0 / n
        west, north = -180 + h * 10, 90 - v * 10
        rows = np.floor((north - lat) / step).astype(int)
        colz = np.floor((lon - west) / step).astype(int)
        ri = np.nonzero((rows >= 0) & (rows < n))[0]
        ci = np.nonzero((colz >= 0) & (colz < n))[0]
        if len(ri) and len(ci):
            grid[np.ix_(ri, ci)] = a[np.ix_(rows[ri], colz[ci])]
        print(f'{path}: h{h}v{v}, {n} px, max {a.max():.1f}')
    grid.tofile(out)
    print(f'{out}: {(grid >= 0).sum()} pixels with a value')
    import os

    from scipy.ndimage import distance_transform_edt

    # 0.0025 degrees is 0.278 km north-south; east-west it is 0.27 km at 12 N, close enough here
    km = (distance_transform_edt(~(grid > 0)) * 0.278).astype(np.float32)
    km.tofile(os.path.join(os.path.dirname(out), 'lit_km.bin'))
    print(f'lit_km.bin: {(grid > 0).sum()} lit pixels')


if __name__ == '__main__':
    if sys.argv[1] == 'ookla':
        ookla(sys.argv[2], sys.argv[3])
    elif sys.argv[1] == 'viirs':
        viirs(sys.argv[2], sys.argv[3:])
    else:
        sys.exit(__doc__)
