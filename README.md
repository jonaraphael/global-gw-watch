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
| `npm run screenshots` | Saves nine desktop, tablet and phone review screenshots to `.artifacts/round-2/` |
| `python3 scripts/build-data --check` | Validates the real census without writing |
| `python3 scripts/build-data` | Writes `public/data/registry.json` and `public/feed.xml` |

The Vite build reads the census in `data/` and copies the pipeline assets from `public/data/` into a staging directory. The build requires the real census and coverage files by default. Set `GLOBALWATCH_FIXTURES=1` to use the synthetic census and coverage under `tests/fixtures/`. The map labels that mode as fixture data.

## Add a Watch

1. Confirm the name, environmental subject and public artifact against [SPEC section 4](SPEC.md#4-inclusion-rules).
2. Add an entry to `data/watches.yaml` using [SPEC section 14](SPEC.md#14-data-files). Give it a stable id. Assign an unused bit from 0 to 31 to a mapped footprint. Use `kind: none` and `bit: null` for an entry without a map.
3. List the sources for displayed fields in `sources`. Use comma-separated field paths, such as `launched, operators, audit.resolution`, in `supports`. Cite taglines, footprints, shares and site inventories in their own source fields. Use `operators[].short` for searchable acronyms and `audit.site_count` for a published count with a unit and source. Use `data-deficient` for entries with unresolved displayed facts. Optional taglines, domain shares and inapplicable resolution fields may be absent.
4. Link both sides of a rename. The successor enters the map timeline in the handoff year. Its card can record an earlier public preview. For a launch in the prior calendar year that still falls within 12 months of the build, give its sourced date in `launched_on` as well as its year in `launched`. Load a deep link at two distinct points before adding it.
5. Add a confirmed change to `data/changelog.yaml`. Run the validator and tests.

[The pipeline README](pipeline/README.md) gives the commands for rebuilding coverage, the land mask, site points and range thumbnails. Run the pipeline when a mapped footprint changes.

## Hosting

GitHub Pages builds with `BASE_PATH=/global-gw-watch/`. The public address is `https://jonaraphael.com/globalwatch/`. The native build’s shell loads its assets from the native path and redirects browser navigation to the public address.

The homepage sync copies only the shell. The Atom feed is served at `https://jonaraphael.com/global-gw-watch/feed.xml`. Its ID and self link use that address. Item links open cards on the public site.

The homepage sync checks the published shell before replacing the copy. [Sync script](hosting/sync-globalwatch.py) · [Workflow](hosting/sync-globalwatch.yml)

## Deviations

- The touch layout starts below 1024 px. The globe takes half the viewport at those widths and compacts further on short screens after a probe to reveal its result.
- Undated Watches can be soloed in a current reference view. The timeline excludes them until a launch year is sourced. Low-zoom solo views widen isolated cells for display. Probe results continue to use the original grid.
- Unclaimed uses the census and the domains recorded by the scheduled scan. It does not perform live DNS lookups. New generator nouns need a plural or mass form in `data/fixtures/noun-forms.json`.
- The round 2 grid still puts more than half of covered cells in density step 1. The display raises the contrast of that step against land and ocean.
- Live round 2 deployment, Pages verification and the first public sighting submission are handled by the publisher.
- Drag performance has not been measured on the 2020 laptop named in the spec.
- The grid and validator support 32 mapped Watches. The spec calls for a second file on the 33rd Watch and gives no filename or bit-index scheme for that file.

The code uses the MIT license. Registry data uses CC BY 4.0. The Method section lists the footprint source licenses. Natural Earth country and marine polygons support offline place names. [Country polygons](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) · [Marine polygons](https://www.naturalearthdata.com/downloads/10m-physical-vectors/)
