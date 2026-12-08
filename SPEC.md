# Global * Watch: build spec

Audience: the agent building the site. Owner: Jona Raphael (personal project). Repo: `jonaraphael/global-gw-watch`, public, default branch `main`. Written 2026-12-07.

## 1. Product

Global * Watch is a public single-page site that tracks every environmental monitoring effort named in the pattern "Global <noun> Watch": Global Fishing Watch, Global Mangrove Watch, Global Wetland Watch and the rest. The `*` is a wildcard. The site is a monitoring platform whose subject is monitoring platforms, and it plays that genre straight: dark globe, layer panel, time slider, methodology page.

Purposes, in priority order:

1. **Reference.** One place that lists each Watch, what it monitors, who runs it, where its data covers, and a link to it.
2. **Switchboard.** Pick a point on the globe and open that same point on each Watch's own map.
3. **Joke.** Delivered deadpan, through form and data, with no winking copy.

Live address: `https://jonaraphael.com/globalwatch/`, served by GitHub Pages.

## 2. Decisions already made

| Topic | Decision |
|---|---|
| Brand | `Global * Watch`. It replaces "Global GW Watch" everywhere. |
| Layout | Direction A: [wireframes/index.html](wireframes/index.html), section A. Where the wireframe and this spec differ, this spec wins. |
| Scope | Environmental subjects only. |
| Ownership | Personal project, byline Jona Raphael. No SkyTruth branding. |
| Hosting | GitHub Pages, public address `jonaraphael.com/globalwatch`. |
| Alerts | No visitor sign-up and no public feed (owner decision, 2026-12-07). A daily scan for new `global*watch.*` domains feeds the owner's review queue. |
| Watches to watch for | In the first release: a section for efforts that fit the pattern in substance and lack the name. |
| Unclaimed nouns | In the first release, as the last section on the page. |
| Tracking | No analytics, cookies or third-party requests at runtime. |

## 3. Voice and content rules

- Copy is deadpan and plain. The site never signals that it is joking.
- Jokes target the naming pattern and the conventions of the genre. No line targets an organization's competence, funding or staff.
- Every fact shown on the site has a source URL in the data files. A field without a source renders as "Unverified" and its entry carries the status `data-deficient`.
- Taglines are quoted verbatim from each Watch's own site, with the source URL.
- Placeholder numbers never ship. The wireframe's counts, bar lengths and the Mekong Delta result list are illustrations.
- Site copy and repo docs follow the owner's writing rules in `~/.claude/CLAUDE.md`.

## 4. Inclusion rules

### 4.1 Strict tier: registry and globe

An entry qualifies when all three hold:

1. **Name.** It matches `^Global .+ Watch$`, case-insensitive. The noun phrase may be several words.
2. **Subject.** It is environmental: the physical or living planet, or direct human pressure on it (fishing, forests, water, ice, air, energy siting, pollution, mining, land use).
3. **Evidence.** It is or was a public effort with an artifact: a platform, program, dataset or recurring report, reachable at a live or archived URL.

Efforts that ended or were renamed stay in the registry with the matching status.

### 4.2 Out of scope

Names that match the pattern with a non-environmental subject go in `data/excluded.yaml` and appear by name, with one line each, in the Method section. Wristwatch retailers are dropped without listing.

### 4.3 Watches to watch for

`data/candidates.yaml` holds efforts with the substance and without the name. An effort qualifies under either rule:

- **(a) Global, unnamed.** A global-scope environmental monitoring effort whose name lacks the pattern.
- **(b) Named, not global.** An effort named "<noun> Watch" that is regional or omits "Global".

Each candidate gets a proposed `Global * Watch` name.

## 5. Seed census

13 strict entries were confirmed to exist by web search on 2026-12-07, and 1 more comes from memory. Every field below is a lead to verify in milestone 1, and none ships without a source.

| id | Name | Run by (lead) | Form | Footprint lead | Notes |
|---|---|---|---|---|---|
| `fishing` | Global Fishing Watch | Global Fishing Watch; founded by Oceana, SkyTruth and Google | platform | ocean; AIS fishing effort | |
| `forest` | Global Forest Watch | World Resources Institute | platform | tree cover and loss | Renamed Global Nature Watch per a WRI release dated 2026-09-21 |
| `nature` | Global Nature Watch | WRI, Land & Carbon Lab | platform | land ecosystems | Sources disagree on first launch: 2025 or 2026 |
| `mangrove` | Global Mangrove Watch | consortium; verify members | platform, dataset | mangrove extent polygons | |
| `water` | Global Water Watch | Deltares, WRI, WWF; verify | platform | reservoir points | |
| `wetland` | Global Wetland Watch | DHI, UNEP, Google.org | platform | wetland extent, 10 m | Preview April 2026, full launch December 2026 |
| `plastic` | Global Plastic Watch | Minderoo Foundation | platform | waste sites in 25 countries at launch | Launched May 2022; check whether it is still online |
| `renewables` | Global Renewables Watch | Microsoft, Planet, The Nature Conservancy | platform, dataset | solar and wind installations | Announced September 2022; dataset paper 2025 |
| `pasture` | Global Pasture Watch | Land & Carbon Lab consortium | datasets | grassland maps, 30 m, 2000–2022 | |
| `dam` | Global Dam Watch | consortium led by McGill, King's College London, Tübingen, WWF, JRC | database | 41,145 barrier points, 35,295 reservoir polygons (v1.0, CC BY 4.0) | |
| `seagrass` | Global Seagrass Watch | DLR | research project | seagrass maps | Only evidence so far is a FOSS4G 2021 talk |
| `atmosphere` | Global Atmosphere Watch | WMO | station network | global; about 540 stations | Formed 1989 |
| `cryosphere` | Global Cryosphere Watch | WMO | program | cryosphere; CryoNet stations | |
| `cooling` | Global Cooling Watch | UNEP | report | none | From memory, unconfirmed |

