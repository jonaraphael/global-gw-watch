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

The coverage grid starts at 90° north and 180° west. It contains 720 rows and 1,440 columns of unsigned little-endian 32-bit integers. Each set bit refers to the matching registry footprint bit. The gzip archives use a fixed modification time. The builder rejects a mapped recipe with no cells or a repeated bit. Natural Earth land fractions use 8× supersampling in each dimension. The land and ocean proxy masks use polygon intersections. The TopoJSON contains the 110m and 50m coastlines.

The raster recipes check positive source pixels or selected class values. Geographic pixels contribute their area in a WGS 84 cylindrical equal-area projection. The pasture data already uses an equal-area projection. Its estimate weights physical source pixels by the published potential livestock land fraction. Natural Earth and source vector areas use the same cylindrical equal-area projection. The mining and wetland cards use published area figures. The point-only recipes have zero area and set cells using each source point’s location.

Site files contain arrays of longitude and latitude pairs in decimal degrees. The grid uses the full source point set. A deterministic geographic sample of at most 10,000 points per file keeps the site overlays within the data budget. The range images use any presence in the four-by-four grid block for each output pixel.

Each entry’s footprint source, attribution and terms are in [watches.yaml](../data/watches.yaml). The mangrove raster contains Global Mangrove Watch data from Bunting and colleagues. The GLWD v2 proxy contains HydroSHEDS data from Lehner and colleagues. The mining footprint bit uses the Global-scale mining polygons dataset by Maus and colleagues under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The registry is under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source terms apply to each footprint.

## Read-only scan and link checks

```sh
PYTHONDONTWRITEBYTECODE=1 pipeline/.venv/bin/python scripts/scan_domains.py --dry-run
PYTHONDONTWRITEBYTECODE=1 pipeline/.venv/bin/python scripts/check_links.py --dry-run --output pipeline/cache/link-health.json
```

The scan tries the certificate search, then falls back to DNS over HTTPS when the certificate query fails. It prints prospective issues during a dry run. The weekly workflow preserves previous failures as an Actions artifact and resets a URL’s count on success or when the registry URL changes. GitHub documents the 60-day inactivity rule for public schedules. A scheduled bot push has yet to be observed in this repository. [GitHub Actions schedule documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).
