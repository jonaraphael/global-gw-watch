# Coverage builder

Run from the repository root with Python 3.12 and uv. The pinned Python dependencies include GDAL through Rasterio and Pyogrio. The GDAL command-line tools are optional for inspecting inputs.

```sh
UV_CACHE_DIR="$PWD/pipeline/cache/uv" uv venv --python 3.12 pipeline/.venv
UV_CACHE_DIR="$PWD/pipeline/cache/uv" uv pip sync --python pipeline/.venv/bin/python pipeline/requirements.txt
pipeline/.venv/bin/python pipeline/fetch.py
pipeline/.venv/bin/python pipeline/build.py
pipeline/.venv/bin/python scripts/build-data --check
```

For an intentional footprint or area change, run `pipeline/.venv/bin/python pipeline/build.py --update-shares` and review the changes to `data/watches.yaml` and `pipeline/out/areas.json`. The builder checks the recorded computed shares on an ordinary rebuild. See [recipes.yaml](recipes.yaml) for the selected inputs and [downloads.yaml](downloads.yaml) for their URLs. Archive, API and extracted raster files stay under the ignored `pipeline/cache/` directory. The ArcGIS and iNaturalist queries can change if their providers revise or remove records. Retain the downloaded snapshot in the cache for repeated builds with identical inputs.

## Coverage and area

The coverage grid starts at 90° north and 180° west. It contains 720 rows and 1,440 columns of unsigned little-endian 32-bit integers. Each set bit refers to the matching registry footprint bit. The gzip archives use a fixed modification time. The builder rejects a mapped recipe with no cells or a repeated bit. Natural Earth land fractions use 8× supersampling in each dimension. The ocean-only recipes clear cells composed entirely of land and the south-pole edge row. The TopoJSON contains the 110 m and 50 m coastlines.

Raster area audits use native source pixels for computed shares. Geographic pixels and vector polygons are measured with a WGS 84 cylindrical equal-area projection. Forest and Nature use the area of selected land-cover classes, while their display masks apply a 25% coarse-cell cutoff. The Wetland recipe reports the GLWD proxy area in `out/areas.json`, weighting native pixels by wetland fractions above the 10% cutoff. The registry uses UNEP’s published Wetland Watch extent for the planet share. Pasture selects native 1 km² pixels scoring at least 50 out of 100. The display grid combines maximum resampling of the presence mask with forward projection of qualifying pixel centers and corners to retain pixels near the interrupted projection’s edges. Dam uses the area published for the version 1 inventory. Point recipes mark source locations and report sample counts.

The Cryosphere layer combines Natural Earth glaciated-area polygons with [the OSCAR/Surface station snapshot](inputs/cryosphere-stations-2026-12-07.csv), retrieved 2026-12-07. The WMO query returned 571 CryoNet and 199 contributing station records. The snapshot keeps records with coordinates and excludes documented closures and planned stations. It contains WIGOS IDs, network affiliations and coordinate pairs for 558 CryoNet and 197 contributing stations. Station cells add presence. The area measure uses the polygons. [WMO station query](https://oscar.wmo.int/surface/rest/api/search/station?programAffiliation=GCWCryoNet,GCWcontributing)

The pipeline writes the current-year Unwatched fractions, their masks and the SHA-256 fingerprints of `coverage.u32.gz` and `land.u8.gz` to [coverage.json](../data/coverage.json). See [the schema notes](../data/SCHEMA-NOTES.md) for the lifetime and mask rules. Refresh the coverage summary when an operating year, the census year or either grid changes.

Site files contain arrays of longitude and latitude pairs in decimal degrees. The grid uses the full source point set. A deterministic geographic sample of at most 10,000 points per file keeps the site overlays within the data budget. The range images use any presence in the four-by-four grid block for each output pixel.

Each entry’s footprint source, attribution and terms are in [watches.yaml](../data/watches.yaml). The Fishing layer is powered by Global Fishing Watch (2024, version 3.0, CC BY-NC 4.0). Forest and Nature derive from Copernicus Climate Change Service land cover via the Stanford Natural Capital Alliance. The mangrove raster contains Global Mangrove Watch data from Bunting and colleagues. The GLWD v2 proxy contains HydroSHEDS data from Lehner and colleagues. The coastal bathymetry proxy uses NOAA ETOPO 2022. The Plastic sites use Earthrise Media’s repository snapshot under CC BY-NC 4.0. The Quake footprint uses USGS catalogue epicentres for 1–6 December 2026 UTC. The registry is under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source terms apply to each footprint.

## Read-only scan and link checks

```sh
PYTHONDONTWRITEBYTECODE=1 pipeline/.venv/bin/python scripts/scan_domains.py --dry-run
PYTHONDONTWRITEBYTECODE=1 pipeline/.venv/bin/python scripts/scan_domains.py --ct-only
PYTHONDONTWRITEBYTECODE=1 pipeline/.venv/bin/python scripts/check_links.py --dry-run --output pipeline/cache/link-health.json
```

The scan uses `psql` to query crt.sh’s public guest database. A certificate-only run reports timings and candidate domains. In a normal run, a certificate error triggers DNS-over-HTTPS for the fixed noun list. DNS retries lookups once and succeeds with failures for at most 1% of names. The status records incomplete certificate suffixes even when fallback succeeds. A dry run reads existing state and prints prospective issues. The workflow caps the scan command at 21 minutes. If the command times out after certificate discovery, it retains the measured suffix results in the failed status.

The weekly workflow checks site, map, data and source URLs and preserves previous failures as an Actions artifact. Success, a known bot block or a registry URL change resets a URL’s consecutive failures. A scheduled bot push has yet to be observed in this repository. [GitHub Actions schedule documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
