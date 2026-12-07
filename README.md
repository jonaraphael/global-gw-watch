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
| `npm test` | Vitest units, census validation and Atom tests |
| `npm run typecheck` | TypeScript checks |
| `npm run build` | Validates data and writes the static site to `dist/` |
| `npm run e2e` | Builds and tests the site in Chromium through Vite preview |
| `npm run screenshots` | Saves five review screenshots to `.artifacts/round-1/` |
| `python3 scripts/build-data --check` | Validates the real census without writing |
| `python3 scripts/build-data` | Writes `public/data/registry.json` and `public/feed.xml` |

The Vite build reads the census in `data/` and copies the pipeline assets from `public/data/` into a staging directory. The build requires the real census and coverage files by default. Set `GLOBALWATCH_FIXTURES=1` to use the synthetic census and coverage under `tests/fixtures/`. The map labels that mode as fixture data.

## Add a Watch

1. Confirm the name, environmental subject and public artifact against [SPEC section 4](SPEC.md#4-inclusion-rules).
2. Add an entry to `data/watches.yaml` using [SPEC section 14](SPEC.md#14-data-files). Give it a stable id. Assign an unused bit from 0 to 31 to a mapped footprint. Use `kind: none` and `bit: null` for an entry without a map.
3. List the sources for displayed fields in `sources`. Use comma-separated field paths, such as `launched, operators, audit.resolution`, in `supports`. Cite the tagline, footprint and area in their own source fields. Leave unresolved facts null where the schema permits it and apply the status rules.
4. Link both sides of a rename and give the predecessor’s end and successor’s launch the same year. Load a deep link at two distinct points before adding it.
5. Add a confirmed change to `data/changelog.yaml`. Run the validator and tests.

[The pipeline README](pipeline/README.md) gives the commands for rebuilding coverage, the land mask, site points and range thumbnails. Run the pipeline when a mapped footprint changes.

## Hosting

GitHub Pages builds with `BASE_PATH=/global-gw-watch/`. The public address is `https://jonaraphael.com/globalwatch/`. The native build’s shell loads its assets from the native path and redirects browser navigation to the public address.

[The sync script](hosting/sync-globalwatch.py) and [workflow](hosting/sync-globalwatch.yml) are drafts for the homepage repository. The script checks the published shell before replacing the homepage copy.

## Deviations

- Live deployment, HTTPS and Pages checks are outside this round’s publishing scope.
- Drag performance has not been measured on the 2020 laptop named in the spec.
- The grid and validator support 32 mapped Watches. The spec calls for a second file on the 33rd Watch and gives no filename or bit-index scheme for that file.

The code uses the MIT license. Registry data uses CC BY 4.0. The Method section lists the footprint source licenses. Natural Earth country and marine polygons support offline place names. [Country polygons](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) · [Marine polygons](https://www.naturalearthdata.com/downloads/10m-physical-vectors/)
