# Data and frontend integration

The registry uses the keys in SPEC section 14. The coverage builder emits point files as arrays of `[longitude, latitude]` and the main TopoJSON as a topology with `land110` and `land50` objects.

## Verified URL encoder for implementer B

Global Forest Watch redirects to Global Nature Watch and preserves the map state. Both maps accepted a plain JSON input during browser testing and canonicalized it to a base64 query parameter. Use the canonical form for the shared `nature-map` encoder.

```ts
const url = new URL(base);
url.searchParams.set('map', btoa(JSON.stringify({ center: { lat, lng: lon }, zoom })));
return url.toString();
```

Use map URLs `https://www.globalforestwatch.org/map/` and `https://globalnaturewatch.org/map/`. Use zoom 9. Both produced viewport tiles covering New York and Singapore during the tests documented in [census-log.md](census-log.md). The frontend and both registry entries use the shared encoder. The canonical encoded URLs were checked again at both test points.

## Census conventions

A launch dates the first public operating artifact under the Watch’s name. Use `launched_on` for a confirmed launch date. When a publisher identifies an earlier release as a preview, record it in `preview_on` as `YYYY-MM` or `YYYY-MM-DD`. A named research project with a public output may use the first dated evidence of the work as its launch year. The successor in a rename launches in the handoff year.

A community project with one creator qualifies on the same terms as an institutional project when it publishes a collection of environmental records or a record-producing tool. A title, empty collection or domain registration alone does not qualify. Operator roles are `lead`, `partner`, `funder` and `founder`. Founders appear under Founded by. Individual projects are credited as Independent developer with `independent: true`. The operator ranking omits these projects and founders. Headquarters pins use published institutional offices.

An optional `display_name` distinguishes independent efforts with the same published `name`. The census inclusion test uses the published name. The canonical name uses spaces between words. The name-evidence quote preserves any hyphens or underscores used in the source title.

Newly described is checked against `status_checked`. A Watch with incomplete displayed facts is data-deficient unless archival evidence establishes Extinct. For an extinct Watch, the archive may leave cadence, access or recent data unverified. Extant and Dormant use the public update date in `audit.last_release` when present, with `audit.latest_data` as the fallback. A release uses `YYYY-MM` and an absolute HTTP(S) URL in `audit.last_release_source`. An inventory can carry a release date alone when its records have no common observation cutoff. The December 2026 review used the 24-month window for an announced or irregular cadence. A report or point footprint can have no spatial resolution. Site counts identify the published dataset or the subset represented on the map.

## Service and coverage

`service` defaults to `{state: "operating", since: null, note: null, source: null}`. Paused and planned service records require an HTTP(S) source. A pause requires a `YYYY-MM` start date. The archived Global Water Watch footprint remains available in earlier map years. Its November 2026 preservation release includes observations through October 2026. SPEC 8.3’s 24-month Dormant threshold places a recent pause in Data deficient. The service note gives the confirmed operating history.

The timeline and coverage include a Watch from its launch year through its sourced end year. The successor alone counts in a rename year. Operation in the reviewed census year requires a dated observation, release or documented activity of the named Watch in that year or the preceding calendar year. When dated evidence stops, any Watch without a sourced end can carry `last_verified: {year, source, note}`, including a data-deficient or dormant record. It counts through that year, and the timeline and card label the date “Last verified”. A pause excludes the Watch starting with the year in `service.since`. Planned programmes and the registry’s own card stay outside operating counts. A planned programme remains in the census with `footprint.kind: none`, `footprint.fidelity: planned` and `footprint.bit: null`. Its stated scope is described on the record. Bit 17 is retired from the observation grid.

`footprint.fidelity` is `data`, `proxy` or `planned`. It defaults to `data` for a mapped entry and to null for a no-map entry. `footprint.vintage` identifies the observation period, source inventory or published scope that the layer represents. Its source is `footprint.source`. A footprint built from multiple datasets lists each one in `footprint.sources` with its `name`, `url` and `license`. The list includes the primary footprint source and supplies the attribution links for Method. The map uses a fixed footprint snapshot across the Watch’s lifetime.

