# Global * Watch

Global * Watch is a map and registry of environmental monitoring efforts named “Global <noun> Watch”. The map shows where their footprints overlap, which Watches were active in a selected year, and which Watches can open the selected coordinates in their own maps.

## Development

Use Node.js 20 or newer and Python 3.12.

```sh
npm ci
python3 -m pip install PyYAML==6.0.3
npx playwright install chromium
npm run dev
```

| Command | Result |
| --- | --- |
| `npm test` | Vitest units, census validation and scanner tests |
| `npm run typecheck` | TypeScript checks |
| `npm run build` | Validates data and writes the static site to `dist/` |
| `npm run e2e` | Builds and tests the site in Chromium through Vite preview |
| `npm run screenshots` | Saves round 8 desktop and 320 px phone review screenshots to `.artifacts/round-8/` |
| `npm run perf` | Measures drag frame intervals in Chromium and saves raw samples to `.artifacts/round-7/drag-performance.json` |
| `python3 scripts/build-data --check` | Validates the real census without writing |
| `python3 scripts/build-data` | Writes `public/data/registry.json` |

The Vite build reads the census in `data/` and copies the pipeline assets from `public/data/` into a staging directory. The build requires the real census and coverage files by default. Set `GLOBALWATCH_FIXTURES=1` to use the synthetic census and coverage under `tests/fixtures/`. The map labels that mode as fixture data.

The Pages build runs type checks, unit tests and the Chromium suite against the staged `dist/` at its deployment base path before uploading the artifact.

`data/census.json` sets the reviewed year and date. Advance the year after reviewing dated evidence for each operating Watch.

Run `npm run perf` on a machine with hardware-accelerated Chromium. It uses ANGLE Metal on macOS and records the WebGL renderer, browser version and frame intervals during three-second drags at 1440 × 900. Each projection runs at 1× zoom and at 3× zoom with site points, using CDP CPU throttles of 1×, 4× and 6×. The table reports achieved frame rate, median and 95th-percentile frame times, and the share over 16.7 ms.

## Add a Watch

1. Confirm the name, environmental subject and public artifact against [SPEC section 4](SPEC.md#4-inclusion-rules).
2. Add an entry to `data/watches.yaml` using [SPEC section 14](SPEC.md#14-data-files). Give it a stable id. Assign an unused bit from 0 to 31 to a mapped footprint. Use `kind: none` and `bit: null` for an entry without a map.
3. Record the publisher’s name in `name_evidence` with its source, quote and kind. Add a date and source in `evidence` for each Watch counted in the census year. List other sources in `sources` using comma-separated field paths, such as `launched, operators, audit.resolution`, in `supports`. Cite taglines, footprints, shares and site inventories in their own source fields. Use `operators[].short` for searchable acronyms and `audit.site_count` for a published count with a unit and source. Use `data-deficient` for entries with unresolved displayed facts. Optional taglines, domain shares and inapplicable resolution fields may be absent.
4. Link both sides of a rename and use the handoff year for the successor’s launch. Record an earlier public preview in `preview_on`. Give the sourced launch date in `launched_on` when it is available. The validator measures the age of a newly described Watch at its `status_checked` date. Load a deep link at two distinct points before adding it.
5. Add a confirmed change to `data/changelog.yaml`. Run the validator and tests.

[The pipeline README](pipeline/README.md) gives the commands for rebuilding coverage, the land mask, site points and range thumbnails. Run the pipeline when a mapped footprint changes.

## Hosting

GitHub Pages builds with `BASE_PATH=/global-gw-watch/`. The public address is `https://jonaraphael.com/globalwatch/`. The native build’s shell loads its assets from the native path and redirects browser navigation to the public address.

The homepage sync copies the shell unchanged. The build keeps `assets/app.js` and `assets/app.css` at fixed paths and adds content-hash queries. The app uses a build fingerprint for data requests. Pages runs the type check and unit suites before uploading the artifact. CI runs the browser suite on pull requests and pushes to `main`.

The homepage sync checks the published shell before replacing the copy. [Sync script](hosting/sync-globalwatch.py) · [Workflow](hosting/sync-globalwatch.yml)

## Deviations

- The touch layout starts below 1024 px. The globe takes half the viewport when a probe opens. The visitor can expand the sheet for more reading space.
- Undated Watches can be soloed in the census year as a reference view. The timeline excludes them until a launch year is sourced. Low-zoom solo views widen isolated cells for display. Probe results continue to use the original grid.
- Unclaimed uses the census and the domains recorded by the scheduled scan. It does not perform live DNS lookups. New generator nouns need a plural or mass form in `data/fixtures/noun-forms.json`.
- The round 2 grid still puts more than half of covered cells in density step 1. The display raises the contrast of that step against land and ocean.
- Live round 2 deployment, Pages verification and the first public sighting submission are handled by the publisher.
- The round 6 drag measurements use an Apple M5 Pro MacBook Pro with Chromium CPU throttling. The 2020 laptop check in the spec is pending.
- The grid and validator support 32 mapped Watches. The spec calls for a second file on the 33rd Watch and gives no filename or bit-index scheme for that file.

The code uses the MIT license. Registry data uses CC BY 4.0. The Method section lists the footprint source licenses. Natural Earth country and marine polygons support offline place names. [Country polygons](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) · [Marine polygons](https://www.naturalearthdata.com/downloads/10m-physical-vectors/)