**Searched and not found:** Global Mining Watch, Global Methane Watch.

**Out-of-scope leads**, all from memory: Global Trade Watch (Public Citizen), Global Health Watch (People's Health Movement), Global Information Society Watch (APC), Global Economy Watch (PwC).

**Candidate leads.** Kelpwatch and Seagrass-Watch were confirmed by search; the rest come from memory.

| Current name | Run by (lead) | Rule | Proposed name |
|---|---|---|---|
| Kelpwatch | The Nature Conservancy and partners | a | Global Kelp Watch |
| Seagrass-Watch | Seagrass-Watch (since 1998) | b | Global Seagrass Watch, already taken by the DLR project |
| Methane Watch | Kayrros, ESA | b | Global Methane Watch |
| Amazon Mining Watch | verify | b | Global Mining Watch |
| Climate Watch | WRI | b | Global Climate Watch |
| Ocean Watch | WRI | b | Global Ocean Watch |
| Resource Watch | WRI | b | Global Resource Watch |
| Coral Reef Watch | NOAA | b | Global Coral Reef Watch |
| Climate TRACE | Climate TRACE coalition | a | Global Emissions Watch |
| Global Energy Monitor | Global Energy Monitor | a | Global Energy Watch |
| Allen Coral Atlas | verify | a | Global Coral Watch |
| Marine Sand Watch | UNEP/GRID-Geneva | b | Global Sand Watch |
| Global Surface Water Explorer | European Commission JRC | a | Global Surface Water Watch |
| FIRMS | NASA | a | Global Fire Watch |
| Methane Alert and Response System | UNEP IMEO | a | Global Methane Watch |

**Source leads from this session:**

- Forest → Nature rename: https://www.wri.org/news/release-global-forest-watch-becomes-global-nature-watch-expanding-cover-more-land-ecosystems
- Wetland: https://eo.dhigroup.com/news-room/global-wetland-watch-platform/
- Water (WRI listing): https://www.wri.org/data/data-platforms
- Renewables: https://news.microsoft.com/2022/09/22/microsoft-planet-and-the-nature-conservancy-launch-the-global-renewables-watch/
- Pasture: https://developers.google.com/earth-engine/datasets/publisher/global-pasture-watch
- Dam: https://www.worldwildlife.org/press-releases/new-database-provides-world-s-most-comprehensive-data-on-river-barriers-and-reservoirs
- Plastic: https://www.euronews.com/green/2022/05/09/the-world-s-plastic-waste-has-been-mapped-from-space-for-the-first-time-ever
- Seagrass (DLR): https://callforpapers.2021.foss4g.org/foss4g2021/talk/9P8PG8/
- Cryosphere: https://wmo.int/global-cryosphere-watch
- Atmosphere stations: https://community.wmo.int/node/35938
- Kelpwatch: https://www.nature.org/en-us/newsroom/kelpwatch-expansion/
- Seagrass-Watch: https://www.seagrasswatch.org/seagrasswatch/
- Methane Watch: https://business.esa.int/projects/methane-watch

## 6. Page structure

One page. Sections in this order, each with an anchor:

1. **Globe** `#map`: the first viewport (section 7).
2. **Registry** `#registry`: one card per strict entry (section 8).
3. **Watches to watch for** `#candidates` (section 9).
4. **State of the Watches** `#state`: charts (section 10).
5. **Method** `#method` (section 13).
6. **About** `#about` (section 13).
7. **Unclaimed** `#unclaimed`: the noun generator (section 12).

Top nav, left to right: wordmark, Map, Registry, To watch for, State, Method, a search field. The search field filters Watches by name, noun and operator; Enter jumps to the first matching card.

Wordmark: `GLOBAL * WATCH`, weight 800, with the asterisk in the accent color. In the hero state the asterisk cycles through the registry's nouns ("Global Fishing Watch", "Global Mangrove Watch") and settles back on `*`. `<title>` is `Global * Watch`.

## 7. Globe view

### 7.1 Layout

Desktop, 1024 px and wider, per wireframe A:

- Nav bar, 56 px.
- Layer panel on the left, 280 px.
- Globe in the center.
- Probe drawer on the right, 300 px. Before the first probe it shows two lines: "The registry lists N environmental monitoring efforts named Global * Watch." and "Pick a point on the globe to see which ones cover it." On phones the map hint reads "Tap the globe to see who's watching". While the map has keyboard focus at 768 px and wider, a hint at the top left of the map lists the arrow, plus/minus and Enter keys.
- Time bar along the bottom, 88 px, to the right of the layer panel.

The five regions fill the first viewport, and the page scrolls below it.

### 7.2 Globe

- Orthographic projection. Drag rotates, wheel or pinch zooms from 1× to 8×, double-click zooms in.
- The globe rotates at 2° per second until the first interaction (drag, zoom, probe, keyboard or any control that changes the view), with no time limit and no URL writes while it turns. With `prefers-reduced-motion` it stays still.
- The basemap is drawn in-app: land tint, ocean tint, coastlines, a 30° graticule. No tile server, no API key.
- Coverage is drawn from the coverage grid (section 15) at 0.25°. Cells stay visibly square at high zoom, which matches the stated precision.

### 7.3 Layers

- One row per strict entry, grouped by realm: Ocean & coast, Land, Freshwater, Air & ice, No map.
- A row holds a toggle, the noun, a status dot, an "approx." tag when the footprint is a proxy, and an info button that scrolls to the registry card.
- Hovering a row previews that Watch's footprint in the accent color. An "only" control on hover solos it.
- "Watch density" at the top switches every layer on.
- The panel header reads "M of N shown" (M layers drawing out of N selected). A selected layer that does not draw states why under its name: not yet launched, renamed YEAR, paused YEAR, planned, last verified YEAR, or blanket.
- Below the groups: "Watchers", "The Unwatched", and "Include blanket Watches (n)".
- Entries in "No map" have no toggle and link to their card.

### 7.4 Density

The globe always shows one quantity: the count of enabled, alive Watches covering each cell, on a six-step viridis ramp (1, 2, 3, 4, 5, 6+) chosen by the owner for legibility on the dark globe. The legend reads "Watches per cell" and starts with an outlined swatch for 0.

A **blanket Watch** has a planet share of 0.99 or more; Global Atmosphere Watch is the expected case. Blanket Watches are excluded from density and from The Unwatched by default, and the "Include blanket Watches" toggle adds them back. Both current blanket Watches are approximate, so the toggle is disabled, with a one-line reason, while The Unwatched uses Data-derived only.

### 7.5 Probe

Clicking the globe selects the cell under the pointer and fills the drawer:

- **Place line.** Country or sea name from bundled Natural Earth polygons, with the coordinates to one decimal. No geocoding service.
- **Count.** "N Watches", counting every non-blanket Watch alive at the selected year whose bit is set in the cell, followed by its split: "k data-derived · m approximate" (footprint `fidelity`), or "None in YEAR." when no Watch covers the cell. Layer toggles do not change the probe.
- **Rows.** One per Watch: noun, provenance and footprint vintage (a disclosure, opened by click, touch or keyboard, gives the footprint recipe in one line and its source links), cadence chip, and "Open here →" when a deep link exists, otherwise "Visit →".
- **Outside mapped footprint.** A collapsed list of mapped Watches whose footprint misses the cell, with the footprint vintage, each with its `not_here` reason ("no ice", "no sea").
- **Coverage unknown.** A collapsed list of Watches with no map.
- **Not active in YEAR.** A collapsed list of Watches that are not operating in the selected year (ended, paused, renamed or planned).
- **Global scope (approximate).** Blanket Watches; the title drops "(approximate)" if a blanket Watch has a data-derived footprint.
- **Report a sighting.** A link in the drawer header (section 11.3).
- **Copy link.** Copies a URL that restores this probe.

The drawer states the precision once: "Cells are 0.25°, about 28 km at the equator."

### 7.6 Deep links

"Open here →" opens the Watch's own map at the probed coordinates in a new tab.

- A Watch whose map takes coordinates in a plain query string stores a template in `watches.yaml`, with `{lat}`, `{lon}` and `{zoom}`.
- A Watch whose map encodes state another way gets a named encoder in `src/data/deeplinks.ts`.
- Each template is verified by loading it in a browser at two points and confirming the map centers there. A Watch that fails gets no deep link.
- A Watch with a public map or data viewer but no verified coordinate link shows "Open map →" (`viewer_url`, emitted from `links.map` after the viewer is checked to load). "Visit →" links the main site when neither exists.

### 7.7 Time slider

- Range: the earliest `launched` year to the census year (`census_year` in `data/census.json`, emitted in `registry.json`), in one-year steps. Default: the census year. The visitor's clock never sets it; advancing `census_year` is a census review, and the build fails when a Watch counted in that year lacks `evidence` dated on or after January 1 of the previous year. The time bar shows only the operating and mapped counts for the selected year; Method gives the census checked date and states that footprints use fixed snapshots.
- A Watch is alive from `launched` until `ended`. A rename ends the predecessor and starts the successor in the same year; in that year only the successor counts (a Watch with a `successor` is alive while `year < ended`). A Watch paused by its operator stops counting from the pause year. A Watch whose products are planned, not delivered, stays in the registry and does not count as operating. `ended` is set only from a source that states a closure, rename or merger. A Watch counts in the current census year only with dated evidence of operation in that year or the year before. When the evidence stops without a stated end, the record carries `last_verified: {year, source, note}` and counts through that year; its tick and card read "last verified YEAR", never "ends". The map, probe, time-bar count, growth chart and precomputed coverage figures use this one rule (owner-approved clarification, 2026-12-07).
- Ticks mark each launch, rename, end and last-verified year. Both endpoint years stay visible at every width. The event nearest the handle is described on its own line below the track, which wraps on small screens.
- Play advances one year every 600 ms.
- A counter at the right reads "N Watches / operating in YEAR / M mapped". N is the operating count under the rule above; M is the subset with a footprint. The growth table's count for the same year equals N.
- The globe, the probe and The Unwatched all follow the selected year.

### 7.8 Watchers

A pin at each operator's headquarters, sized by the number of Watches run from that city. Hovering a pin lists them. Selecting a Watch draws an arc from its lead operator's pin to the footprint's label point.

### 7.9 The Unwatched

Highlights every cell covered by zero alive, non-blanket Watches, in a warm color that the density ramp does not use. A two-way switch picks the mask: **All footprints** (approximate footprints count as coverage) or **Data-derived only** (approximate footprints do not). In this mode the layer header reads "M of N counted" for the selected mask. The legend gives three figures for the selected mask under the label "No Watch mapped": share of Earth's surface, share of land, share of ocean, computed from the grid with cos-latitude weights. The sole-contributor line reads "Fishing is the only Watch mapped over 29% of Earth". Method states both figures in grid-cell terms ("share of grid-cell area with no mapped footprint", "Fishing alone in grid cells spanning 29% of Earth"); native product areas, point counts and domain measures keep their own units on the cards. The footprint vintages list names each Watch beside its vintage, and a vintage older than the publisher's live product says which version it is.

The legend shows the mask switch, the three labeled shares, the count of operating Watches with no map, the largest sole contributor and a "How this is measured" link to Method, where the cell rule, the approximate and blanket rules and the footprint vintages live. Below 768 px the switch and shares stay on the globe as one compact strip and the rest of the legend moves into the Layers sheet. The globe's center stays visible in both masks.

Owner rule (2026-12-08): the header, map overlays, time bar, layer panel and probe drawer carry results, state and visitor actions only. Process, provenance and build detail (scan status, certificate fallbacks, census-checked dates, cell rules, footprint recipes and vintages) go in Method.

### 7.10 URL state

The hash carries the view so any state can be shared, and the wordmark and Map link point at the current serialized view, so returning to the map keeps a shareable address: rotation, zoom, year, enabled layers, mode and probe point. Mode `m=unwatched` selects All footprints and `m=unwatched-data` selects Data-derived only. Opening a card from inside the page (layer info, probe row, search, charts) keeps the current map view; only "Show on globe", "Only" and a direct `#/watch/<id>` entry from outside solo the layer. `#/watch/<id>` scrolls to a registry card and solos its layer.

### 7.11 Small screens

Below 768 px:

- The globe takes the top half of the viewport, and keeps at least half when the first probe opens the sheet.
- The layer panel and probe drawer become one bottom sheet with two tabs.
- The time bar sits between the globe and the sheet.
- When the first probe opens the sheet, the place name and the Watch count share its first line.
- The registry follows as a single column.

### 7.12 Fallback, keyboard and motion

- **No WebGL2.** A flat equirectangular canvas is drawn from the same grid. The probe, layers and time slider still work.
- **Keyboard.** Arrow keys rotate, `+` and `-` zoom, Enter probes the center, and every control is reachable by Tab with a visible focus ring.
- **Screen readers.** The registry is the full-content path, and the globe carries an `aria-label` that points to it.

## 8. Registry and the name audit

### 8.1 Card

One card per strict entry:

- **Name**, with the noun in the accent color.
- **Status badge** (8.3), with the data date beside it. A Watch that publishes several series shows each short series label with its latest observation date ("Extent through 2025 · Loss alerts through Jun 2026").
- **Problem**: one sentence, 30 words at most, on what the Watch exists to solve.
- **Summary**: 60 words at most, on what it does and how.
- **Range thumbnail**: a 360×180 equirectangular image from the pipeline, or "No map". Clicking it opens the same page as "Visit ↗" in a new tab; it stays out of the tab order because "Visit ↗" already carries the link.
- **Fields**: run by, since, form, sensors, resolution, updates, data access.
- **Tagline**, quoted, when the Watch publishes one.
- **Name audit**: three gauges (8.2).
- **Lineage**: predecessor and successor links.
- **Actions**: "Visit ↗", "Show on globe", "Copy link".

A Watch whose every lead and partner operator is an independent developer (`independent: true`) gets a greyer card with a dashed edge and an "Independent project" tag beside the status badge, marking it as one person's project with no institution behind it.

**Watches over time** opens the registry, above the controls (owner decision, 2026-12-07). It is a step line of alive strict entries by year with a `<details>` data table. Hover, tap or the arrow keys move a crosshair that reads the year, the count and the Watches launched that year. An **Extrapolate** button animates an exponential least-squares fit to the yearly counts and pushes both axes out until the fit reaches the human population (8.3 billion, UN World Population Prospects 2024, 2026 medium variant). The crossing point is annotated "Global Watcher Watch" with its year; a note states the doubling time and the source. Reduced motion skips the animation. "Reset" returns to the observed range.

Controls above the grid: text search; filters for realm, status, form and sensor; sort by name, launch year, planet share or cadence.

Selecting "Show on globe" scrolls to the globe with that layer soloed. One entry for Global * Watch itself closes the registry, flagged `meta: true` and left out of every count, chart and layer.

### 8.2 The name audit

Each word of the name gets one gauge.

| Word | Measures | Definition |
|---|---|---|
| `GLOBAL` | Planet share | Footprint area ÷ 510,072,000 km². The area is computed at the source's resolution, or taken from a published figure with a citation. |
| `*` | The subject | What is watched, with which sensor types, at what spatial resolution. |
| `WATCH` | Cadence | Stated update interval, plus the date of the most recent data as of the last check. |

Each card also shows **domain share** where a source supports it: the monitored fraction of the subject's known global extent, in the unit the source reports (area, volume or count; Dam uses reservoir storage volume in km³), with the unit on the card, phrased as "x% of the world's mangroves". Planet share never appears without it when it is known, so a small planet share reads as a property of the subject.

### 8.3 Status

| Status | Rule |
|---|---|
| Extant | Operating, with a data release within twice its stated cadence or 24 months, whichever is longer. |
| Newly described | Launched within the last 12 months. |
| Renamed | Succeeded by another entry. |
| Dormant | Site up, and no data update for more than twice the stated cadence or 24 months, whichever is longer. |
| Extinct | Site no longer resolves. The card links an archived copy. |
| Data deficient | Existence confirmed, other facts unverified. |

Extant and Dormant measure from `audit.last_release` (the publication date of the latest data) when present, else `audit.latest_data`; cards show both as "Data through YYYY-MM · released YYYY-MM". Every status shows the date it was last checked, beside the badge. Status changes are made by a person, never by a script. The validator checks time-based statuses, such as Newly described, against each record's `status_checked` date, never the build date, so a rebuild cannot fail because the calendar moved.

## 9. Watches to watch for

A card grid under the heading "Global Watches to watch for". Each card holds:

- **Current name** and operator.
- **Proposed name**, set in the wordmark style.
- **Write-up**: 60 words at most, on what the effort monitors and how.
- **Why it qualifies**: one sentence that meets rule (a) or (b) from 4.3, without naming the rule.
- **Link out.**

Candidates stay out of the globe, the density count and every "N Watches" figure. The first release ships at least 12 verified candidates.

## 10. State of the Watches

Four charts, drawn from `registry.json`. Each has a `<details>` data table beneath it. Watches over time moved to the top of the registry (8.1).

1. **How global**: one bar per Watch, sorted by planet share, each with its value label and domain share.
2. **Sensor diet**: a dot matrix of Watches against sensor types.
3. **How watchful**: Watches placed along a cadence axis from near-real-time to one-off. A Watch with several `series` gets one mark per series, labeled. A cadence with `cadence_basis: announced` reads "(announced)" here, on its card chip and in the probe.
4. **Who watches**: lead and partner operators ranked by number of Watches. Founders and funders are excluded. Independent developers are left out of the ranking, and a note gives the number of Watches they are credited on.

Charts follow the `dataviz` skill when it is available.

## 11. Domain scan, sightings and link health

### 11.1 Daily scan

`scripts/scan_domains.py`, run by `.github/workflows/scan.yml` once a day:

1. **Query certificate-transparency logs** for names matching `global*watch` under `org, earth, io, com, net, global, world, eco, info, app`, through the public crt.sh Postgres replica (`host=crt.sh dbname=certwatch user=guest`, with `sslmode=disable` and `gssencmode=disable`; the replica rejects TLS and GSS connections). One query per suffix; a suffix whose query fails is recorded in `ct_incomplete`.
2. **Fallback** when any certificate query fails: resolve `global<noun>watch.<tld>` for every noun in `data/nouns.txt` across the same ten suffixes, through a DNS-over-HTTPS JSON endpoint, retrying a failed lookup once. The run succeeds when at most 1% of lookups fail. While `ct_incomplete` is non-empty Method's Daily scan block reads "Certificate logs timed out for <suffixes>; those suffixes were checked against N listed names instead", with N from `dns_names`.
3. **Filter** to registrable domains matching `^global[a-z0-9-]*watch\.` and drop any already in `data/scan/seen.json`.
4. **Open one GitHub issue per new domain**, titled `Sighting: <domain>` and labeled `sighting`, with the first-seen date, HTTP status and page title.
5. **Commit** `data/scan/seen.json` and `data/scan/status.json` (last run time, counts).
6. **Trigger the Pages deploy** with `gh workflow run pages.yml`. A push made with the workflow token does not start other workflows.

The workflow needs `contents: write`, `issues: write` and `actions: write`. Requests carry a generic User-Agent with no contact details. A failed scan exits 0 after recording the failure in `status.json`.

GitHub disables schedules on public repos after 60 days without repository activity. Confirm that the daily bot commit resets that clock.

### 11.2 Review

- A person closes each sighting as `not-a-watch` or adds the effort to `watches.yaml` or `candidates.yaml`.
- Each confirmed change adds a line to `data/changelog.yaml`.
- Visitors do not sign up for alerts, and the site publishes no feed (owner decision, 2026-12-07). `changelog.yaml` stays as the record of census changes.
- `data/scan/seen.json` is a ledger: each domain has `{first_seen, disposition}`, with disposition `watch:<id>`, `candidate:<id>`, `alias:<id>`, `excluded:<reason>`, `parked`, `unreachable` or `pending:<issue>`. The scan writes `pending:<issue>` when it files a sighting, and review replaces it. The build fails on a missing or dangling disposition, and Method prints the totals and the scan's known limits.
- Method's Daily scan block shows "Last successful scan <date> · n sightings at last scan" from `status.json`, the certificate fallback detail when it applies, the ledger and the known limits; the count links to the open GitHub issues labeled `sighting`. The header carries no scan status.

### 11.3 Report a sighting

A link in the probe drawer and the footer opens a prefilled GitHub issue with the `sighting` label.

### 11.4 Link health

`.github/workflows/links.yml` runs weekly, requests every `links.site` URL, and opens a `Status check: <name>` issue after two consecutive failures. It changes no data.

## 12. Unclaimed

The last section before the footer, small and collapsed by default.

- `data/nouns.txt` holds about 200 environmental nouns.
- A noun is unclaimed when no strict entry or proposed candidate name uses it.
- The section shows one unclaimed name at a time in the wordmark style ("Global Kelp Watch"), a shuffle button, and a mission statement built from three or four sentence templates.
- A fixed line reads: "This name is absent from the census and the domains recorded by the scan."

## 13. Method and About

**Method** covers, in this order:

1. The inclusion rules from section 4.
2. The out-of-scope list from `excluded.yaml`.
3. How footprints are built, the grid resolution, and which footprints are proxies.
4. The name-audit formulas and the status rules.
5. How the daily scan works.
6. Limitations: 0.25° cells, proxy footprints, facts last checked on the stated dates.
7. Attribution and license for every footprint source.
8. Download links for `registry.json` and the coverage grid.

**About** carries the byline and a disclosure, pending the owner's approval (section 20). Draft: "Global * Watch is a personal project by Jona Raphael. It is not affiliated with or endorsed by any organization listed here."

## 14. Data files

All hand-edited data lives in `data/` as YAML. A prebuild script validates it and emits `public/data/registry.json`. Validation fails the build on any schema error.

### 14.1 `data/watches.yaml`

One entry per strict Watch. The values below show the shape only.

```yaml
- id: mangrove                 # stable slug
  name: Global Mangrove Watch
  display_name: null           # optional label that separates Watches sharing a name, e.g. the three Global Water Watches
  noun: Mangrove
  realm: coast                 # ocean | coast | land | freshwater | air | ice
  form: platform               # platform | program | dataset | report | project
  status: extant               # extant | newly-described | renamed | dormant | extinct | data-deficient
  status_checked: 2026-12-07
  launched: 2000               # year
  launched_on: null            # optional ISO date when a source gives it
  preview_on: null             # optional YYYY-MM of a public preview before launch
  ended: null                  # only from a source that states a closure, rename or merger
  evidence: { date: 2026-10, source: https://…, note: "…" }   # latest dated operation; required when counted in census_year
  name_evidence: { url: https://…, quote: "Global Mangrove Watch", kind: title }   # title | heading | logo | about | document
  last_verified: null          # optional {year, source, note} when evidence stops without a stated end
  service: { state: operating, since: null, note: null, source: null }   # operating | paused | planned
  predecessor: null
  successor: null
  operators:
    - name: Example Institute
      url: https://example.org
      role: lead               # lead | partner | funder | founder (founders show as "Founded by", not "Run by")
      independent: false       # true for an individual's project, credited as "Independent developer"
      hq: { city: Example City, country: XX, lat: 0.0, lon: 0.0 }
  links: { site: https://…, map: https://…, data: https://…, api: null, wayback: null }
  problem: One sentence, 30 words at most.
  summary: At most three sentences and 60 words.
  tagline: { text: "…", source: https://… }
  sensors: [sar, optical]      # ais | sar | optical | thermal | lidar | in-situ | reports | models
  cadence: annual              # near-real-time | weekly | monthly | semiannual | annual | irregular | one-off
  cadence_basis: observed      # observed | announced (from a plan or announcement, shown as "(announced)")
  series: []                   # optional [{label, cadence, latest_data, source}] when a Watch publishes several data series
  audit:
    planet_share: { value: 0.00029, method: published, source: https://…, basis: "denominator, unit, cutoff, source date" }
    domain_share: { value: 1.0, of: "the world's mangroves", source: https://…, basis: "…" }
    resolution: 25 m
    latest_data: 2025-12
    checked: 2026-12-07
  access: { open: true, license: CC BY 4.0, api: false, account_required: false }
  footprint:
    kind: polygons             # global | realm | polygons | raster | points | countries | none
    bit: 3                     # 0–31, unique, never reassigned
    fidelity: data             # data | proxy | planned (planned: no bit, no mask)
    vintage: "2024"            # the period the footprint data describes
    source: https://…
    license: CC BY 4.0
    retrieved: 2026-12-10
    note: null
  sites: null                  # optional point file drawn over the footprint
  deeplink: { template: "https://…?lat={lat}&lng={lon}&z={zoom}", zoom: 8 }
  not_here: no mangroves
  sources:
    - { url: https://…, supports: "launched, operators" }
```

### 14.2 Other files

| File | Contents |
|---|---|
| `data/candidates.yaml` | `id, name, operators, url, realm, scope (global or regional), rule (a or b), proposed_name, summary, why, sources` |
| `data/excluded.yaml` | `name, operator, url, reason` |
| `data/changelog.yaml` | `date, type (added, renamed, status, removed, candidate-added), id, text` |
| `data/nouns.txt` | One noun per line |
| `data/scan/seen.json` | `{domain: first_seen_date}` |
| `data/scan/status.json` | `{last_run, last_success, ok, method, new_count, open_sightings, dns_names, dns_errors, ct_domains, ct_incomplete, error}`; `ct_incomplete` lists suffixes whose certificate query failed, and a run with a working DNS fallback stays `ok` |
| `data/census-log.md` | Queries run during the census sweep, with dates and result counts |

## 15. Coverage pipeline

`pipeline/` is Python, run by hand when footprints change. Its outputs are committed, so the deploy workflow needs no geospatial tooling.

### 15.1 Grid

- 1440 × 720 cells of 0.25°, row-major from the north-west corner (90° N, 180° W).
- One unsigned 32-bit little-endian integer per cell. Bit `i` is set when the Watch with `footprint.bit: i` covers any part of the cell.
- Shipped as `public/data/coverage.u32.gz` and decompressed in the browser with `DecompressionStream`.
- Cell lookup: `col = floor((lon + 180) / 0.25)`, `row = floor((90 − lat) / 0.25)`, both clamped to the grid.
- A 33rd mapped Watch requires a second grid file. The validator fails when it is missing.

### 15.2 Footprint recipes

Each Watch's `footprint.kind` selects a recipe:

| Kind | Cells set |
|---|---|
| `global` | All. |
| `realm` | All ocean or all land cells, from Natural Earth 50 m land. |
| `polygons` | Cells touched by the source polygons. |
| `raster` | Cells overlapped by any native pixel that passes the layer's pixel condition. Every area raster uses this rule; no layer uses a cell-area fraction. |
| `points` | Cells containing a point, with an optional buffer in km. |
| `countries` | Cells inside the listed ISO3 countries. |
| `none` | None. The Watch appears under "No map". |

Source preference for each Watch, in order:

1. The Watch's own published data, aggregated to the grid. `fidelity: data`.
2. A coarse open dataset of the same subject. `fidelity: proxy`.
3. A realm mask. `fidelity: proxy`.

A footprint answers "is this Watch watching any part of this cell", so it overstates area for sparse subjects such as mangroves; planet share uses source area. A 25% cell-area rule was tried in round 7 and dropped: it cut Mangrove from 7,803 cells to 150. `coverage.rule` carries the one-sentence statement shown in Method and the Unwatched legend.

Recipe notes:

- **Pasture** applies the 50/100 threshold to native 1 km pixels and sets a cell when any pixel passes; it does not average the cell first.
- **Cryosphere** is the union of land-ice polygons and the geolocated WMO GCW CryoNet and contributing stations from WMO OSCAR/Surface, with the snapshot date in `footprint.retrieved`.

Fall to the next option when a source needs credentials the agent lacks, exceeds 2 GB of downloads, or carries a license that forbids redistributing a derived presence grid. Record the reason in `footprint.note`.

### 15.3 Outputs

| Output | Use |
|---|---|
| `public/data/coverage.u32.gz` | Density, probe, The Unwatched |
| `public/data/land.u8.gz` | Land fraction per cell, for the basemap tint and the land and ocean shares |
| `public/data/sites/<id>.json` | Point layers, capped at 50,000 points each |
| `public/data/thumbs/<id>.png` | 360×180 range thumbnails |
| `public/data/land.topo.json` | Coastlines at 110 m and 50 m |
| `pipeline/out/areas.json` | Footprint area per Watch, the input to `planet_share` when `method: computed` |

Each precomputed coverage figure in `data/coverage.json` records the bitmask it was computed from, and the file records `grid_sha256` of the shipped `coverage.u32.gz` and `land_sha256` of `land.u8.gz`, plus `grid_raw_sha256` and `land_raw_sha256` of their decompressed bytes; the build fails when any disagrees with the operating rule or the grid. Once the grid fingerprints match, the browser shows these figures for the census-year masks they describe and computes the figures for any other year or mask from the grid it renders.

The pipeline prints, for each Watch, the count of cells set and the computed area. A Watch with a non-`none` recipe and zero cells fails the run.

## 16. Architecture

### 16.1 Stack

- Vite, TypeScript and Preact with signals. One JS bundle, no code splitting.
- `d3-geo` for projection math and vector overlays, `topojson-client` for coastlines, `d3-scale` for charts.
- Python 3.12 for `pipeline/` and `scripts/`.
- No backend, no runtime API calls, no web fonts. System font stack.

### 16.2 Rendering

A WebGL2 canvas and a 2D canvas are stacked and share one rotation and scale.

- **WebGL2 canvas.** One full-screen fragment shader inverts the orthographic projection per pixel, reads the cell from an `R32UI` texture with `texelFetch`, masks it with a uniform of enabled and alive bits, counts the bits and colors by ramp. GLSL ES 3.00 has no `bitCount`, so the shader carries its own popcount. The land texture supplies the basemap tint. Unwatched mode and hover preview are uniforms on the same shader.
- **2D canvas.** `d3-geo` draws coastlines, the graticule, site points, headquarters pins, arcs and the probe marker. It uses the 110 m coastline while the globe moves and the 50 m coastline at rest.

The time slider and layer toggles change one uniform, so they cost no texture upload. Canvas resolution is capped at a device pixel ratio of 2.

### 16.3 Design tokens

Dark only. Starting values, to be tuned against contrast checks:

| Token | Value |
|---|---|
| Background | `#0a0f1a` |
| Panel | `#0f1626` |
| Hairline | `rgba(255,255,255,0.14)` |
| Text | `#e8edf5` |
| Muted text | `#93a0b5` |
| Accent | `#5b8cff` |
| Ocean | `#0c1424` |
| Land | `#1a2740` |
| Density ramp | `#2f6c8e #23898e #24aa83 #58c765 #a8db34 #fde725` (viridis steps; keep `grid.ts` and `shader.frag` in step) |
| Unwatched | `#ffb454` |

### 16.4 Budgets

- JS: 200 KB gzipped or less.
- Data loaded for first render: 3 MB or less.
- Globe drag: 60 fps on a 2020 laptop at 1440×900. `npm run perf` repeats a 3 s drag at 1× and 3× zoom (site points visible), WebGL2 and flat, under CPU throttling 1×, 4× and 6×, and reports p50/p95 frame time and the share of frames over 16.7 ms. A run on 2020 hardware remains the acceptance check.
- Text contrast: WCAG AA.

### 16.5 Repo layout

```
SPEC.md
data/                 hand-edited YAML, scan state, census log
pipeline/             Python footprint builder; outputs committed
public/data/          generated grid, sites, thumbnails, coastlines
scripts/              build-data, scan_domains.py, check_links.py
src/
  main.tsx  app.tsx  state.ts
  globe/              renderer.ts, shader.frag, overlay.ts, grid.ts, interaction.ts
  ui/                 LayerPanel, ProbeDrawer, TimeBar, Registry, Card,
                      Candidates, Charts, Growth, Method, About, Unclaimed
  data/               types.ts, load.ts, deeplinks.ts
.github/workflows/    pages.yml, ci.yml, scan.yml, links.yml
wireframes/index.html
```

### 16.6 Tests

- **Unit (Vitest).** Cell lookup at the grid's edges, the alive mask by year, popcount, every deep-link encoder, the exponential fit.
- **Data.** Schema validation, unique ids and bits, a source on every displayed fact, every `successor` and `predecessor` resolving.
- **End to end (Playwright).** Load the page, probe the globe center, toggle a layer, move the time slider, open a registry card. Zero console errors.
- **CI.** `ci.yml` runs unit and data tests, a typecheck and a build on every pull request.

## 17. Deployment

The repo name is `global-gw-watch` and the public slug is `globalwatch`. GitHub Pages serves a project at its repo name, so the site deploys at its native path and the homepage repo serves the public slug. The repo is never renamed or duplicated to obtain the slug.

### 17.1 Native path

1. Copy `~/.claude/skills/connect-site/pages-workflow.yml` to `.github/workflows/pages.yml`. Set the branch to `main`, the build command to `npm run build` and the output folder to `./dist`. The build job runs `npm run typecheck`, `npm test` (Vitest and Python) and the Playwright browser suite before the upload step, so neither a push nor a scan-triggered deploy can publish a failing build. `ci.yml` runs the same suite on pull requests. No browser test is skipped on the release runner; a check that depends on platform input synthesis is rewritten to test the page's own behavior (touch-action, prevented defaults, range values).
2. Read Vite's `base` from the `BASE_PATH` variable that the workflow sets to `/global-gw-watch/`. Local dev uses `/`.
3. Emit unhashed asset names (`assets/app.js`, `assets/app.css`) through Rollup's `entryFileNames` and `assetFileNames`. `index.html` stays a static shell that loads them, so the copy served at the public slug keeps working between a deploy and the next sync. Each reference carries a content-hash query (`app.js?v=<hash>`), and data requests carry a build fingerprint; a stale shell still loads the current files because the path is fixed. Because the origin serves the newest bytes under any query, the loader checks `grid_raw_sha256` and `land_raw_sha256` (SHA-256 of the decompressed grids) against `registry.coverage` before drawing, where Web Crypto is available (other browsers still check grid dimensions), refetches all data once with `cache: 'reload'` on a mismatch, and shows a load error if the second fetch disagrees too.
4. Reference every asset and data file through `import.meta.env.BASE_URL`, so each URL is root-absolute under `/global-gw-watch/`.
5. Set `<link rel="canonical">` and `og:url` to `https://jonaraphael.com/globalwatch/`.
6. After the workflow is on `main`, run `connect-site` with no argument from the repo root. It turns Pages on, waits for the deploy and verifies `https://jonaraphael.com/global-gw-watch/`. Follow its exit codes as the `connect-site` skill describes.

### 17.2 Public slug

Work in `~/git/jonaraphael.com`, the clone of `jonaraphael/jonaraphael.github.io`. Read its `AGENTS.md` first, and `git pull --rebase` before pushing.

1. Add `tools/sync-globalwatch.py`, modeled on `tools/sync-owl.py`. It fetches `https://jonaraphael.com/global-gw-watch/index.html` and writes it unchanged to `globalwatch/index.html`.
2. The script refuses to write, and keeps the published copy, when any of these fails:
   - the `<title>` is `Global * Watch`;
   - the document has no `<base>` element;
   - every `src` and `href` on `script`, `link`, `img` and `source` is `https://…` or starts with `/global-gw-watch/`;
   - the file is under 100 KB.
3. Add `.github/workflows/sync-globalwatch.yml`, modeled on `sync-owl.yml`: every 15 minutes plus manual dispatch, committing only when the file changed, followed by the same explicit Pages build request.
4. Run the script once locally, commit `globalwatch/index.html` with the script and workflow, and push.
5. Add a `/globalwatch/` entry under "Project sites" in the homepage `AGENTS.md`.

Checked on 2026-12-07: the homepage root has no `globalwatch` entry, and the account has no repo of that name.

Rules from the homepage repo: leave `CNAME` alone, set no custom domain on the project repo, commit no secrets.

### 17.3 Verification

At `https://jonaraphael.com/globalwatch/`:

- The page loads with zero console errors and zero failed requests.
- `assets/app.js` and `coverage.u32.gz` return 200.
- A probe link and a `#/watch/<id>` link each restore their state when opened in a new tab.
- `http://` redirects to `https://`.

### 17.4 One public address

After 17.3 passes, add a guard to the shell: on host `jonaraphael.com`, a path beginning `/global-gw-watch/` redirects to `/globalwatch/` and keeps the query and hash. Redeploy and repeat 17.3.

### 17.5 Publishing permissions

Merging to `main` and pushing to the homepage repo both publish to the public site. Confirm with the owner before the first of each unless the task brief already grants it.

## 18. Milestones

| # | Milestone | Done when |
|---|---|---|
| 0 | Scaffold and hosting | A placeholder page with the wordmark is live at both URLs, and CI passes. |
| 1 | Census | `watches.yaml`, `candidates.yaml` and `excluded.yaml` validate; every displayed fact has a source; `census-log.md` records the sweep. |
| 2 | Coverage pipeline | The grid, land mask, sites and thumbnails are built for every mapped Watch, and each `planet_share` has a method and source. |
| 3 | Globe core | Density renders, layers toggle, and the probe lists the right Watches at five hand-checked points. |
| 4 | Time, Watchers, Unwatched, links | The time slider drives globe and probe, every deep link is verified, and URL state round-trips. |
| 5 | Sections | Registry, Watches to watch for, State of the Watches, Method, About and Unclaimed are complete with real data. |
| 6 | Scan | The scan has run on schedule twice and a test sighting issue was opened and closed. |
| 7 | Release | Small-screen layout, keyboard path, fallback, budgets and the section 17 checks all pass. |

Milestone 0 comes first so hosting is proven before any feature work.

### Census sweep for milestone 1

Run each method and log it:

1. Web search for `"Global * Watch"` with environmental nouns from `nouns.txt`.
2. Certificate-transparency and DNS results from the section 11 scan.
3. Wikidata and Wikipedia title search.
4. Nonprofit registries: IRS exempt organizations, the Charity Commission for England and Wales.
5. Earth Engine data catalog publishers, Zenodo communities, GitHub organizations, and GitHub repository names (`gh search repos` on the name pattern). A repository counts as an artifact when it publishes a dataset, a hosted dashboard or a recurring report; code alone is logged as no artifact. Separators in repository names are normalized for screening, name evidence keeps the publisher's label, and each distinct public effort counts once.
6. Paper titles through Crossref.
7. The Wayback Machine for domains that no longer resolve.

Expected yield: 15 to 30 strict entries.

## 19. Release checklist

- Counts in the nav, hero, charts and Method all come from `registry.json` and agree.
- Zero placeholder strings, verified by a grep for `TODO`, `lorem` and `example.org` in built output.
- Every external link opens in a new tab with `rel="noopener"`.
- Every footprint source appears in Method with its license.
- The page makes zero third-party requests, confirmed in the network panel.
- The README states what the site is, how to add a Watch, and how to run the pipeline.

## 20. Open items for the owner

1. **About disclosure.** Proposed added sentence: "Jona works at SkyTruth, a co-founder of Global Fishing Watch." Approve, edit or drop.
2. **Cerulean.** SkyTruth's oil-slick monitor fits rule (a) as "Global Slick Watch". Include it among the candidates, or leave it out.
3. **Data license.** Code is MIT per `LICENSE`. Proposed license for the registry data: CC BY 4.0.
4. **Thin entries.** Global Seagrass Watch and Global Cooling Watch each rest on a single lead. Ship them as `data-deficient`, or hold them until a second source turns up.
5. **Publishing.** Whether the build agent may merge to `main` and push to the homepage repo without asking each time.

Defaults applied until the owner decides:

1. About carries the non-affiliation sentence only, with no employer line.
2. Cerulean stays out of the candidates.
3. Registry data is licensed CC BY 4.0.
4. Thin entries ship with status `data-deficient`.
5. No merge to `main`, no push to the homepage repo, and no Pages change without the owner's approval.