`audit.planet_share.basis` and `audit.domain_share.basis` are optional single-line explanations of each area or domain denominator, units, selection rule and source vintage. They inherit the share’s source URL. Older records without a basis emit null. Each qualifying native raster pixel marks every 0.25° display cell it overlaps. The per-layer pixel conditions are in [the footprint recipes](../pipeline/README.md#coverage-and-area). A display cell records presence. Planet share measures area from the source product or its published extent.

An optional `cadence_basis` defaults to `observed`. Use `announced` when a source describes a plan for publication or service updates. An optional `series` list gives each product’s `label`, `cadence`, `latest_data` and `source` when a Watch publishes several series. Use short noun phrases for labels in card headers. Mangrove keeps the annual extent series in the top-level cadence and the audit’s latest data. Its header series are “Extent” and “Loss alerts”.

`links.map` stores each verified viewer destination. The registry builder emits `viewer_url` from this field for a mapped Watch without a verified coordinate link. The probe uses “Open map” for `viewer_url`, “Open here” for a coordinate link, and “Visit” for the main site. A coordinate template still requires two verified points.

`data/coverage.json` is generated by the geospatial pipeline. The registry exposes its `year`, the `grid_sha256` and `land_sha256` fingerprints of the shipped gzip files, the `grid_raw_sha256` and `land_raw_sha256` fingerprints of the decompressed bytes, and the `unwatched` figures. The browser compares the raw fingerprints before drawing. `coverage.rule` supplies the cell inclusion sentence for Method and the Unwatched legend. Both `all` and `data_only` give the unsigned integer `mask` used to compute their `earth`, `land` and `ocean` shares. Both exclude blanket footprints, including any footprint with a planet share of at least 99%. All footprints includes eligible whole-realm proxies. Data-derived only includes footprints with data fidelity. Each mask also records `count_one_share`, the fraction of covered cells with exactly one contributing Watch, and `largest_sole_contributor` with its ID and share of Earth’s cell-weighted area, or null if no Watch covers a cell alone. `coverage.no_footprint_operating` counts operating Watches whose footprint kind is `none`. Each mask repeats the coverage-wide count. The census build verifies the year, masks, all four fingerprints and the count, and recomputes the fractions and sole contribution from the shipped grids within 1e-6. The browser calculates its legend from the grid and the mask it renders. Both calculations weight cells by cosine latitude and apportion mixed cells using Natural Earth land fractions.

## Discovery

The daily scan searches crt.sh’s public certificate database for matching names across the ten configured TLDs. It checks certificate controls and supplements the results with DNS lookups for the configured nouns and suffixes when a certificate query or control fails. DNS retries failed requests once. Both `scan/status.json` and `registry.scan` expose `ct_incomplete`, a list of suffixes such as `[".com"]`. An empty list records complete certificate coverage for the configured search. A successful DNS fallback can yield `ok: true` with an incomplete certificate search. A DNS-only run leaves every configured suffix incomplete. See the measured queries in [the census log](census-log.md).


`data/census.json` defines the reviewed `census_year` and `census_checked` date. A Watch operating that year must include `evidence: {date, source, note}` dated on or after 1 January of the previous year and on or before `census_checked`. Use YYYY-MM-DD or YYYY-MM for sources dated to the month. The date refers to a public observation, release, report or documented operation. Keep release status separate from evidence of other activity. The launch year may be null when there is no verified operating date.

Each strict record, including the registry card, has `name_evidence: {url, quote, kind}`. Use a title, heading, logo, about-page nameplate or named document. A generic sentence-case heading or a descriptive mention in prose is insufficient by itself. The same name and operator cannot occur in more than one of the three census tiers. Candidate rule (b) applies to recognizable Watch brands, including compounds such as CoralWatch and CropWatch. Rule (a) applies to other global monitoring efforts, including descriptive page labels.

`data/scan/seen.json` maps domains to `{first_seen, disposition}`. Use `watch:<id>` for a strict record, `candidate:<id>` for a candidate, or `alias:<id>` for a verified alternate host of either. Use `excluded:<reason>` with a lower-case reason slug, `parked` for a parking page, `unreachable` when no usable site could be opened, or `pending:<issue number>` when a filed sighting awaits review. The build validates local reference targets and the issue-number format offline. `registry.scan.ledger` counts each disposition; `registry.scan.limits` describes the discovery limits.
