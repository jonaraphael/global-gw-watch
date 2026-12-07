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

A launch is the year of the earliest dated public artifact under the Watch’s name. Use `launched_on` when the full date is sourced. A public preview or dataset normally qualifies. A grant or an announcement of future work does not. The successor in a rename launches in the handoff year. A dated earlier preview goes in `preview_on` as `YYYY-MM` or `YYYY-MM-DD`.

A community project with one creator qualifies on the same terms as an institutional project when it publishes a collection of environmental records or a record-producing tool. A title, empty collection or domain registration alone does not qualify. Operator roles are `lead`, `partner`, `funder` and `founder`. Founders appear under Founded by. Individual projects are credited as Independent developer with `independent: true`. The operator ranking omits these projects and founders. Headquarters pins use published institutional offices.

An optional `display_name` distinguishes independent efforts with the same published `name`. The census inclusion test uses the published name.

Newly described is checked against `status_checked`. A Watch with incomplete displayed facts is data-deficient unless archival evidence establishes Extinct. For an extinct Watch, the archive may leave cadence, access or recent data unverified. A suspended service reaches Dormant when its latest data exceeds both twice its stated cadence and 24 months. Publication dates and observation dates appear separately when the cited sources distinguish them. A report or point footprint can have no spatial resolution. Site counts identify the published dataset or the subset represented on the map.

## Service and coverage

`service` defaults to `{state: "operating", since: null, note: null, source: null}`. Paused and planned service records require an HTTP(S) source. A pause requires a `YYYY-MM` start date. Global Water Watch’s September 2026 records predate its November pause, so its archive remains available in earlier map years. SPEC 8.3’s 24-month Dormant threshold places a recent pause in Data deficient. The service note gives the confirmed operating history.

The timeline and coverage include a Watch from its launch year through its sourced end year. The successor alone counts in a rename year. An extinct Watch with a verified observation or artifact but no sourced end can carry `last_verified: {year, source, note}`. It counts through that year, and the timeline and card label the date “Last verified”. A pause excludes the Watch starting with the year in `service.since`. Planned programmes and the registry’s own card stay outside operating counts. A planned programme remains in the census with `footprint.kind: none`, `footprint.fidelity: planned` and `footprint.bit: null`. Its stated scope is described on the record. Bit 17 is retired from the observation grid.

`footprint.fidelity` is `data`, `proxy` or `planned`. It defaults to `data` for a mapped entry and to null for a no-map entry. `footprint.vintage` identifies the observation period, source inventory or published scope that the layer represents. Its source is `footprint.source`. The map uses a fixed footprint snapshot across the Watch’s lifetime.

`audit.planet_share.basis` and `audit.domain_share.basis` are optional single-line explanations of each area or domain denominator, units, selection rule and source vintage. They inherit the share’s source URL. Older records without a basis emit null. The area audit uses native source pixels for raster footprints. The globe uses a 0.25° display grid.

An optional `cadence_basis` defaults to `observed`. Use `announced` when a source describes a plan for publication or service updates. An optional `series` list gives each product’s `label`, `cadence`, `latest_data` and `source` when a Watch publishes several series. Mangrove keeps the annual extent series in the top-level cadence and the audit’s latest data. Its series list also includes monthly loss alerts.

`links.map` stores each verified viewer destination. The registry builder emits `viewer_url` from this field for a mapped Watch without a verified coordinate link. The probe uses “Open map” for `viewer_url`, “Open here” for a coordinate link, and “Visit” for the main site. A coordinate template still requires two verified points.

`data/coverage.json` is generated by the geospatial pipeline. The registry exposes its `year`, `grid_sha256` of the shipped gzip file, and `unwatched` figures for census and tests. Both `all` and `data_only` give the unsigned integer `mask` used to compute their `earth`, `land` and `ocean` shares. Both exclude global and whole-realm masks and any footprint with a planet share of at least 99%. The data-only figure also excludes proxy layers. The census build validates each mask against the shared operating rule and checks the fingerprint against the grid. The browser calculates its legend from the grid and the mask it renders. Both calculations weight cells by cosine latitude and apportion mixed cells using Natural Earth land fractions.

## Discovery

The daily scan searches crt.sh’s public certificate database for matching names across the ten configured TLDs. It checks certificate controls and supplements the results with DNS lookups for the configured nouns and suffixes when a certificate query or control fails. DNS retries failed requests once. Both `scan/status.json` and `registry.scan` expose `ct_incomplete`, a list of suffixes such as `[".com"]`. An empty list records complete certificate coverage for the configured search. A successful DNS fallback can yield `ok: true` with an incomplete certificate search. A DNS-only run leaves every configured suffix incomplete. See the measured queries in [the census log](census-log.md).
